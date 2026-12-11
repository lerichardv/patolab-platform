<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Representa préstamos, anticipos y otras deducciones asignadas a un usuario.
 */
class UserDeduction extends Model
{
    use Auditable;
    use HasFactory;

    protected $fillable = [
        'user_id',
        'preset_id',
        'type',
        'name',
        'calculation_type',
        'percentage',
        'description',
        'deduction_date',
        'total_amount',
        'remaining_amount',
        'installment_amount',
        'is_recurring',
        'is_profile_deduction',
        'start_date',
        'end_date',
        'status',
        'notes',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'deduction_date' => 'date:Y-m-d',
            'start_date' => 'date:Y-m-d',
            'end_date' => 'date:Y-m-d',
            'total_amount' => 'decimal:2',
            'remaining_amount' => 'decimal:2',
            'installment_amount' => 'decimal:2',
            'percentage' => 'decimal:4',
            'is_recurring' => 'boolean',
            'is_profile_deduction' => 'boolean',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function preset(): BelongsTo
    {
        return $this->belongsTo(PayrollDeductionPreset::class, 'preset_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
