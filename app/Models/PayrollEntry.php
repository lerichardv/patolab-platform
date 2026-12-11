<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Detalle individual por empleado dentro de un período de planilla quincenal guardado.
 */
class PayrollEntry extends Model
{
    use Auditable;
    use HasFactory;

    protected $fillable = [
        'payroll_period_id',
        'user_id',
        'sort_order',
        'biweekly_salary',
        'hourly_rate',
        'regular_hours',
        'overtime_25_hours',
        'overtime_50_hours',
        'overtime_75_hours',
        'overtime_100_hours',
        'overtime_amount',
        'vacation_hours',
        'vacation_amount',
        'commissions_amount',
        'subtotal',
        'ihss_deduction',
        'isr_deduction',
        'rap_deduction',
        'loan_advance_deduction',
        'other_deductions',
        'late_deduction',
        'total_deductions',
        'net_pay',
        'bank_snapshot',
        'calculation_breakdown',
    ];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'biweekly_salary' => 'decimal:2',
            'hourly_rate' => 'decimal:4',
            'regular_hours' => 'decimal:2',
            'overtime_25_hours' => 'decimal:2',
            'overtime_50_hours' => 'decimal:2',
            'overtime_75_hours' => 'decimal:2',
            'overtime_100_hours' => 'decimal:2',
            'overtime_amount' => 'decimal:2',
            'vacation_hours' => 'decimal:2',
            'vacation_amount' => 'decimal:2',
            'commissions_amount' => 'decimal:2',
            'subtotal' => 'decimal:2',
            'ihss_deduction' => 'decimal:2',
            'isr_deduction' => 'decimal:2',
            'rap_deduction' => 'decimal:2',
            'loan_advance_deduction' => 'decimal:2',
            'other_deductions' => 'decimal:2',
            'late_deduction' => 'decimal:2',
            'total_deductions' => 'decimal:2',
            'net_pay' => 'decimal:2',
            'bank_snapshot' => 'array',
            'calculation_breakdown' => 'array',
        ];
    }

    public function period(): BelongsTo
    {
        return $this->belongsTo(PayrollPeriod::class, 'payroll_period_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
