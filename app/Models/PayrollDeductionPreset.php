<?php

namespace App\Models;

use App\Traits\Auditable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

/**
 * Catálogo opcional de plantillas o referencias de deducciones para uso del administrador.
 */
class PayrollDeductionPreset extends Model
{
    use Auditable;
    use HasFactory;

    protected $fillable = [
        'type',
        'name',
        'calculation_type',
        'min_salary',
        'max_salary',
        'default_amount',
        'percentage',
        'notes',
        'active',
    ];

    protected function casts(): array
    {
        return [
            'min_salary' => 'decimal:2',
            'max_salary' => 'decimal:2',
            'default_amount' => 'decimal:2',
            'percentage' => 'decimal:4',
            'active' => 'boolean',
        ];
    }
}
