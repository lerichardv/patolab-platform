<?php

namespace App\Http\Controllers;

use App\Models\PayrollEntry;
use App\Models\PayrollPeriod;
use App\Models\UserDeduction;
use App\Services\PayrollCalculationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

class PayrollPeriodController extends Controller
{
    public function __construct(
        protected PayrollCalculationService $payrollService
    ) {}

    /**
     * Genera o actualiza un cierre de planilla quincenal con los valores actuales.
     */
    public function store(Request $request)
    {
        Gate::authorize('payroll.manage');

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'start_date' => 'required|date',
            'end_date' => 'required|date|after_or_equal:start_date',
            'notes' => 'nullable|string|max:2000',
        ]);

        $summary = $this->payrollService->calculateSummary($validated['start_date'], $validated['end_date']);

        DB::transaction(function () use ($validated, $summary) {
            $period = PayrollPeriod::updateOrCreate(
                [
                    'start_date' => $validated['start_date'],
                    'end_date' => $validated['end_date'],
                ],
                [
                    'name' => $validated['name'],
                    'status' => 'draft',
                    'notes' => $validated['notes'] ?? null,
                    'created_by' => auth()->id(),
                ]
            );

            $period->entries()->delete();

            foreach ($summary['rows'] as $index => $row) {
                PayrollEntry::create([
                    'payroll_period_id' => $period->id,
                    'user_id' => $row['user_id'],
                    'sort_order' => $index + 1,
                    'biweekly_salary' => $row['biweekly_salary'],
                    'hourly_rate' => $row['hourly_rate'],
                    'regular_hours' => $row['regular_hours'],
                    'overtime_25_hours' => $row['overtime_25_hours'],
                    'overtime_50_hours' => $row['overtime_50_hours'],
                    'overtime_75_hours' => $row['overtime_75_hours'],
                    'overtime_100_hours' => $row['overtime_100_hours'],
                    'overtime_amount' => $row['overtime_amount'],
                    'vacation_hours' => $row['vacation_hours'],
                    'vacation_amount' => $row['vacation_amount'],
                    'commissions_amount' => $row['commissions_amount'],
                    'subtotal' => $row['subtotal'],
                    'ihss_deduction' => $row['ihss_deduction'],
                    'isr_deduction' => $row['isr_deduction'],
                    'rap_deduction' => $row['rap_deduction'],
                    'loan_advance_deduction' => $row['loan_advance_deduction'],
                    'other_deductions' => $row['other_deductions'],
                    'late_deduction' => $row['late_deduction'],
                    'total_deductions' => $row['total_deductions'],
                    'net_pay' => $row['net_pay'],
                    'bank_snapshot' => [
                        'bank_name' => $row['bank_name'],
                        'bank_account_type' => $row['bank_account_type'],
                        'bank_account_number' => $row['bank_account_number'],
                    ],
                    'calculation_breakdown' => [
                        'overtime_breakdown' => $row['overtime_breakdown'],
                        'deduction_items' => $row['deduction_items'],
                    ],
                ]);
            }

            $this->recalculatePeriodTotals($period);
        });

        return redirect()->back()->with('success', 'Cierre de planilla generado correctamente.');
    }

    /**
     * Permite al administrador ajustar manualmente las deducciones o montos de un colaborador en un cierre guardado.
     */
    public function updateEntry(Request $request, PayrollPeriod $payrollPeriod, PayrollEntry $payrollEntry)
    {
        Gate::authorize('payroll.manage');

        if ($payrollEntry->payroll_period_id !== $payrollPeriod->id) {
            abort(404);
        }

        if ($payrollPeriod->status === 'paid') {
            return redirect()->back()->withErrors(['error' => 'No se puede modificar una planilla que ya fue marcada como pagada.']);
        }

        $validated = $request->validate([
            'biweekly_salary' => 'required|numeric|min:0',
            'overtime_amount' => 'required|numeric|min:0',
            'vacation_amount' => 'required|numeric|min:0',
            'commissions_amount' => 'required|numeric|min:0',
            'ihss_deduction' => 'required|numeric|min:0',
            'isr_deduction' => 'required|numeric|min:0',
            'rap_deduction' => 'required|numeric|min:0',
            'loan_advance_deduction' => 'required|numeric|min:0',
            'other_deductions' => 'required|numeric|min:0',
            'late_deduction' => 'required|numeric|min:0',
        ]);

        $subtotal = round(
            (float) $validated['biweekly_salary'] +
            (float) $validated['overtime_amount'] +
            (float) $validated['vacation_amount'] +
            (float) $validated['commissions_amount'],
            2
        );

        $totalDeductions = round(
            (float) $validated['ihss_deduction'] +
            (float) $validated['isr_deduction'] +
            (float) $validated['rap_deduction'] +
            (float) $validated['loan_advance_deduction'] +
            (float) $validated['other_deductions'] +
            (float) $validated['late_deduction'],
            2
        );

        $netPay = round($subtotal - $totalDeductions, 2);

        DB::transaction(function () use ($payrollEntry, $payrollPeriod, $validated, $subtotal, $totalDeductions, $netPay) {
            $payrollEntry->update([
                ...$validated,
                'subtotal' => $subtotal,
                'total_deductions' => $totalDeductions,
                'net_pay' => $netPay,
            ]);

            $this->recalculatePeriodTotals($payrollPeriod);
        });

        return redirect()->back()->with('success', 'Montos de la planilla actualizados correctamente.');
    }

    /**
     * Marca el período como pagado y descuenta saldos pendientes de préstamos/anticipos.
     */
    public function markPaid(PayrollPeriod $payrollPeriod)
    {
        Gate::authorize('payroll.manage');

        if ($payrollPeriod->status === 'paid') {
            return redirect()->back()->withErrors(['error' => 'Este período ya fue marcado como pagado.']);
        }

        DB::transaction(function () use ($payrollPeriod) {
            $payrollPeriod->load('entries');

            foreach ($payrollPeriod->entries as $entry) {
                $items = $entry->calculation_breakdown['deduction_items'] ?? [];
                foreach ($items as $item) {
                    if (empty($item['id'])) {
                        continue;
                    }
                    $deduction = UserDeduction::find($item['id']);
                    if ($deduction && ! $deduction->is_recurring && $deduction->status === 'active') {
                        $newRemaining = max(0, round((float) $deduction->remaining_amount - (float) $item['amount'], 2));
                        $deduction->update([
                            'remaining_amount' => $newRemaining,
                            'status' => $newRemaining <= 0 ? 'completed' : 'active',
                        ]);
                    }
                }
            }

            $payrollPeriod->update([
                'status' => 'paid',
                'approved_by' => $payrollPeriod->approved_by ?? auth()->id(),
                'approved_at' => $payrollPeriod->approved_at ?? now(),
                'paid_by' => auth()->id(),
                'paid_at' => now(),
            ]);
        });

        return redirect()->back()->with('success', 'Planilla marcada como pagada correctamente.');
    }

    protected function recalculatePeriodTotals(PayrollPeriod $period): void
    {
        $entries = $period->entries()->get();

        $period->update([
            'total_base_salary' => round((float) $entries->sum('biweekly_salary'), 2),
            'total_overtime' => round((float) $entries->sum('overtime_amount'), 2),
            'total_vacation' => round((float) $entries->sum('vacation_amount'), 2),
            'total_commissions' => round((float) $entries->sum('commissions_amount'), 2),
            'total_subtotal' => round((float) $entries->sum('subtotal'), 2),
            'total_ihss' => round((float) $entries->sum('ihss_deduction'), 2),
            'total_isr' => round((float) $entries->sum('isr_deduction'), 2),
            'total_rap' => round((float) $entries->sum('rap_deduction'), 2),
            'total_loans_advances' => round((float) $entries->sum('loan_advance_deduction'), 2),
            'total_other_deductions' => round((float) $entries->sum('other_deductions'), 2),
            'total_late_deductions' => round((float) $entries->sum('late_deduction'), 2),
            'total_deductions' => round((float) $entries->sum('total_deductions'), 2),
            'total_net' => round((float) $entries->sum('net_pay'), 2),
        ]);
    }
}
