<?php

namespace Database\Seeders;

use App\Models\OvertimeRule;
use App\Models\PayrollDeductionPreset;
use App\Models\PayrollHoliday;
use App\Models\WorkSchedule;
use Illuminate\Database\Seeder;

class PayrollSeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $schedules = [
            [
                'day_of_week' => 0,
                'day_name' => 'Domingo',
                'is_working_day' => false,
                'start_time' => null,
                'end_time' => null,
                'break_minutes' => 0,
                'break_start_time' => null,
                'break_end_time' => null,
                'expected_hours' => 0.00,
                'late_grace_minutes' => 0,
                'active' => true,
            ],
            [
                'day_of_week' => 1,
                'day_name' => 'Lunes',
                'is_working_day' => true,
                'start_time' => '08:00:00',
                'end_time' => '17:00:00',
                'break_minutes' => 60,
                'break_start_time' => '12:00:00',
                'break_end_time' => '13:00:00',
                'expected_hours' => 8.00,
                'late_grace_minutes' => 0,
                'active' => true,
            ],
            [
                'day_of_week' => 2,
                'day_name' => 'Martes',
                'is_working_day' => true,
                'start_time' => '08:00:00',
                'end_time' => '17:00:00',
                'break_minutes' => 60,
                'break_start_time' => '12:00:00',
                'break_end_time' => '13:00:00',
                'expected_hours' => 8.00,
                'late_grace_minutes' => 0,
                'active' => true,
            ],
            [
                'day_of_week' => 3,
                'day_name' => 'Miércoles',
                'is_working_day' => true,
                'start_time' => '08:00:00',
                'end_time' => '17:00:00',
                'break_minutes' => 60,
                'break_start_time' => '12:00:00',
                'break_end_time' => '13:00:00',
                'expected_hours' => 8.00,
                'late_grace_minutes' => 0,
                'active' => true,
            ],
            [
                'day_of_week' => 4,
                'day_name' => 'Jueves',
                'is_working_day' => true,
                'start_time' => '08:00:00',
                'end_time' => '17:00:00',
                'break_minutes' => 60,
                'break_start_time' => '12:00:00',
                'break_end_time' => '13:00:00',
                'expected_hours' => 8.00,
                'late_grace_minutes' => 0,
                'active' => true,
            ],
            [
                'day_of_week' => 5,
                'day_name' => 'Viernes',
                'is_working_day' => true,
                'start_time' => '08:00:00',
                'end_time' => '17:00:00',
                'break_minutes' => 60,
                'break_start_time' => '12:00:00',
                'break_end_time' => '13:00:00',
                'expected_hours' => 8.00,
                'late_grace_minutes' => 0,
                'active' => true,
            ],
            [
                'day_of_week' => 6,
                'day_name' => 'Sábado',
                'is_working_day' => true,
                'start_time' => '08:00:00',
                'end_time' => '12:00:00',
                'break_minutes' => 0,
                'break_start_time' => null,
                'break_end_time' => null,
                'expected_hours' => 4.00,
                'late_grace_minutes' => 0,
                'active' => true,
            ],
        ];

        foreach ($schedules as $schedule) {
            WorkSchedule::updateOrCreate(
                ['day_of_week' => $schedule['day_of_week']],
                $schedule
            );
        }

        $overtimeRules = [
            // Lunes a Viernes
            [
                'name' => 'L-V Extra 5:00 PM - 7:00 PM (+25%)',
                'day_type' => 'weekday',
                'start_time' => '17:00:00',
                'end_time' => '19:00:00',
                'surcharge_percentage' => 25.00,
                'multiplier' => 1.25,
                'priority' => 1,
                'active' => true,
            ],
            [
                'name' => 'L-V Extra 7:00 PM - 9:00 PM (+50%)',
                'day_type' => 'weekday',
                'start_time' => '19:00:00',
                'end_time' => '21:00:00',
                'surcharge_percentage' => 50.00,
                'multiplier' => 1.50,
                'priority' => 2,
                'active' => true,
            ],
            [
                'name' => 'L-V Extra 9:00 PM - 12:00 AM (+75%)',
                'day_type' => 'weekday',
                'start_time' => '21:00:00',
                'end_time' => '23:59:59',
                'surcharge_percentage' => 75.00,
                'multiplier' => 1.75,
                'priority' => 3,
                'active' => true,
            ],
            [
                'name' => 'L-V Extra 12:00 AM - 8:00 AM (+100%)',
                'day_type' => 'weekday',
                'start_time' => '00:00:00',
                'end_time' => '08:00:00',
                'surcharge_percentage' => 100.00,
                'multiplier' => 2.00,
                'priority' => 4,
                'active' => true,
            ],
            // Sábados
            [
                'name' => 'Sábado Extra 12:00 PM - 7:00 PM (+25%)',
                'day_type' => 'saturday',
                'start_time' => '12:00:00',
                'end_time' => '19:00:00',
                'surcharge_percentage' => 25.00,
                'multiplier' => 1.25,
                'priority' => 1,
                'active' => true,
            ],
            [
                'name' => 'Sábado Extra 7:00 PM - 9:00 PM (+50%)',
                'day_type' => 'saturday',
                'start_time' => '19:00:00',
                'end_time' => '21:00:00',
                'surcharge_percentage' => 50.00,
                'multiplier' => 1.50,
                'priority' => 2,
                'active' => true,
            ],
            [
                'name' => 'Sábado Extra 9:00 PM - 12:00 AM (+75%)',
                'day_type' => 'saturday',
                'start_time' => '21:00:00',
                'end_time' => '23:59:59',
                'surcharge_percentage' => 75.00,
                'multiplier' => 1.75,
                'priority' => 3,
                'active' => true,
            ],
            [
                'name' => 'Sábado Extra 12:00 AM - 8:00 AM (+100%)',
                'day_type' => 'saturday',
                'start_time' => '00:00:00',
                'end_time' => '08:00:00',
                'surcharge_percentage' => 100.00,
                'multiplier' => 2.00,
                'priority' => 4,
                'active' => true,
            ],
            // Domingos
            [
                'name' => 'Domingo Doble (+100%)',
                'day_type' => 'sunday',
                'start_time' => '00:00:00',
                'end_time' => '23:59:59',
                'surcharge_percentage' => 100.00,
                'multiplier' => 2.00,
                'priority' => 1,
                'active' => true,
            ],
            // Feriados Nacionales
            [
                'name' => 'Feriado Nacional Doble (+100%)',
                'day_type' => 'holiday',
                'start_time' => '00:00:00',
                'end_time' => '23:59:59',
                'surcharge_percentage' => 100.00,
                'multiplier' => 2.00,
                'priority' => 1,
                'active' => true,
            ],
        ];

        foreach ($overtimeRules as $rule) {
            OvertimeRule::updateOrCreate(
                [
                    'day_type' => $rule['day_type'],
                    'start_time' => $rule['start_time'],
                    'end_time' => $rule['end_time'],
                ],
                $rule
            );
        }

        $holidays = [
            ['name' => 'Año Nuevo', 'date' => '2026-01-01', 'is_recurring' => true, 'multiplier' => 2.00],
            ['name' => 'Jueves Santo', 'date' => '2026-04-02', 'is_recurring' => false, 'multiplier' => 2.00],
            ['name' => 'Viernes Santo', 'date' => '2026-04-03', 'is_recurring' => false, 'multiplier' => 2.00],
            ['name' => 'Sábado de Gloria', 'date' => '2026-04-04', 'is_recurring' => false, 'multiplier' => 2.00],
            ['name' => 'Día de las Américas', 'date' => '2026-04-14', 'is_recurring' => true, 'multiplier' => 2.00],
            ['name' => 'Día del Trabajador', 'date' => '2026-05-01', 'is_recurring' => true, 'multiplier' => 2.00],
            ['name' => 'Día de la Independencia', 'date' => '2026-09-15', 'is_recurring' => true, 'multiplier' => 2.00],
            ['name' => 'Feriado Morazánico (Miércoles)', 'date' => '2026-10-07', 'is_recurring' => false, 'multiplier' => 2.00],
            ['name' => 'Feriado Morazánico (Jueves)', 'date' => '2026-10-08', 'is_recurring' => false, 'multiplier' => 2.00],
            ['name' => 'Feriado Morazánico (Viernes)', 'date' => '2026-10-09', 'is_recurring' => false, 'multiplier' => 2.00],
            ['name' => 'Navidad', 'date' => '2026-12-25', 'is_recurring' => true, 'multiplier' => 2.00],
        ];

        foreach ($holidays as $holiday) {
            PayrollHoliday::updateOrCreate(
                ['name' => $holiday['name'], 'date' => $holiday['date']],
                array_merge($holiday, ['active' => true])
            );
        }

        $presets = [
            [
                'type' => 'ihss',
                'name' => 'IHSS Cuota Quincenal Estándar',
                'calculation_type' => 'fixed',
                'min_salary' => 11903.34,
                'max_salary' => null,
                'default_amount' => 595.16,
                'percentage' => null,
                'notes' => 'Referencia quincenal estándar de IHSS editable por el administrador.',
                'active' => true,
            ],
            [
                'type' => 'rap',
                'name' => 'RAP Base (Sobre Excedente IHSS)',
                'calculation_type' => 'percentage',
                'min_salary' => 11903.34,
                'max_salary' => null,
                'default_amount' => 0.00,
                'percentage' => 3.0000,
                'notes' => 'Referencia porcentual de RAP editable por el administrador.',
                'active' => true,
            ],
            [
                'type' => 'isr',
                'name' => 'I.S.R. (SAR) Retención en la Fuente',
                'calculation_type' => 'fixed',
                'min_salary' => 22000.00,
                'max_salary' => null,
                'default_amount' => 0.00,
                'percentage' => null,
                'notes' => 'Referencia editable gestionada manualmente por el administrador.',
                'active' => true,
            ],
            [
                'type' => 'other',
                'name' => 'Deducción Personalizada',
                'calculation_type' => 'fixed',
                'min_salary' => 0.00,
                'max_salary' => null,
                'default_amount' => 0.00,
                'percentage' => null,
                'notes' => 'Tipo base para deducciones personalizadas (seguros, cooperativas, etc.).',
                'active' => true,
            ],
        ];

        foreach ($presets as $preset) {
            PayrollDeductionPreset::updateOrCreate(
                ['type' => $preset['type'], 'name' => $preset['name']],
                $preset
            );
        }
    }
}
