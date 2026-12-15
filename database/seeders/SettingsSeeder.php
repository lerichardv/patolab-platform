<?php

namespace Database\Seeders;

use App\Models\Setting;
use Illuminate\Database\Seeder;

class SettingsSeeder extends Seeder
{
    public function run(): void
    {
        Setting::firstOrCreate(
            ['setting_key' => 'third_age_discount'],
            [
                'setting_value' => '30',
                'description' => 'Descuento para la tercera edad (30%)',
            ]
        );

        Setting::firstOrCreate(
            ['setting_key' => 'fourth_age_discount'],
            [
                'setting_value' => '40',
                'description' => 'Descuento para la cuarta edad (40%)',
            ]
        );

        Setting::firstOrCreate(
            ['setting_key' => 'pathologist_role_id'],
            [
                'setting_value' => '2',
                'description' => 'Rol que corresponde al patólogo (para gestión interna)',
            ]
        );

        Setting::firstOrCreate(
            ['setting_key' => 'pathologist_technician_role_id'],
            [
                'has_multiple_values' => '1',
                'setting_value_multiple' => '[1,2,3,4,5,6,7,8,9,10]',
                'description' => 'Rol que corresponde al técnico de patología (para gestión interna)',
            ]
        );

        Setting::firstOrCreate(
            ['setting_key' => 'default_location_id'],
            [
                'setting_value' => '1',
                'description' => 'Ubicación o sucursal por defecto en la que opera la plataforma',
            ]
        );

        Setting::firstOrCreate(
            ['setting_key' => 'payroll_monthly_hours_divisor'],
            [
                'setting_value' => '240',
                'description' => 'Cantidad de horas mensuales entre las que se divide el salario mensual para calcular el valor hora',
            ]
        );

        Setting::firstOrCreate(
            ['setting_key' => 'payroll_default_lunch_minutes'],
            [
                'setting_value' => '60',
                'description' => 'Minutos de almuerzo por defecto para la jornada laboral normal',
            ]
        );

        Setting::firstOrCreate(
            ['setting_key' => 'payroll_min_hours_for_overtime'],
            [
                'setting_value' => '88',
                'description' => 'Horas mínimas trabajadas en la quincena para comenzar a contar horas extras',
            ]
        );
    }
}
