<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

/**
 * Representa el horario laboral normal configurable por día de la semana.
 */
class WorkSchedule extends Model
{
    use Auditable;
    use HasFactory;

    protected $fillable = [
        'day_of_week',
        'day_name',
        'is_working_day',
        'start_time',
        'end_time',
        'break_minutes',
        'break_start_time',
        'break_end_time',
        'expected_hours',
        'late_grace_minutes',
        'active',
    ];

    protected function casts(): array
    {
        return [
            'day_of_week' => 'integer',
            'is_working_day' => 'boolean',
            'break_minutes' => 'integer',
            'expected_hours' => 'decimal:2',
            'late_grace_minutes' => 'integer',
            'active' => 'boolean',
        ];
    }
}
