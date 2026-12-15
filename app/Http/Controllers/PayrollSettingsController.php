<?php

namespace App\Http\Controllers;

use App\Models\OvertimeRule;
use App\Models\PayrollDeductionPreset;
use App\Models\PayrollHoliday;
use App\Models\Setting;
use App\Models\WorkSchedule;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;

class PayrollSettingsController extends Controller
{
    public function index()
    {
        Gate::authorize('payroll.settings');

        return Inertia::render('payroll/settings/index', [
            'schedules' => WorkSchedule::orderBy('day_of_week')->get(),
            'overtimeRules' => OvertimeRule::orderBy('day_type')->orderBy('priority')->get(),
            'holidays' => PayrollHoliday::orderBy('date')->get(),
            'deductionPresets' => PayrollDeductionPreset::orderBy('type')->orderBy('min_salary')->get(),
            'generalSettings' => [
                'payroll_monthly_hours_divisor' => (string) (Setting::where('setting_key', 'payroll_monthly_hours_divisor')->value('setting_value') ?? '240'),
                'payroll_default_lunch_minutes' => (string) (Setting::where('setting_key', 'payroll_default_lunch_minutes')->value('setting_value') ?? '60'),
                'payroll_min_hours_for_overtime' => (string) (Setting::where('setting_key', 'payroll_min_hours_for_overtime')->value('setting_value') ?? '88'),
            ],
        ]);
    }

    public function updateGeneral(Request $request)
    {
        Gate::authorize('payroll.settings');

        $validated = $request->validate([
            'payroll_monthly_hours_divisor' => 'required|numeric|min:1|max:744',
            'payroll_default_lunch_minutes' => 'required|integer|min:0|max:240',
            'payroll_min_hours_for_overtime' => 'required|numeric|min:0|max:744',
        ]);

        $descriptions = [
            'payroll_monthly_hours_divisor' => 'Cantidad de horas mensuales entre las que se divide el salario mensual para calcular el valor hora',
            'payroll_default_lunch_minutes' => 'Minutos de almuerzo por defecto para la jornada laboral normal',
            'payroll_min_hours_for_overtime' => 'Horas mínimas trabajadas en la quincena para comenzar a contar horas extras',
        ];

        foreach ($validated as $key => $value) {
            $setting = Setting::where('setting_key', $key)->first();
            if ($setting) {
                $setting->update(['setting_value' => (string) $value]);
            } else {
                Setting::create([
                    'setting_key' => $key,
                    'setting_value' => (string) $value,
                    'description' => $descriptions[$key] ?? 'Ajuste de planilla '.$key,
                ]);
            }
        }

        return redirect()->back()->with('success', 'Parámetros generales de planilla actualizados.');
    }

    public function updateSchedules(Request $request)
    {
        Gate::authorize('payroll.settings');

        $validated = $request->validate([
            'schedules' => 'required|array|min:1',
            'schedules.*.id' => 'required|exists:work_schedules,id',
            'schedules.*.is_working_day' => 'required|boolean',
            'schedules.*.start_time' => 'nullable|string',
            'schedules.*.end_time' => 'nullable|string',
            'schedules.*.break_minutes' => 'required|integer|min:0|max:240',
            'schedules.*.break_start_time' => 'nullable|string',
            'schedules.*.break_end_time' => 'nullable|string',
            'schedules.*.expected_hours' => 'required|numeric|min:0|max:24',
            'schedules.*.late_grace_minutes' => 'required|integer|min:0|max:120',
            'schedules.*.active' => 'required|boolean',
        ]);

        foreach ($validated['schedules'] as $item) {
            $schedule = WorkSchedule::findOrFail($item['id']);
            $schedule->update([
                'is_working_day' => $item['is_working_day'],
                'start_time' => $item['is_working_day'] ? ($item['start_time'] ?: null) : null,
                'end_time' => $item['is_working_day'] ? ($item['end_time'] ?: null) : null,
                'break_minutes' => $item['break_minutes'],
                'break_start_time' => $item['break_start_time'] ?: null,
                'break_end_time' => $item['break_end_time'] ?: null,
                'expected_hours' => $item['expected_hours'],
                'late_grace_minutes' => $item['late_grace_minutes'],
                'active' => $item['active'],
            ]);
        }

        return redirect()->back()->with('success', 'Horarios laborales actualizados correctamente.');
    }

    public function storeOvertimeRule(Request $request)
    {
        Gate::authorize('payroll.settings');

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'day_type' => 'required|in:weekday,saturday,sunday,holiday',
            'start_time' => 'required|string',
            'end_time' => 'required|string',
            'surcharge_percentage' => 'required|numeric|min:0|max:500',
            'multiplier' => 'required|numeric|min:1|max:10',
            'priority' => 'required|integer|min:1|max:100',
            'active' => 'boolean',
        ]);

        OvertimeRule::create([
            ...$validated,
            'active' => (bool) ($validated['active'] ?? true),
        ]);

        return redirect()->back()->with('success', 'Regla de hora extra creada correctamente.');
    }

    public function updateOvertimeRule(Request $request, OvertimeRule $overtimeRule)
    {
        Gate::authorize('payroll.settings');

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'day_type' => 'required|in:weekday,saturday,sunday,holiday',
            'start_time' => 'required|string',
            'end_time' => 'required|string',
            'surcharge_percentage' => 'required|numeric|min:0|max:500',
            'multiplier' => 'required|numeric|min:1|max:10',
            'priority' => 'required|integer|min:1|max:100',
            'active' => 'boolean',
        ]);

        $overtimeRule->update($validated);

        return redirect()->back()->with('success', 'Regla de hora extra actualizada.');
    }

    public function destroyOvertimeRule(OvertimeRule $overtimeRule)
    {
        Gate::authorize('payroll.settings');
        $overtimeRule->delete();

        return redirect()->back()->with('success', 'Regla eliminada.');
    }

    public function storeHoliday(Request $request)
    {
        Gate::authorize('payroll.settings');

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'date' => 'required|date',
            'is_recurring' => 'boolean',
            'multiplier' => 'required|numeric|min:1|max:5',
            'active' => 'boolean',
        ]);

        PayrollHoliday::create([
            ...$validated,
            'is_recurring' => (bool) ($validated['is_recurring'] ?? false),
            'active' => (bool) ($validated['active'] ?? true),
        ]);

        return redirect()->back()->with('success', 'Feriado nacional registrado.');
    }

    public function updateHoliday(Request $request, PayrollHoliday $payrollHoliday)
    {
        Gate::authorize('payroll.settings');

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'date' => 'required|date',
            'is_recurring' => 'boolean',
            'multiplier' => 'required|numeric|min:1|max:5',
            'active' => 'boolean',
        ]);

        $payrollHoliday->update($validated);

        return redirect()->back()->with('success', 'Feriado actualizado.');
    }

    public function destroyHoliday(PayrollHoliday $payrollHoliday)
    {
        Gate::authorize('payroll.settings');
        $payrollHoliday->delete();

        return redirect()->back()->with('success', 'Feriado eliminado.');
    }

    public function storePreset(Request $request)
    {
        Gate::authorize('payroll.settings');

        $validated = $request->validate([
            'type' => 'required|in:ihss,isr,rap,other',
            'name' => 'required|string|max:255',
            'calculation_type' => 'required|in:fixed,percentage',
            'min_salary' => 'nullable|numeric|min:0',
            'max_salary' => 'nullable|numeric|min:0',
            'default_amount' => 'required_if:calculation_type,fixed|nullable|numeric|min:0',
            'percentage' => 'required_if:calculation_type,percentage|nullable|numeric|min:0.01|max:100',
            'notes' => 'nullable|string|max:1000',
            'active' => 'boolean',
        ], [
            'name.required' => 'El nombre del tipo de deducción es obligatorio.',
            'default_amount.required_if' => 'El monto quincenal sugerido es obligatorio.',
            'percentage.required_if' => 'El porcentaje sugerido es obligatorio.',
            'percentage.min' => 'El porcentaje debe ser mayor a 0.',
            'percentage.max' => 'El porcentaje no puede superar el 100%.',
        ]);

        PayrollDeductionPreset::create([
            'type' => $validated['type'],
            'name' => $validated['name'],
            'calculation_type' => $validated['calculation_type'],
            'min_salary' => $validated['min_salary'] ?? 0,
            'max_salary' => $validated['max_salary'] ?? null,
            'default_amount' => $validated['calculation_type'] === 'fixed' ? (float) ($validated['default_amount'] ?? 0) : 0,
            'percentage' => $validated['calculation_type'] === 'percentage' ? (float) $validated['percentage'] : null,
            'notes' => $validated['notes'] ?? null,
            'active' => (bool) ($validated['active'] ?? true),
        ]);

        return redirect()->back()->with('success', 'Tipo de deducción creado.');
    }

    public function updatePreset(Request $request, PayrollDeductionPreset $payrollDeductionPreset)
    {
        Gate::authorize('payroll.settings');

        $validated = $request->validate([
            'type' => 'required|in:ihss,isr,rap,other',
            'name' => 'required|string|max:255',
            'calculation_type' => 'required|in:fixed,percentage',
            'min_salary' => 'nullable|numeric|min:0',
            'max_salary' => 'nullable|numeric|min:0',
            'default_amount' => 'required_if:calculation_type,fixed|nullable|numeric|min:0',
            'percentage' => 'required_if:calculation_type,percentage|nullable|numeric|min:0.01|max:100',
            'notes' => 'nullable|string|max:1000',
            'active' => 'boolean',
        ], [
            'name.required' => 'El nombre del tipo de deducción es obligatorio.',
            'default_amount.required_if' => 'El monto quincenal sugerido es obligatorio.',
            'percentage.required_if' => 'El porcentaje sugerido es obligatorio.',
            'percentage.min' => 'El porcentaje debe ser mayor a 0.',
            'percentage.max' => 'El porcentaje no puede superar el 100%.',
        ]);

        $payrollDeductionPreset->update([
            'type' => $validated['type'],
            'name' => $validated['name'],
            'calculation_type' => $validated['calculation_type'],
            'min_salary' => $validated['min_salary'] ?? 0,
            'max_salary' => $validated['max_salary'] ?? null,
            'default_amount' => $validated['calculation_type'] === 'fixed' ? (float) ($validated['default_amount'] ?? 0) : 0,
            'percentage' => $validated['calculation_type'] === 'percentage' ? (float) $validated['percentage'] : null,
            'notes' => $validated['notes'] ?? null,
            'active' => (bool) ($validated['active'] ?? $payrollDeductionPreset->active),
        ]);

        return redirect()->back()->with('success', 'Tipo de deducción actualizado.');
    }

    public function destroyPreset(PayrollDeductionPreset $payrollDeductionPreset)
    {
        Gate::authorize('payroll.settings');
        $payrollDeductionPreset->delete();

        return redirect()->back()->with('success', 'Tipo de deducción eliminado.');
    }
}
