<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Registro diario de entradas, salidas, horas extras, vacaciones y llegadas tarde.
 */
class AttendanceRecord extends Model
{
    use Auditable;
    use HasFactory;

    protected $fillable = [
        'user_id',
        'work_date',
        'entry_type',
        'clock_in_at',
        'clock_out_at',
        'clock_in_method',
        'regular_hours',
        'overtime_25_hours',
        'overtime_50_hours',
        'overtime_75_hours',
        'overtime_100_hours',
        'vacation_hours',
        'is_holiday',
        'is_sunday',
        'is_late',
        'late_minutes',
        'late_status',
        'late_reason',
        'late_reviewed_by',
        'late_reviewed_at',
        'vacation_approved',
        'vacation_approved_by',
        'notes',
        'created_by',
        'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'work_date' => 'date:Y-m-d',
            'clock_in_at' => 'datetime',
            'clock_out_at' => 'datetime',
            'regular_hours' => 'decimal:2',
            'overtime_25_hours' => 'decimal:2',
            'overtime_50_hours' => 'decimal:2',
            'overtime_75_hours' => 'decimal:2',
            'overtime_100_hours' => 'decimal:2',
            'vacation_hours' => 'decimal:2',
            'is_holiday' => 'boolean',
            'is_sunday' => 'boolean',
            'is_late' => 'boolean',
            'late_minutes' => 'integer',
            'late_reviewed_at' => 'datetime',
            'vacation_approved' => 'boolean',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function lateReviewedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'late_reviewed_by');
    }

    public function vacationApprovedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'vacation_approved_by');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function updatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
