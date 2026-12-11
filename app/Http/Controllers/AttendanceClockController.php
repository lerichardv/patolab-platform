<?php

namespace App\Http\Controllers;

use App\Models\AttendanceRecord;
use App\Models\PayrollHoliday;
use App\Services\AttendanceCalculatorService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

class AttendanceClockController extends Controller
{
    public function __construct(
        protected AttendanceCalculatorService $calculator
    ) {}

    /**
     * Registra la entrada del usuario autenticado desde el control de la barra superior.
     */
    public function clockIn(Request $request)
    {
        Gate::authorize('attendance.clock');

        $user = $request->user();
        $validated = $request->validate([
            'late_reason' => 'nullable|string|max:1000',
            'notes' => 'nullable|string|max:1000',
        ]);

        $hasOpenRecord = AttendanceRecord::query()
            ->where('user_id', $user->id)
            ->where('entry_type', 'work')
            ->whereNotNull('clock_in_at')
            ->whereNull('clock_out_at')
            ->exists();

        if ($hasOpenRecord) {
            return redirect()->back()->withErrors([
                'attendance' => 'Ya tienes una entrada activa sin marcar salida.',
            ]);
        }

        $now = now()->seconds(0);
        $late = $this->calculator->evaluateLateArrival($now, $user->id);

        AttendanceRecord::create([
            'user_id' => $user->id,
            'work_date' => $now->toDateString(),
            'entry_type' => 'work',
            'clock_in_at' => $now,
            'clock_in_method' => 'self_topbar',
            'is_holiday' => PayrollHoliday::isHolidayDate($now),
            'is_sunday' => $now->dayOfWeek === Carbon::SUNDAY,
            'is_late' => $late['is_late'],
            'late_minutes' => $late['late_minutes'],
            'late_status' => $late['is_late'] ? 'pending' : null,
            'late_reason' => $validated['late_reason'] ?? null,
            'notes' => $validated['notes'] ?? null,
            'created_by' => $user->id,
            'updated_by' => $user->id,
        ]);

        return redirect()->back()->with('success', 'Entrada registrada correctamente a las '.$now->format('h:i A').'.');
    }

    /**
     * Registra la salida del usuario autenticado y calcula sus horas normales y extras.
     */
    public function clockOut(Request $request)
    {
        Gate::authorize('attendance.clock');

        $user = $request->user();
        $validated = $request->validate([
            'notes' => 'nullable|string|max:1000',
        ]);

        $openRecord = AttendanceRecord::query()
            ->where('user_id', $user->id)
            ->where('entry_type', 'work')
            ->whereNotNull('clock_in_at')
            ->whereNull('clock_out_at')
            ->latest('clock_in_at')
            ->first();

        if (! $openRecord) {
            return redirect()->back()->withErrors([
                'attendance' => 'No tienes una entrada activa para marcar salida.',
            ]);
        }

        $now = now()->seconds(0);
        if ($now->lt($openRecord->clock_in_at)) {
            $now = $openRecord->clock_in_at->copy();
        }

        $breakdown = $this->calculator->calculateHours($openRecord->clock_in_at, $now);

        $openRecord->update([
            'clock_out_at' => $now,
            'regular_hours' => $breakdown['regular_hours'],
            'overtime_25_hours' => $breakdown['overtime_25_hours'],
            'overtime_50_hours' => $breakdown['overtime_50_hours'],
            'overtime_75_hours' => $breakdown['overtime_75_hours'],
            'overtime_100_hours' => $breakdown['overtime_100_hours'],
            'is_holiday' => $breakdown['is_holiday'],
            'is_sunday' => $breakdown['is_sunday'],
            'notes' => $validated['notes'] ?? $openRecord->notes,
            'updated_by' => $user->id,
        ]);

        return redirect()->back()->with('success', 'Salida registrada correctamente a las '.$now->format('h:i A').'.');
    }
}
