<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Representa una comisión calculada y asignada a un patólogo por un caso en una fase específica.
 */
class UserCommission extends Model
{
    use Auditable;
    use HasFactory;

    public const STATUS_PENDING_APPROVAL = 'pending_approval';

    public const STATUS_APPROVED = 'approved';

    public const STATUS_CANCELLED = 'cancelled';

    protected $table = 'user_commissions';

    protected $fillable = [
        'user_id',
        'specimen_id',
        'user_commission_rule_id',
        'phase',
        'participant_role',
        'calculation_type',
        'fixed_amount',
        'percentage_value',
        'split_divisor',
        'is_positive_cytology',
        'specimen_base_amount',
        'paid_base_amount',
        'calculated_comission_amount',
        'user_commission_rule_applied',
        'status',
        'created_by',
        'updated_by',
        'approved_by',
        'approved_at',
        'notes',
    ];

    protected $casts = [
        'user_commission_rule_applied' => 'array',
        'fixed_amount' => 'decimal:2',
        'percentage_value' => 'decimal:2',
        'split_divisor' => 'integer',
        'is_positive_cytology' => 'boolean',
        'specimen_base_amount' => 'decimal:2',
        'paid_base_amount' => 'decimal:2',
        'calculated_comission_amount' => 'decimal:2',
        'approved_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function specimen(): BelongsTo
    {
        return $this->belongsTo(Specimen::class, 'specimen_id');
    }

    public function rule(): BelongsTo
    {
        return $this->belongsTo(UserCommissionRule::class, 'user_commission_rule_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function updatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    public function paidBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'paid_by');
    }

    public function approvedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function isApproved(): bool
    {
        return $this->status === self::STATUS_APPROVED;
    }
}
