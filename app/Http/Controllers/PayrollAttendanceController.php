<?php

namespace App\Http\Controllers;

use App\Models\AttendanceRecord;
use App\Models\PayrollHoliday;
use App\Models\User;
use App\Services\AttendanceCalculatorService;
use App\Services\DateFilterService;
use Carbon\Carbon;
use Carbon\CarbonPeriod;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;

class PayrollAttendanceController extends Controller
{
    public function __construct(
        protected AttendanceCalculatorService $calculator
    ) {}

    public function index(Request $request)
    {
        Gate::authorize('attendance.view');

        $userId = auth()->id();
        $resolvedDates = DateFilterService::resolveFilter(
            $request->cookie("date_filter_attendance_user_{$userId}"),
            $request->get('date_from'),
            $request->get('date_to')
        );
        $dateFrom = $resolvedDates['from'];
        $dateTo = $resolvedDates['to'];

        if ($request->has('date_from') || $request->has('date_to')) {
            cookie()->queue(DateFilterService::getCookieToQueue(
                "date_filter_attendance_user_{$userId}",
                $dateFrom,
                $dateTo,
                $resolvedDates['range']
            ));
        }

        $perPage = $request->integer('per_page', 15);
        if (! in_array($perPage, [10, 15, 25, 50, 100], true)) {
            $perPage = 15;
        }

        $query = AttendanceRecord::query()
            ->with([
                'user:id,name,email,employee_code',
                'lateReviewedBy:id,name',
                'vacationApprovedBy:id,name',
            ])
            ->when($request->filled('search'), function ($q) use ($request) {
                $search = trim((string) $request->get('search'));
                $q->whereHas('user', function ($uq) use ($search) {
                    $uq->where('name', 'like', "%{$search}%")
                        ->orWhere('email', 'like', "%{$search}%")
                        ->orWhere('employee_code', 'like', "%{$search}%");
                });
            })
            ->when($request->filled('user_id') && $request->get('user_id') !== 'all', function ($q) use ($request) {
                $q->where('user_id', (int) $request->get('user_id'));
            })
            ->when($request->filled('entry_type') && $request->get('entry_type') !== 'all', function ($q) use ($request) {
                $q->where('entry_type', $request->get('entry_type'));
            })
            ->when($request->filled('late_status') && $request->get('late_status') !== 'all', function ($q) use ($request) {
                $status = $request->get('late_status');
                if ($status === 'on_time') {
                    $q->where('is_late', false);
                } elseif ($status === 'late_all') {
                    $q->where('is_late', true);
                } else {
                    $q->where('is_late', true)->where('late_status', $status);
                }
            })
            ->when(! empty($dateFrom), fn ($q) => $q->whereDate('work_date', '>=', $dateFrom))
            ->when(! empty($dateTo), fn ($q) => $q->whereDate('work_date', '<=', $dateTo))
            ->orderByDesc('work_date')
            ->orderByDesc('id');

        $records = $query->paginate($perPage)->withQueryString();

        $users = User::query()
            ->where('active', true)
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'employee_code', 'receives_payroll']);

        return Inertia::render('payroll/attendance/index', [
            'records' => $records,
            'users' => $users,
            'filters' => array_merge(
                $request->only(['search', 'user_id', 'entry_type', 'late_status']),
                [
                    'date_from' => $dateFrom,
                    'date_to' => $dateTo,
                    'per_page' => $perPage,
                ]
            ),
        ]);
    }

    /**
     * Marca entrada o salida automática buscando al colaborador por su código de empleado.
     */
    public function clockByCode(Request $request)
    {
        Gate::authorize('attendance.manage');

        $validated = $request->validate([
            'employee_code' => 'required|string|max:32',
            'late_reason' => 'nullable|string|max:1000',
            'notes' => 'nullable|string|max:1000',
        ]);

        $code = trim($validated['employee_code']);
        $user = User::query()
            ->where('active', true)
            ->where('employee_code', $code)
            ->first();

        if (! $user) {
            return redirect()->back()->withErrors([
                'employee_code' => 'No se encontró ningún colaborador activo con ese código de empleado.',
            ]);
        }

        $now = now()->seconds(0);
        $openRecord = AttendanceRecord::query()
            ->where('user_id', $user->id)
            ->where('entry_type', 'work')
            ->whereNotNull('clock_in_at')
            ->whereNull('clock_out_at')
            ->latest('clock_in_at')
            ->first();

        if ($openRecord) {
            $clockOut = $now->lt($openRecord->clock_in_at) ? $openRecord->clock_in_at->copy() : $now;
            $breakdown = $this->calculator->calculateHours($openRecord->clock_in_at, $clockOut);

            $openRecord->update([
                'clock_out_at' => $clockOut,
                'regular_hours' => $breakdown['regular_hours'],
                'overtime_25_hours' => $breakdown['overtime_25_hours'],
                'overtime_50_hours' => $breakdown['overtime_50_hours'],
                'overtime_75_hours' => $breakdown['overtime_75_hours'],
                'overtime_100_hours' => $breakdown['overtime_100_hours'],
                'is_holiday' => $breakdown['is_holiday'],
                'is_sunday' => $breakdown['is_sunday'],
                'notes' => $validated['notes'] ?? $openRecord->notes,
                'updated_by' => auth()->id(),
            ]);

            return redirect()->back()->with('success', "Salida marcada para {$user->name} ({$code}) a las ".$clockOut->format('h:i A').'.');
        }

        $late = $this->calculator->evaluateLateArrival($now, $user->id);

        AttendanceRecord::create([
            'user_id' => $user->id,
            'work_date' => $now->toDateString(),
            'entry_type' => 'work',
            'clock_in_at' => $now,
            'clock_in_method' => 'employee_code',
            'is_holiday' => PayrollHoliday::isHolidayDate($now),
            'is_sunday' => $now->dayOfWeek === Carbon::SUNDAY,
            'is_late' => $late['is_late'],
            'late_minutes' => $late['late_minutes'],
            'late_status' => $late['is_late'] ? 'pending' : null,
            'late_reason' => $validated['late_reason'] ?? null,
            'notes' => $validated['notes'] ?? null,
            'created_by' => auth()->id(),
            'updated_by' => auth()->id(),
        ]);

        return redirect()->back()->with('success', "Entrada marcada para {$user->name} ({$code}) a las ".$now->format('h:i A').'.');
    }

    /**
     * Registra manualmente un turno laboral desde administración.
     */
    public function store(Request $request)
    {
        Gate::authorize('attendance.manage');

        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'work_date' => 'required|date',
            'clock_in_at' => 'required|date',
            'clock_out_at' => 'nullable|date|after_or_equal:clock_in_at',
            'late_status' => 'nullable|in:pending,excused,penalized',
            'late_reason' => 'nullable|string|max:1000',
            'notes' => 'nullable|string|max:1000',
        ]);

        $clockIn = Carbon::parse($validated['clock_in_at'])->seconds(0);
        $clockOut = ! empty($validated['clock_out_at']) ? Carbon::parse($validated['clock_out_at'])->seconds(0) : null;

        $late = $this->calculator->evaluateLateArrival($clockIn, (int) $validated['user_id']);
        if ($late['is_late'] && in_array($validated['late_status'] ?? null, ['excused', 'penalized'], true) && empty(trim((string) ($validated['late_reason'] ?? '')))) {
            return redirect()->back()->withErrors([
                'late_reason' => 'Debe ingresar un motivo para resolver la llegada tarde.',
            ]);
        }

        $breakdown = $clockOut
            ? $this->calculator->calculateHours($clockIn, $clockOut)
            : [
                'regular_hours' => 0,
                'overtime_25_hours' => 0,
                'overtime_50_hours' => 0,
                'overtime_75_hours' => 0,
                'overtime_100_hours' => 0,
                'is_holiday' => PayrollHoliday::isHolidayDate($clockIn),
                'is_sunday' => $clockIn->dayOfWeek === Carbon::SUNDAY,
            ];

        AttendanceRecord::create([
            'user_id' => $validated['user_id'],
            'work_date' => Carbon::parse($validated['work_date'])->toDateString(),
            'entry_type' => 'work',
            'clock_in_at' => $clockIn,
            'clock_out_at' => $clockOut,
            'clock_in_method' => 'admin_manual',
            'regular_hours' => $breakdown['regular_hours'],
            'overtime_25_hours' => $breakdown['overtime_25_hours'],
            'overtime_50_hours' => $breakdown['overtime_50_hours'],
            'overtime_75_hours' => $breakdown['overtime_75_hours'],
            'overtime_100_hours' => $breakdown['overtime_100_hours'],
            'is_holiday' => $breakdown['is_holiday'],
            'is_sunday' => $breakdown['is_sunday'],
            'is_late' => $late['is_late'],
            'late_minutes' => $late['late_minutes'],
            'late_status' => $late['is_late'] ? ($validated['late_status'] ?? 'pending') : null,
            'late_reason' => $validated['late_reason'] ?? null,
            'late_reviewed_by' => ($late['is_late'] && in_array($validated['late_status'] ?? null, ['excused', 'penalized'], true)) ? auth()->id() : null,
            'late_reviewed_at' => ($late['is_late'] && in_array($validated['late_status'] ?? null, ['excused', 'penalized'], true)) ? now() : null,
            'notes' => $validated['notes'] ?? null,
            'created_by' => auth()->id(),
            'updated_by' => auth()->id(),
        ]);

        return redirect()->back()->with('success', 'Registro de asistencia guardado correctamente.');
    }

    /**
     * Actualiza un registro de asistencia o vacaciones.
     */
    public function update(Request $request, AttendanceRecord $attendanceRecord)
    {
        Gate::authorize('attendance.manage');

        if ($attendanceRecord->entry_type === 'vacation') {
            $validated = $request->validate([
                'work_date' => 'required|date',
                'vacation_hours' => 'required|numeric|min:0.5|max:24',
                'vacation_approved' => 'required|boolean',
                'notes' => 'nullable|string|max:1000',
            ]);

            $attendanceRecord->update([
                'work_date' => Carbon::parse($validated['work_date'])->toDateString(),
                'vacation_hours' => $validated['vacation_hours'],
                'vacation_approved' => (bool) $validated['vacation_approved'],
                'vacation_approved_by' => $validated['vacation_approved'] ? auth()->id() : null,
                'notes' => $validated['notes'] ?? null,
                'updated_by' => auth()->id(),
            ]);

            return redirect()->back()->with('success', 'Registro de vacaciones actualizado correctamente.');
        }

        $validated = $request->validate([
            'work_date' => 'required|date',
            'clock_in_at' => 'required|date',
            'clock_out_at' => 'nullable|date|after_or_equal:clock_in_at',
            'notes' => 'nullable|string|max:1000',
        ]);

        $clockIn = Carbon::parse($validated['clock_in_at'])->seconds(0);
        $clockOut = ! empty($validated['clock_out_at']) ? Carbon::parse($validated['clock_out_at'])->seconds(0) : null;

        $late = $this->calculator->evaluateLateArrival($clockIn, $attendanceRecord->user_id, $attendanceRecord->id);
        $breakdown = $clockOut
            ? $this->calculator->calculateHours($clockIn, $clockOut)
            : [
                'regular_hours' => 0,
                'overtime_25_hours' => 0,
                'overtime_50_hours' => 0,
                'overtime_75_hours' => 0,
                'overtime_100_hours' => 0,
                'is_holiday' => PayrollHoliday::isHolidayDate($clockIn),
                'is_sunday' => $clockIn->dayOfWeek === Carbon::SUNDAY,
            ];

        $attendanceRecord->update([
            'work_date' => Carbon::parse($validated['work_date'])->toDateString(),
            'clock_in_at' => $clockIn,
            'clock_out_at' => $clockOut,
            'regular_hours' => $breakdown['regular_hours'],
            'overtime_25_hours' => $breakdown['overtime_25_hours'],
            'overtime_50_hours' => $breakdown['overtime_50_hours'],
            'overtime_75_hours' => $breakdown['overtime_75_hours'],
            'overtime_100_hours' => $breakdown['overtime_100_hours'],
            'is_holiday' => $breakdown['is_holiday'],
            'is_sunday' => $breakdown['is_sunday'],
            'is_late' => $late['is_late'],
            'late_minutes' => $late['late_minutes'],
            'late_status' => $late['is_late'] ? ($attendanceRecord->late_status ?? 'pending') : null,
            'notes' => $validated['notes'] ?? null,
            'updated_by' => auth()->id(),
        ]);

        return redirect()->back()->with('success', 'Registro actualizado correctamente.');
    }

    /**
     * Resuelve una llegada tarde a discreción del administrador (motivo obligatorio).
     */
    public function resolveLate(Request $request, AttendanceRecord $attendanceRecord)
    {
        Gate::authorize('attendance.manage');

        $validated = $request->validate([
            'late_status' => 'required|in:excused,penalized',
            'late_reason' => 'required|string|min:3|max:1000',
        ], [
            'late_reason.required' => 'El mensaje del motivo es obligatorio para resolver una llegada tarde.',
        ]);

        $attendanceRecord->update([
            'is_late' => true,
            'late_status' => $validated['late_status'],
            'late_reason' => trim($validated['late_reason']),
            'late_reviewed_by' => auth()->id(),
            'late_reviewed_at' => now(),
            'updated_by' => auth()->id(),
        ]);

        return redirect()->back()->with('success', 'Llegada tarde resuelta correctamente.');
    }

    /**
     * Registra horas de vacaciones manualmente de forma individual o masiva (bulk).
     */
    public function storeVacations(Request $request)
    {
        Gate::authorize('attendance.manage');

        $validated = $request->validate([
            'user_ids' => 'required|array|min:1',
            'user_ids.*' => 'exists:users,id',
            'start_date' => 'required|date',
            'end_date' => 'required|date|after_or_equal:start_date',
            'vacation_hours' => 'required|numeric|min:0.5|max:24',
            'vacation_approved' => 'required|boolean',
            'notes' => 'nullable|string|max:1000',
        ]);

        $period = CarbonPeriod::create($validated['start_date'], $validated['end_date']);
        $isBulk = count($validated['user_ids']) > 1 || $validated['start_date'] !== $validated['end_date'];
        $created = 0;

        DB::transaction(function () use ($validated, $period, $isBulk, &$created) {
            foreach ($validated['user_ids'] as $targetUserId) {
                foreach ($period as $date) {
                    AttendanceRecord::create([
                        'user_id' => $targetUserId,
                        'work_date' => $date->toDateString(),
                        'entry_type' => 'vacation',
                        'clock_in_method' => $isBulk ? 'bulk_vacation' : 'admin_manual',
                        'vacation_hours' => $validated['vacation_hours'],
                        'vacation_approved' => (bool) $validated['vacation_approved'],
                        'vacation_approved_by' => $validated['vacation_approved'] ? auth()->id() : null,
                        'notes' => $validated['notes'] ?? null,
                        'created_by' => auth()->id(),
                        'updated_by' => auth()->id(),
                    ]);
                    $created++;
                }
            }
        });

        return redirect()->back()->with('success', "Se registraron {$created} entrada(s) de vacaciones correctamente.");
    }

    public function destroy(AttendanceRecord $attendanceRecord)
    {
        Gate::authorize('attendance.manage');

        $attendanceRecord->delete();

        return redirect()->back()->with('success', 'Registro eliminado correctamente.');
    }
}
