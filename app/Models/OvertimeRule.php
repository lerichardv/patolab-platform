<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

/**
 * Representa una regla configurable de recargo por horas extras según tipo de día y franja horaria.
 */
class OvertimeRule extends Model
{
    use Auditable;
    use HasFactory;

    protected $fillable = [
        'name',
        'day_type',
        'start_time',
        'end_time',
        'surcharge_percentage',
        'multiplier',
        'priority',
        'active',
    ];

    protected function casts(): array
    {
        return [
            'surcharge_percentage' => 'decimal:2',
            'multiplier' => 'decimal:2',
            'priority' => 'integer',
            'active' => 'boolean',
        ];
    }
}
