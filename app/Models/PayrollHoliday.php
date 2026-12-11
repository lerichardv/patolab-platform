<?php

namespace App\Models;

use App\Traits\Auditable;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

/**
 * Representa un feriado nacional aplicable al cálculo doble (+100%) de asistencia y planilla.
 */
class PayrollHoliday extends Model
{
    use Auditable;
    use HasFactory;

    protected $fillable = [
        'name',
        'date',
        'is_recurring',
        'multiplier',
        'active',
    ];

    protected function casts(): array
    {
        return [
            'date' => 'date:Y-m-d',
            'is_recurring' => 'boolean',
            'multiplier' => 'decimal:2',
            'active' => 'boolean',
        ];
    }

    /**
     * Determina si una fecha dada corresponde a un feriado nacional activo.
     */
    public static function isHolidayDate(Carbon|string $date): bool
    {
        $carbon = $date instanceof Carbon ? $date : Carbon::parse($date);
        $dateStr = $carbon->toDateString();
        $monthDay = $carbon->format('m-d');

        $holidays = static::query()->where('active', true)->get(['date', 'is_recurring']);

        foreach ($holidays as $holiday) {
            $holidayDate = $holiday->date instanceof Carbon ? $holiday->date : Carbon::parse($holiday->date);
            if ($holidayDate->toDateString() === $dateStr) {
                return true;
            }
            if ($holiday->is_recurring && $holidayDate->format('m-d') === $monthDay) {
                return true;
            }
        }

        return false;
    }
}
