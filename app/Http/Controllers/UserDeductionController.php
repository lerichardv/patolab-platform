<?php

namespace App\Http\Controllers;

use App\Models\PayrollDeductionPreset;
use App\Models\PayrollEntry;
use App\Models\User;
use App\Models\UserDeduction;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;

class UserDeductionController extends Controller
{
    public function index(Request $request)
    {
        Gate::authorize('payroll.view');

        $typeFilter = $request->get('type', 'loans_advances');
        $statusFilter = $request->get('status', 'all');
        $userIdFilter = $request->get('user_id');
        $search = trim((string) $request->get('search', ''));
        $dateFrom = $request->get('date_from');
        $dateTo = $request->get('date_to');

        $query = UserDeduction::query()
            ->with([
                'user:id,name,email,employee_code,monthly_salary',
                'createdBy:id,name',
            ])
            ->leftJoin('users', 'user_deductions.user_id', '=', 'users.id')
            ->select('user_deductions.*');

        if ($typeFilter === 'loans_advances') {
            $query->whereIn('user_deductions.type', ['loan', 'advance']);
        } elseif ($typeFilter !== 'all' && in_array($typeFilter, ['loan', 'advance', 'ihss', 'isr', 'rap', 'other'], true)) {
            $query->where('user_deductions.type', $typeFilter);
        }

        if ($statusFilter !== 'all' && in_array($statusFilter, ['active', 'paused', 'completed'], true)) {
            $query->where('user_deductions.status', $statusFilter);
        }

        if (! empty($userIdFilter) && $userIdFilter !== 'all') {
            $query->where('user_deductions.user_id', (int) $userIdFilter);
        }

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('users.name', 'like', "%{$search}%")
                    ->orWhere('users.employee_code', 'like', "%{$search}%")
                    ->orWhere('user_deductions.name', 'like', "%{$search}%")
                    ->orWhere('user_deductions.description', 'like', "%{$search}%");
            });
        }

        if (! empty($dateFrom)) {
            $query->whereDate('user_deductions.deduction_date', '>=', $dateFrom);
        }

        if (! empty($dateTo)) {
            $query->whereDate('user_deductions.deduction_date', '<=', $dateTo);
        }

        $statsQuery = clone $query;
        $nonRecurringStats = (clone $statsQuery)->where('user_deductions.is_recurring', false)->get([
            'user_deductions.total_amount',
            'user_deductions.remaining_amount',
            'user_deductions.status',
        ]);

        $totalLoaned = round((float) $nonRecurringStats->sum('total_amount'), 2);
        $totalRemaining = round((float) $nonRecurringStats->whereIn('status', ['active', 'paused'])->sum('remaining_amount'), 2);
        $totalPaid = round(max(0.0, $totalLoaned - $totalRemaining), 2);

        $summaryTotals = [
            'total_loaned' => $totalLoaned,
            'total_paid' => $totalPaid,
            'total_remaining' => $totalRemaining,
            'active_count' => (clone $statsQuery)->where('user_deductions.status', 'active')->count(),
            'paused_count' => (clone $statsQuery)->where('user_deductions.status', 'paused')->count(),
            'completed_count' => (clone $statsQuery)->where('user_deductions.status', 'completed')->count(),
            'total_count' => (clone $statsQuery)->count(),
        ];

        $canViewSalaries = Gate::allows('users.view_salaries');

        $deductions = $query
            ->orderByDesc('user_deductions.deduction_date')
            ->orderByDesc('user_deductions.id')
            ->paginate(15)
            ->withQueryString();

        if ($canViewSalaries) {
            $deductions->getCollection()->each(fn (UserDeduction $d) => $d->user?->makeVisible(['monthly_salary']));
        }

        $users = User::where('active', true)
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'employee_code', 'monthly_salary']);

        if ($canViewSalaries) {
            $users->each(fn (User $u) => $u->makeVisible(['monthly_salary']));
        }

        $allRecentDeductions = UserDeduction::with('user:id,name,employee_code,monthly_salary')
            ->orderByDesc('deduction_date')
            ->orderByDesc('id')
            ->limit(150)
            ->get();

        if ($canViewSalaries) {
            $allRecentDeductions->each(fn (UserDeduction $d) => $d->user?->makeVisible(['monthly_salary']));
        }

        return Inertia::render('payroll/loans/index', [
            'deductions' => $deductions,
            'allRecentDeductions' => $allRecentDeductions,
            'summaryTotals' => $summaryTotals,
            'users' => $users,
            'filters' => [
                'search' => $search ?: null,
                'user_id' => $userIdFilter && $userIdFilter !== 'all' ? (string) $userIdFilter : null,
                'type' => $typeFilter,
                'status' => $statusFilter,
                'date_from' => $dateFrom,
                'date_to' => $dateTo,
            ],
        ]);
    }

    public function show(UserDeduction $userDeduction)
    {
        Gate::authorize('payroll.view');

        $userDeduction->load([
            'user:id,name,email,employee_code,monthly_salary',
            'createdBy:id,name',
        ]);

        if (Gate::allows('users.view_salaries')) {
            $userDeduction->user?->makeVisible(['monthly_salary']);
        }

        $entries = PayrollEntry::query()
            ->with(['period.paidBy:id,name', 'period.createdBy:id,name'])
            ->where('user_id', $userDeduction->user_id)
            ->orderByDesc('id')
            ->get();

        $installmentHistory = [];
        foreach ($entries as $entry) {
            $items = $entry->calculation_breakdown['deduction_items'] ?? [];
            if (! is_array($items)) {
                continue;
            }

            foreach ($items as $item) {
                if ((int) ($item['id'] ?? 0) === $userDeduction->id) {
                    $period = $entry->period;
                    $installmentHistory[] = [
                        'payroll_entry_id' => $entry->id,
                        'payroll_period_id' => $entry->payroll_period_id,
                        'period_name' => $period?->name ?? 'Planilla',
                        'start_date' => $period?->start_date?->toDateString(),
                        'end_date' => $period?->end_date?->toDateString(),
                        'period_status' => $period?->status ?? 'draft',
                        'paid_at' => $period?->paid_at?->toDateTimeString(),
                        'paid_by_name' => $period?->paidBy?->name,
                        'amount_applied' => round((float) ($item['amount'] ?? 0), 2),
                    ];
                }
            }
        }

        $calcType = ($userDeduction->calculation_type ?? 'fixed') === 'percentage' ? 'percentage' : 'fixed';
        $biweeklySalary = $userDeduction->user?->monthly_salary ? ((float) $userDeduction->user->monthly_salary / 2) : 0.0;
        $installmentAmount = $calcType === 'percentage' && $userDeduction->percentage !== null
            ? round($biweeklySalary * (((float) $userDeduction->percentage) / 100), 2)
            : round((float) $userDeduction->installment_amount, 2);

        $totalAmount = round((float) $userDeduction->total_amount, 2);
        $remainingAmount = round((float) $userDeduction->remaining_amount, 2);
        $paidAmount = $userDeduction->is_recurring
            ? round((float) collect($installmentHistory)->where('period_status', 'paid')->sum('amount_applied'), 2)
            : round(max(0.0, $totalAmount - $remainingAmount), 2);
        $progressPercent = (! $userDeduction->is_recurring && $totalAmount > 0)
            ? min(100.0, round(($paidAmount / $totalAmount) * 100, 1))
            : 0.0;
        $remainingInstallments = (! $userDeduction->is_recurring && $installmentAmount > 0 && $remainingAmount > 0)
            ? (int) ceil($remainingAmount / $installmentAmount)
            : 0;

        return response()->json([
            'deduction' => $userDeduction,
            'metrics' => [
                'total_amount' => $totalAmount,
                'paid_amount' => $paidAmount,
                'remaining_amount' => $remainingAmount,
                'progress_percent' => $progressPercent,
                'installment_amount' => $installmentAmount,
                'monthly_amount' => round($installmentAmount * 2, 2),
                'remaining_installments' => $remainingInstallments,
                'is_installment_plan' => ! $userDeduction->is_recurring && $totalAmount > $installmentAmount && $installmentAmount > 0,
            ],
            'installment_history' => $installmentHistory,
        ]);
    }

    public function store(Request $request)
    {
        Gate::authorize('payroll.manage');

        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'preset_id' => 'nullable|integer|exists:payroll_deduction_presets,id',
            'type' => 'required|in:ihss,isr,rap,loan,advance,other',
            'name' => 'required|string|max:255',
            'calculation_type' => 'nullable|in:fixed,percentage',
            'percentage' => 'required_if:calculation_type,percentage|nullable|numeric|min:0.01|max:100',
            'description' => 'nullable|string|max:255',
            'deduction_date' => 'nullable|date',
            'total_amount' => 'required_unless:calculation_type,percentage|nullable|numeric|min:0.01',
            'installment_amount' => 'required_unless:calculation_type,percentage|nullable|numeric|min:0.01',
            'is_recurring' => 'boolean',
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date|after_or_equal:start_date',
            'notes' => 'nullable|string|max:1000',
        ], [
            'user_id.required' => 'Seleccione un colaborador.',
            'name.required' => 'El concepto es obligatorio.',
            'percentage.required_if' => 'El porcentaje es obligatorio.',
            'percentage.min' => 'El porcentaje debe ser mayor a 0.',
            'percentage.max' => 'El porcentaje no puede superar el 100%.',
            'total_amount.required_unless' => 'El monto total es obligatorio.',
            'installment_amount.required_unless' => 'La cuota quincenal es obligatoria.',
        ]);

        $isRecurring = (bool) ($validated['is_recurring'] ?? false);
        $calcType = ($validated['calculation_type'] ?? 'fixed') === 'percentage' ? 'percentage' : 'fixed';
        $percentage = $calcType === 'percentage' ? round((float) $validated['percentage'], 4) : null;

        $targetUser = User::find($validated['user_id']);
        $biweeklySalary = $targetUser?->monthly_salary ? ((float) $targetUser->monthly_salary / 2) : 0.0;

        if ($calcType === 'percentage') {
            $computed = round($biweeklySalary * (((float) $percentage) / 100), 2);
            $installmentAmount = $computed;
            $totalAmount = ! empty($validated['total_amount']) ? round((float) $validated['total_amount'], 2) : $computed;
        } else {
            $installmentAmount = round((float) $validated['installment_amount'], 2);
            $totalAmount = round((float) $validated['total_amount'], 2);
        }

        UserDeduction::create([
            'user_id' => $validated['user_id'],
            'preset_id' => $validated['preset_id'] ?? null,
            'type' => $validated['type'],
            'name' => $validated['name'],
            'calculation_type' => $calcType,
            'percentage' => $percentage,
            'description' => $validated['description'] ?? $validated['name'],
            'deduction_date' => $validated['deduction_date'] ?? null,
            'total_amount' => $totalAmount,
            'remaining_amount' => $totalAmount,
            'installment_amount' => $installmentAmount,
            'is_recurring' => $isRecurring,
            'is_profile_deduction' => in_array($validated['type'], ['ihss', 'isr', 'rap', 'other'], true) && $isRecurring,
            'start_date' => $validated['start_date'] ?? null,
            'end_date' => $validated['end_date'] ?? null,
            'status' => 'active',
            'notes' => $validated['notes'] ?? null,
            'created_by' => auth()->id(),
        ]);

        return redirect()->back()->with('success', 'Deducción registrada correctamente.');
    }

    public function update(Request $request, UserDeduction $userDeduction)
    {
        Gate::authorize('payroll.manage');

        $validated = $request->validate([
            'type' => 'sometimes|required|in:ihss,isr,rap,loan,advance,other',
            'name' => 'sometimes|required|string|max:255',
            'calculation_type' => 'nullable|in:fixed,percentage',
            'percentage' => 'required_if:calculation_type,percentage|nullable|numeric|min:0.01|max:100',
            'description' => 'nullable|string|max:255',
            'deduction_date' => 'nullable|date',
            'total_amount' => 'sometimes|required_unless:calculation_type,percentage|nullable|numeric|min:0.01',
            'remaining_amount' => 'sometimes|required_unless:calculation_type,percentage|nullable|numeric|min:0',
            'installment_amount' => 'sometimes|required_unless:calculation_type,percentage|nullable|numeric|min:0.01',
            'is_recurring' => 'boolean',
            'start_date' => 'nullable|date',
            'end_date' => 'nullable|date|after_or_equal:start_date',
            'status' => 'required|in:active,paused,completed',
            'notes' => 'nullable|string|max:1000',
        ]);

        if (! $request->hasAny(['type', 'name', 'calculation_type', 'total_amount', 'installment_amount'])) {
            $updateData = ['status' => $validated['status']];
            if (array_key_exists('remaining_amount', $validated) && $validated['remaining_amount'] !== null) {
                $updateData['remaining_amount'] = round((float) $validated['remaining_amount'], 2);
            } elseif ($validated['status'] === 'completed' && ! $userDeduction->is_recurring) {
                $updateData['remaining_amount'] = 0.00;
            }
            if (array_key_exists('notes', $validated)) {
                $updateData['notes'] = $validated['notes'];
            }

            $userDeduction->update($updateData);

            return redirect()->back()->with('success', 'Estado de la deducción actualizado correctamente.');
        }

        $calcType = ($validated['calculation_type'] ?? $userDeduction->calculation_type ?? 'fixed') === 'percentage' ? 'percentage' : 'fixed';
        $percentage = $calcType === 'percentage' ? round((float) ($validated['percentage'] ?? $userDeduction->percentage), 4) : null;

        if ($calcType === 'percentage') {
            $biweeklySalary = $userDeduction->user?->monthly_salary ? ((float) $userDeduction->user->monthly_salary / 2) : 0.0;
            $computed = round($biweeklySalary * (((float) $percentage) / 100), 2);
            $validated['installment_amount'] = $computed;
            $validated['total_amount'] = ! empty($validated['total_amount']) ? round((float) $validated['total_amount'], 2) : $computed;
            $validated['remaining_amount'] = isset($validated['remaining_amount']) && $validated['remaining_amount'] !== null
                ? round((float) $validated['remaining_amount'], 2)
                : $computed;
        }

        $validated['calculation_type'] = $calcType;
        $validated['percentage'] = $percentage;

        $userDeduction->update($validated);

        return redirect()->back()->with('success', 'Deducción actualizada correctamente.');
    }

    public function destroy(UserDeduction $userDeduction)
    {
        Gate::authorize('payroll.manage');

        $userDeduction->delete();

        return redirect()->back()->with('success', 'Deducción eliminada correctamente.');
    }

    /**
     * Retorna el catálogo de tipos de deducción y empleados activos con sus deducciones de perfil actuales
     * para la ventana de asignación masiva de deducciones.
     */
    public function bulkPreview(): JsonResponse
    {
        Gate::authorize('payroll.manage');

        $canViewSalaries = Gate::allows('users.view_salaries');

        $presets = PayrollDeductionPreset::query()
            ->where('active', true)
            ->orderBy('type')
            ->orderBy('name')
            ->get([
                'id',
                'type',
                'name',
                'calculation_type',
                'min_salary',
                'max_salary',
                'default_amount',
                'percentage',
                'notes',
            ]);

        $employees = User::query()
            ->where('active', true)
            ->with([
                'role:id,name,slug',
                'profileDeductions' => fn ($q) => $q->orderBy('id'),
            ])
            ->orderBy('name')
            ->get([
                'id',
                'name',
                'email',
                'employee_code',
                'role_id',
                'receives_payroll',
                'monthly_salary',
            ])
            ->map(function (User $user) use ($canViewSalaries) {
                return [
                    'id' => $user->id,
                    'name' => $user->name,
                    'email' => $user->email,
                    'employee_code' => $user->employee_code,
                    'role_name' => $user->role?->name,
                    'receives_payroll' => (bool) $user->receives_payroll,
                    'monthly_salary' => $canViewSalaries && $user->monthly_salary !== null
                        ? (float) $user->monthly_salary
                        : null,
                    'profile_deductions' => $user->profileDeductions
                        ->where('status', 'active')
                        ->values()
                        ->map(fn (UserDeduction $d) => [
                            'id' => $d->id,
                            'preset_id' => $d->preset_id,
                            'type' => $d->type,
                            'name' => $d->name,
                            'calculation_type' => $d->calculation_type ?: 'fixed',
                            'installment_amount' => (float) $d->installment_amount,
                            'percentage' => $d->percentage !== null ? (float) $d->percentage : null,
                            'status' => $d->status,
                        ])
                        ->all(),
                ];
            })
            ->values();

        return response()->json([
            'presets' => $presets,
            'employees' => $employees,
            'can_view_salaries' => $canViewSalaries,
        ]);
    }

    /**
     * Aplica o sobrescribe masivamente deducciones recurrentes de perfil para los empleados seleccionados
     * sin afectar préstamos ni anticipos existentes.
     */
    public function bulkAssign(Request $request)
    {
        Gate::authorize('payroll.manage');

        $mode = (string) $request->input('mode', 'merge');

        $validated = $request->validate([
            'mode' => 'required|in:merge,replace',
            'user_ids' => 'required|array|min:1',
            'user_ids.*' => 'integer|exists:users,id',
            'respect_salary_brackets' => 'boolean',
            'deductions' => $mode === 'merge' ? 'required|array|min:1' : 'present|array',
            'deductions.*.preset_id' => 'required|integer|exists:payroll_deduction_presets,id',
            'deductions.*.name' => 'required|string|max:255',
            'deductions.*.calculation_type' => 'required|in:fixed,percentage',
            'deductions.*.installment_amount' => 'exclude_unless:deductions.*.calculation_type,fixed|required|numeric|min:0.01',
            'deductions.*.percentage' => 'exclude_unless:deductions.*.calculation_type,percentage|required|numeric|min:0.01|max:100',
        ], [
            'user_ids.required' => 'Seleccione al menos un colaborador.',
            'user_ids.min' => 'Seleccione al menos un colaborador.',
            'deductions.required' => 'Agregue al menos una deducción para aplicar.',
            'deductions.min' => 'Agregue al menos una deducción para aplicar.',
            'deductions.*.preset_id.required' => 'Seleccione un tipo de deducción.',
            'deductions.*.name.required' => 'El nombre o concepto de la deducción es obligatorio.',
            'deductions.*.installment_amount.required' => 'El monto quincenal de la deducción es obligatorio.',
            'deductions.*.installment_amount.min' => 'El monto quincenal debe ser mayor a 0.',
            'deductions.*.percentage.required' => 'El porcentaje de la deducción es obligatorio.',
            'deductions.*.percentage.min' => 'El porcentaje debe ser mayor a 0.',
            'deductions.*.percentage.max' => 'El porcentaje no puede superar el 100%.',
        ]);

        $respectBrackets = (bool) ($validated['respect_salary_brackets'] ?? false);
        $deductionItems = $validated['deductions'] ?? [];
        $userIds = array_values(array_unique(array_map('intval', $validated['user_ids'])));

        $users = User::query()
            ->whereIn('id', $userIds)
            ->get(['id', 'name', 'monthly_salary', 'receives_payroll']);

        $presetIds = collect($deductionItems)->pluck('preset_id')->filter()->unique()->values()->all();
        $presets = PayrollDeductionPreset::whereIn('id', $presetIds)->get()->keyBy('id');

        $appliedCount = 0;
        $updatedEmployees = 0;
        $skippedByBracket = 0;

        DB::transaction(function () use (
            $users,
            $deductionItems,
            $presets,
            $mode,
            $respectBrackets,
            &$appliedCount,
            &$updatedEmployees,
            &$skippedByBracket
        ) {
            foreach ($users as $targetUser) {
                $monthlySalary = $targetUser->monthly_salary !== null ? (float) $targetUser->monthly_salary : 0.0;
                $biweeklySalary = $monthlySalary / 2;

                if ($mode === 'replace') {
                    UserDeduction::where('user_id', $targetUser->id)
                        ->where('is_profile_deduction', true)
                        ->delete();
                }

                $userTouched = $mode === 'replace';

                foreach ($deductionItems as $item) {
                    /** @var PayrollDeductionPreset|null $preset */
                    $preset = $presets->get((int) $item['preset_id']);
                    if (! $preset) {
                        continue;
                    }

                    if ($respectBrackets) {
                        $minSal = $preset->min_salary !== null ? (float) $preset->min_salary : 0.0;
                        $maxSal = $preset->max_salary !== null ? (float) $preset->max_salary : null;

                        if ($monthlySalary < $minSal || ($maxSal !== null && $monthlySalary > $maxSal)) {
                            $skippedByBracket++;

                            continue;
                        }
                    }

                    $calcType = $item['calculation_type'] === 'percentage' ? 'percentage' : 'fixed';
                    $percentage = $calcType === 'percentage' ? round((float) $item['percentage'], 4) : null;
                    $amount = $calcType === 'percentage'
                        ? round($biweeklySalary * (((float) $percentage) / 100), 2)
                        : round((float) $item['installment_amount'], 2);

                    $name = trim((string) $item['name']);

                    $payload = [
                        'preset_id' => $preset->id,
                        'type' => $preset->type,
                        'name' => $name,
                        'calculation_type' => $calcType,
                        'percentage' => $percentage,
                        'description' => $name,
                        'total_amount' => $amount,
                        'remaining_amount' => $amount,
                        'installment_amount' => $amount,
                        'is_recurring' => true,
                        'is_profile_deduction' => true,
                        'status' => 'active',
                    ];

                    if ($mode === 'merge') {
                        $existing = UserDeduction::query()
                            ->where('user_id', $targetUser->id)
                            ->where('is_profile_deduction', true)
                            ->where('preset_id', $preset->id)
                            ->where('name', $name)
                            ->first()
                            ?? UserDeduction::query()
                                ->where('user_id', $targetUser->id)
                                ->where('is_profile_deduction', true)
                                ->where('preset_id', $preset->id)
                                ->first();

                        if ($existing) {
                            $existing->update($payload);
                        } else {
                            UserDeduction::create([
                                ...$payload,
                                'user_id' => $targetUser->id,
                                'created_by' => auth()->id(),
                            ]);
                        }
                    } else {
                        UserDeduction::create([
                            ...$payload,
                            'user_id' => $targetUser->id,
                            'created_by' => auth()->id(),
                        ]);
                    }

                    $appliedCount++;
                    $userTouched = true;
                }

                if ($userTouched) {
                    $updatedEmployees++;
                }
            }
        });

        $message = $mode === 'replace'
            ? "Deducciones de perfil sobrescritas en {$updatedEmployees} colaborador(es) ({$appliedCount} deducción(es) asignadas)."
            : "Deducciones aplicadas a {$updatedEmployees} colaborador(es) ({$appliedCount} asignación(es)).";

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => $message,
                'updated_employees' => $updatedEmployees,
                'applied_count' => $appliedCount,
                'skipped_by_bracket' => $skippedByBracket,
            ]);
        }

        return redirect()->back()->with('success', $message);
    }
}
