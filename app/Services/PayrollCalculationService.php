<?php

namespace App\Services;

use App\Models\AttendanceRecord;
use App\Models\OvertimeRule;
use App\Models\PayrollDeductionPreset;
use App\Models\Setting;
use App\Models\User;
use App\Models\UserCommission;
use App\Models\UserDeduction;
use Carbon\Carbon;
use Illuminate\Support\Collection;

/**
 * Calcula y consolida el resumen quincenal de planilla, horas extras, vacaciones,
 * honorarios (comisiones) y deducciones configurables por el administrador.
 */
class PayrollCalculationService
{
    public function __construct(
        protected AttendanceCalculatorService $attendanceCalculator
    ) {}

    /**
     * Calcula la vista consolidada de planilla para un rango de fechas y filtros dados.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     rows: array<int, array<string, mixed>>,
     *     deduction_columns: array<int, array{id: int, type: string, name: string}>,
     *     totals: array<string, mixed>,
     *     footnotes: array<string, mixed>,
     *     monthly_hours_divisor: float,
     *     period: array<string, mixed>|null
     * }
     */
    public function calculateSummary(string $dateFrom, string $dateTo, array $filters = []): array
    {
        $monthlyDivisor = $this->getMonthlyHoursDivisor();
        $minHoursForOvertime = $this->getMinHoursForOvertime();
        $multipliers = $this->getOvertimeMultipliers();

        $activePresets = PayrollDeductionPreset::query()
            ->where('active', true)
            ->orderByRaw("CASE type WHEN 'ihss' THEN 1 WHEN 'isr' THEN 2 WHEN 'rap' THEN 3 ELSE 4 END")
            ->orderBy('id')
            ->get(['id', 'type', 'name', 'calculation_type', 'default_amount', 'percentage']);

        $deductionColumns = $activePresets->map(fn (PayrollDeductionPreset $preset) => [
            'id' => $preset->id,
            'type' => $preset->type,
            'name' => $preset->name,
        ])->values()->all();

        $presetsById = $activePresets->keyBy('id');
        $firstPresetIdByType = [];
        $presetIdByLowerName = [];
        foreach ($activePresets as $preset) {
            if (in_array($preset->type, ['ihss', 'isr', 'rap'], true) && ! isset($firstPresetIdByType[$preset->type])) {
                $firstPresetIdByType[$preset->type] = $preset->id;
            }
            $normalizedName = mb_strtolower(trim((string) $preset->name));
            if ($normalizedName !== '' && ! isset($presetIdByLowerName[$normalizedName])) {
                $presetIdByLowerName[$normalizedName] = $preset->id;
            }
        }

        $usersQuery = User::query()
            ->with(['bank:id,name', 'role:id,name,slug'])
            ->where('active', true)
            ->orderBy('name');

        if (! empty($filters['user_id']) && $filters['user_id'] !== 'all') {
            $usersQuery->where('id', (int) $filters['user_id']);
        }

        if (! empty($filters['search'])) {
            $search = trim((string) $filters['search']);
            $usersQuery->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('employee_code', 'like', "%{$search}%")
                    ->orWhere('bank_account_number', 'like', "%{$search}%");
            });
        }

        $users = $usersQuery->get();
        $userIds = $users->pluck('id')->all();

        $attendanceByUser = AttendanceRecord::query()
            ->whereIn('user_id', $userIds)
            ->whereDate('work_date', '>=', $dateFrom)
            ->whereDate('work_date', '<=', $dateTo)
            ->get()
            ->groupBy('user_id');

        $commissionsQuery = UserCommission::query()
            ->with(['specimen:id,sequence_code,customer', 'specimen.customerRelation:id,name'])
            ->whereIn('user_id', $userIds)
            ->where('status', UserCommission::STATUS_APPROVED)
            ->whereDate('created_at', '>=', $dateFrom)
            ->whereDate('created_at', '<=', $dateTo);

        if (! empty($filters['customer_id']) && $filters['customer_id'] !== 'all') {
            $customerId = (int) $filters['customer_id'];
            $commissionsQuery->whereHas('specimen', function ($sq) use ($customerId) {
                $sq->where('customer', $customerId);
            });
        }

        $commissionsByUser = $commissionsQuery->get()->groupBy('user_id');

        $deductionsByUser = UserDeduction::query()
            ->whereIn('user_id', $userIds)
            ->where('status', 'active')
            ->where(function ($q) use ($dateTo) {
                $q->whereNull('start_date')
                    ->orWhereDate('start_date', '<=', $dateTo);
            })
            ->where(function ($q) use ($dateFrom) {
                $q->whereNull('end_date')
                    ->orWhereDate('end_date', '>=', $dateFrom);
            })
            ->get()
            ->groupBy('user_id');

        $rows = [];
        $deductionFootnotes = [];
        $payrollTypeFilter = $filters['payroll_type'] ?? 'all';
        $overtimeFilter = $filters['overtime_filter'] ?? 'all';
        $hasCustomerFilter = ! empty($filters['customer_id']) && $filters['customer_id'] !== 'all';

        foreach ($users as $user) {
            /** @var Collection<int, AttendanceRecord> $records */
            $records = $attendanceByUser->get($user->id, collect());
            /** @var Collection<int, UserCommission> $commissions */
            $commissions = $commissionsByUser->get($user->id, collect());
            /** @var Collection<int, UserDeduction> $deductions */
            $deductions = $deductionsByUser->get($user->id, collect());

            // Si se filtró por cliente, mostrar solo usuarios que tengan comisiones para ese cliente (salvo que también seleccionen user_id explícito)
            if ($hasCustomerFilter && $commissions->isEmpty() && empty($filters['user_id'])) {
                continue;
            }

            $isPayrollUser = (bool) $user->receives_payroll || (float) $user->monthly_salary > 0;
            $hasCommissions = $commissions->isNotEmpty();

            if ($payrollTypeFilter === 'payroll' && ! $isPayrollUser) {
                continue;
            }
            if ($payrollTypeFilter === 'commissions' && ! $hasCommissions) {
                continue;
            }
            if ($payrollTypeFilter === 'both' && ! ($isPayrollUser && $hasCommissions)) {
                continue;
            }
            if ($payrollTypeFilter === 'all' && ! $isPayrollUser && ! $hasCommissions && $records->isEmpty()) {
                continue;
            }

            $regularHours = round((float) $records->sum('regular_hours'), 2);
            $vacationHours = round((float) $records->where('entry_type', 'vacation')->where('vacation_approved', true)->sum('vacation_hours'), 2);
            $unpaidVacationHours = round((float) $records->where('entry_type', 'vacation')->where('vacation_approved', false)->sum('vacation_hours'), 2);

            $rawOt25Hours = round((float) $records->sum('overtime_25_hours'), 2);
            $rawOt50Hours = round((float) $records->sum('overtime_50_hours'), 2);
            $rawOt75Hours = round((float) $records->sum('overtime_75_hours'), 2);
            $rawOt100Hours = round((float) $records->sum('overtime_100_hours'), 2);

            [
                $ot25Hours,
                $ot50Hours,
                $ot75Hours,
                $ot100Hours,
            ] = $this->applyMinHoursForOvertime(
                $regularHours + $vacationHours,
                $minHoursForOvertime,
                $rawOt25Hours,
                $rawOt50Hours,
                $rawOt75Hours,
                $rawOt100Hours,
            );
            $totalOvertimeHours = round($ot25Hours + $ot50Hours + $ot75Hours + $ot100Hours, 2);
            $absorbedOvertimeHours = round(
                ($rawOt25Hours + $rawOt50Hours + $rawOt75Hours + $rawOt100Hours) - $totalOvertimeHours,
                2
            );

            if (! $this->matchesOvertimeFilter($overtimeFilter, $ot25Hours, $ot50Hours, $ot75Hours, $ot100Hours, $totalOvertimeHours)) {
                continue;
            }

            $monthlySalary = (float) ($user->monthly_salary ?? 0);
            $hourlyRate = $user->hourly_rate
                ? (float) $user->hourly_rate
                : ($monthlySalary > 0 ? round($monthlySalary / $monthlyDivisor, 4) : 0.0);

            $payFullBiweekly = $user->pay_full_biweekly ?? true;
            $biweeklySalary = $isPayrollUser
                ? ($payFullBiweekly
                    ? round($monthlySalary / 2, 2)
                    : round(($regularHours + $absorbedOvertimeHours) * $hourlyRate, 2))
                : 0.0;

            $ot25Amount = round($ot25Hours * $hourlyRate * $multipliers[25], 2);
            $ot50Amount = round($ot50Hours * $hourlyRate * $multipliers[50], 2);
            $ot75Amount = round($ot75Hours * $hourlyRate * $multipliers[75], 2);
            $ot100Amount = round($ot100Hours * $hourlyRate * $multipliers[100], 2);
            $overtimeAmount = round($ot25Amount + $ot50Amount + $ot75Amount + $ot100Amount, 2);

            $vacationAmount = round($vacationHours * $hourlyRate, 2);

            $commissionsAmount = round((float) $commissions->sum('calculated_comission_amount'), 2);

            $subtotal = round($biweeklySalary + $overtimeAmount + $vacationAmount + $commissionsAmount, 2);

            $ihssTotal = 0.0;
            $isrTotal = 0.0;
            $rapTotal = 0.0;
            $userLoanAdvanceTotal = 0.0;
            $userOtherDeductionsTotal = 0.0;
            $userUnmappedOtherTotal = 0.0;
            $presetDeductions = [];
            foreach ($activePresets as $preset) {
                $presetDeductions[(int) $preset->id] = 0.0;
            }
            $userDeductionItems = [];

            foreach ($deductions as $ded) {
                $calcType = ($ded->calculation_type ?? 'fixed') === 'percentage' ? 'percentage' : 'fixed';
                $pct = $ded->percentage !== null ? (float) $ded->percentage : null;

                $installment = $calcType === 'percentage' && $pct !== null
                    ? round($biweeklySalary * ($pct / 100), 2)
                    : (float) $ded->installment_amount;

                $remaining = (float) $ded->remaining_amount;
                $applied = $ded->is_recurring ? $installment : min($installment, $remaining);

                if ($applied <= 0) {
                    continue;
                }

                $dateFormatted = $ded->deduction_date ? Carbon::parse($ded->deduction_date)->format('j/n/Y') : '';
                $baseLabel = $ded->description ?: $ded->name;
                $pctFormatted = $calcType === 'percentage' && $pct !== null
                    ? rtrim(rtrim(number_format($pct, 2, '.', ''), '0'), '.').'%'
                    : null;
                $label = $pctFormatted ? "{$baseLabel} ({$pctFormatted})" : $baseLabel;

                $itemData = [
                    'id' => $ded->id,
                    'preset_id' => $ded->preset_id,
                    'type' => $ded->type,
                    'name' => $ded->name,
                    'calculation_type' => $calcType,
                    'percentage' => $pct,
                    'description' => $label,
                    'date' => $ded->deduction_date?->toDateString(),
                    'date_formatted' => $dateFormatted,
                    'amount' => round($applied, 2),
                    'total_amount' => round((float) $ded->total_amount, 2),
                    'remaining_amount' => round((float) $ded->remaining_amount, 2),
                    'installment_amount' => round($installment, 2),
                    'status' => $ded->status,
                    'is_recurring' => (bool) $ded->is_recurring,
                    'start_date' => $ded->start_date?->toDateString(),
                    'end_date' => $ded->end_date?->toDateString(),
                ];
                $userDeductionItems[] = $itemData;

                // Atribución por categoría clásica (compatibilidad de reportes y auditoría)
                if ($ded->type === 'ihss') {
                    $ihssTotal += $applied;
                } elseif ($ded->type === 'isr') {
                    $isrTotal += $applied;
                } elseif ($ded->type === 'rap') {
                    $rapTotal += $applied;
                } elseif (in_array($ded->type, ['loan', 'advance'], true)) {
                    $userLoanAdvanceTotal += $applied;
                    $deductionFootnotes[] = [
                        'user_id' => $user->id,
                        'user_name' => $user->name,
                        'amount' => round($applied, 2),
                        'label' => $label,
                        'date_formatted' => $dateFormatted,
                    ];
                } else {
                    $userOtherDeductionsTotal += $applied;
                    $deductionFootnotes[] = [
                        'user_id' => $user->id,
                        'user_name' => $user->name,
                        'amount' => round($applied, 2),
                        'label' => $label,
                        'date_formatted' => $dateFormatted,
                    ];
                }

                // Atribución a columnas dinámicas basadas en Tipos de Deducciones (payroll_deduction_presets)
                $dedPresetId = $ded->preset_id !== null ? (int) $ded->preset_id : null;
                if ($dedPresetId !== null && $presetsById->has($dedPresetId)) {
                    $presetDeductions[$dedPresetId] = round($presetDeductions[$dedPresetId] + $applied, 2);
                } elseif ($dedPresetId !== null) {
                    // Preset inactivo o eliminado: preservar en columna "Otras" para no perderlo en totales
                    $userUnmappedOtherTotal += $applied;
                } elseif (in_array($ded->type, ['loan', 'advance'], true)) {
                    // Préstamos y anticipos van siempre en Prést./Antic.
                } elseif (in_array($ded->type, ['ihss', 'isr', 'rap'], true)) {
                    if (isset($firstPresetIdByType[$ded->type])) {
                        $matchedId = $firstPresetIdByType[$ded->type];
                        $presetDeductions[$matchedId] = round($presetDeductions[$matchedId] + $applied, 2);
                    } elseif ($activePresets->isNotEmpty()) {
                        $userUnmappedOtherTotal += $applied;
                    }
                } else {
                    $lowerName = mb_strtolower(trim((string) $ded->name));
                    if ($lowerName !== '' && isset($presetIdByLowerName[$lowerName])) {
                        $matchedId = $presetIdByLowerName[$lowerName];
                        $presetDeductions[$matchedId] = round($presetDeductions[$matchedId] + $applied, 2);
                    } else {
                        $userUnmappedOtherTotal += $applied;
                    }
                }
            }

            $ihss = round($ihssTotal, 2);
            $isr = round($isrTotal, 2);
            $rap = round($rapTotal, 2);
            $loanAdvance = round($userLoanAdvanceTotal, 2);
            $otherDeductions = round($userOtherDeductionsTotal, 2);
            $unmappedOtherDeductions = round($userUnmappedOtherTotal, 2);

            $penalizedLateMinutes = (int) $records->where('is_late', true)->where('late_status', 'penalized')->sum('late_minutes');
            $pendingLateCount = $records->where('is_late', true)->where('late_status', 'pending')->count();
            $lateDeduction = round(($penalizedLateMinutes / 60) * $hourlyRate, 2);

            $totalDeductions = round($ihss + $isr + $rap + $loanAdvance + $otherDeductions + $lateDeduction, 2);
            $netPay = round($subtotal - $totalDeductions, 2);

            $rows[] = [
                'row_number' => count($rows) + 1,
                'entry_id' => null,
                'user_id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'employee_code' => $user->employee_code,
                'role_name' => $user->role?->name,
                'receives_payroll' => $isPayrollUser,
                'pay_full_biweekly' => (bool) $payFullBiweekly,
                'monthly_salary' => round($monthlySalary, 2),
                'biweekly_salary' => $biweeklySalary,
                'hourly_rate' => round($hourlyRate, 4),
                'regular_hours' => $regularHours,
                'overtime_25_hours' => $ot25Hours,
                'overtime_50_hours' => $ot50Hours,
                'overtime_75_hours' => $ot75Hours,
                'overtime_100_hours' => $ot100Hours,
                'total_overtime_hours' => $totalOvertimeHours,
                'overtime_breakdown' => [
                    'ot_25' => $ot25Amount,
                    'ot_50' => $ot50Amount,
                    'ot_75' => $ot75Amount,
                    'ot_100' => $ot100Amount,
                ],
                'overtime_amount' => $overtimeAmount,
                'vacation_hours' => $vacationHours,
                'unpaid_vacation_hours' => $unpaidVacationHours,
                'vacation_amount' => $vacationAmount,
                'commissions_amount' => $commissionsAmount,
                'commissions_count' => $commissions->count(),
                'subtotal' => $subtotal,
                'ihss_deduction' => $ihss,
                'isr_deduction' => $isr,
                'rap_deduction' => $rap,
                'loan_advance_deduction' => $loanAdvance,
                'other_deductions' => $otherDeductions,
                'unmapped_other_deductions' => $unmappedOtherDeductions,
                'preset_deductions' => $presetDeductions,
                'late_deduction' => $lateDeduction,
                'penalized_late_minutes' => $penalizedLateMinutes,
                'pending_late_count' => $pendingLateCount,
                'total_deductions' => $totalDeductions,
                'net_pay' => $netPay,
                'bank_id' => $user->bank_id,
                'bank_name' => $user->bank?->name,
                'bank_account_type' => $user->bank_account_type,
                'bank_account_number' => $user->bank_account_number,
                'deduction_items' => $userDeductionItems,
            ];
        }

        $presetDeductionTotals = [];
        foreach ($activePresets as $preset) {
            $pid = (int) $preset->id;
            $presetDeductionTotals[$pid] = round(collect($rows)->sum(fn ($r) => (float) ($r['preset_deductions'][$pid] ?? 0)), 2);
        }

        $totals = [
            'biweekly_salary' => round(collect($rows)->sum('biweekly_salary'), 2),
            'overtime_amount' => round(collect($rows)->sum('overtime_amount'), 2),
            'vacation_amount' => round(collect($rows)->sum('vacation_amount'), 2),
            'commissions_amount' => round(collect($rows)->sum('commissions_amount'), 2),
            'subtotal' => round(collect($rows)->sum('subtotal'), 2),
            'ihss_deduction' => round(collect($rows)->sum('ihss_deduction'), 2),
            'isr_deduction' => round(collect($rows)->sum('isr_deduction'), 2),
            'rap_deduction' => round(collect($rows)->sum('rap_deduction'), 2),
            'loan_advance_deduction' => round(collect($rows)->sum('loan_advance_deduction'), 2),
            'other_deductions' => round(collect($rows)->sum('other_deductions'), 2),
            'unmapped_other_deductions' => round(collect($rows)->sum('unmapped_other_deductions'), 2),
            'preset_deductions' => $presetDeductionTotals,
            'late_deduction' => round(collect($rows)->sum('late_deduction'), 2),
            'total_deductions' => round(collect($rows)->sum('total_deductions'), 2),
            'net_pay' => round(collect($rows)->sum('net_pay'), 2),
            'regular_hours' => round(collect($rows)->sum('regular_hours'), 2),
            'total_overtime_hours' => round(collect($rows)->sum('total_overtime_hours'), 2),
            'vacation_hours' => round(collect($rows)->sum('vacation_hours'), 2),
        ];

        return [
            'rows' => $rows,
            'deduction_columns' => $deductionColumns,
            'totals' => $totals,
            'footnotes' => [
                'overtime_total' => $totals['overtime_amount'],
                'ihss_total' => $totals['ihss_deduction'],
                'rap_total' => $totals['rap_deduction'],
                'isr_total' => $totals['isr_deduction'],
                'other_deductions_total' => $totals['other_deductions'],
                'commissions_total' => $totals['commissions_amount'],
                'deduction_items' => $deductionFootnotes,
            ],
            'monthly_hours_divisor' => $monthlyDivisor,
            'period' => null,
        ];
    }

    protected function matchesOvertimeFilter(
        string $filter,
        float $ot25,
        float $ot50,
        float $ot75,
        float $ot100,
        float $total
    ): bool {
        return match ($filter) {
            'with_overtime' => $total > 0,
            '25' => $ot25 > 0,
            '50' => $ot50 > 0,
            '75' => $ot75 > 0,
            '100' => $ot100 > 0,
            default => true,
        };
    }

    public function getMonthlyHoursDivisor(): float
    {
        $val = Setting::query()->where('setting_key', 'payroll_monthly_hours_divisor')->value('setting_value');
        $parsed = (float) $val;

        return $parsed > 0 ? $parsed : 240.0;
    }

    public function getMinHoursForOvertime(): float
    {
        $val = Setting::query()->where('setting_key', 'payroll_min_hours_for_overtime')->value('setting_value');

        if ($val === null || $val === '') {
            return 88.0;
        }

        return max(0.0, (float) $val);
    }

    /**
     * Descuenta del total de horas extras las horas faltantes para alcanzar el mínimo requerido.
     *
     * @return array{0: float, 1: float, 2: float, 3: float}
     */
    protected function applyMinHoursForOvertime(
        float $normalHours,
        float $minHoursForOvertime,
        float $ot25,
        float $ot50,
        float $ot75,
        float $ot100
    ): array {
        if ($minHoursForOvertime <= 0 || $normalHours >= $minHoursForOvertime) {
            return [$ot25, $ot50, $ot75, $ot100];
        }

        $deficit = round($minHoursForOvertime - $normalHours, 2);
        $buckets = [$ot25, $ot50, $ot75, $ot100];

        foreach ($buckets as $index => $hours) {
            if ($deficit <= 0) {
                break;
            }

            $absorbed = min($hours, $deficit);
            $buckets[$index] = round($hours - $absorbed, 2);
            $deficit = round($deficit - $absorbed, 2);
        }

        return [$buckets[0], $buckets[1], $buckets[2], $buckets[3]];
    }

    /**
     * @return array<int, float>
     */
    protected function getOvertimeMultipliers(): array
    {
        $rules = OvertimeRule::query()->where('active', true)->get();

        $defaults = [
            25 => 1.25,
            50 => 1.50,
            75 => 1.75,
            100 => 2.00,
        ];

        foreach ($rules as $rule) {
            $pct = (int) round((float) $rule->surcharge_percentage);
            if (isset($defaults[$pct])) {
                $defaults[$pct] = (float) $rule->multiplier;
            }
        }

        return $defaults;
    }
}
