<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Representa un cierre o período de planilla quincenal guardado.
 */
class PayrollPeriod extends Model
{
    use Auditable;
    use HasFactory;

    protected $fillable = [
        'name',
        'start_date',
        'end_date',
        'status',
        'total_base_salary',
        'total_overtime',
        'total_vacation',
        'total_commissions',
        'total_subtotal',
        'total_ihss',
        'total_isr',
        'total_rap',
        'total_loans_advances',
        'total_other_deductions',
        'total_late_deductions',
        'total_deductions',
        'total_net',
        'notes',
        'created_by',
        'approved_by',
        'approved_at',
        'paid_by',
        'paid_at',
    ];

    protected function casts(): array
    {
        return [
            'start_date' => 'date:Y-m-d',
            'end_date' => 'date:Y-m-d',
            'total_base_salary' => 'decimal:2',
            'total_overtime' => 'decimal:2',
            'total_vacation' => 'decimal:2',
            'total_commissions' => 'decimal:2',
            'total_subtotal' => 'decimal:2',
            'total_ihss' => 'decimal:2',
            'total_isr' => 'decimal:2',
            'total_rap' => 'decimal:2',
            'total_loans_advances' => 'decimal:2',
            'total_other_deductions' => 'decimal:2',
            'total_late_deductions' => 'decimal:2',
            'total_deductions' => 'decimal:2',
            'total_net' => 'decimal:2',
            'approved_at' => 'datetime',
            'paid_at' => 'datetime',
        ];
    }

    public function entries(): HasMany
    {
        return $this->hasMany(PayrollEntry::class)->orderBy('sort_order');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function approvedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function paidBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'paid_by');
    }
}
