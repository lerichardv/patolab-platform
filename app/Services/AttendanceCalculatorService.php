<?php

namespace App\Services;

use App\Models\AttendanceRecord;
use App\Models\OvertimeRule;
use App\Models\PayrollHoliday;
use App\Models\Setting;
use App\Models\WorkSchedule;
use Carbon\Carbon;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;

/**
 * Calcula las horas normales, horas extras por tramo, feriados, domingos y llegadas tarde
 * a partir de las marcas de entrada/salida y la configuración de horarios.
 */
class AttendanceCalculatorService
{
    /**
     * Calcula el desglose de horas trabajadas entre dos marcas de tiempo.
     *
     * @return array{
     *     regular_hours: float,
     *     overtime_25_hours: float,
     *     overtime_50_hours: float,
     *     overtime_75_hours: float,
     *     overtime_100_hours: float,
     *     is_holiday: bool,
     *     is_sunday: bool
     * }
     */
    public function calculateHours(CarbonInterface $clockIn, CarbonInterface $clockOut): array
    {
        $start = Carbon::instance($clockIn)->seconds(0);
        $end = Carbon::instance($clockOut)->seconds(0);

        if ($end->lessThanOrEqualTo($start)) {
            return [
                'regular_hours' => 0.0,
                'overtime_25_hours' => 0.0,
                'overtime_50_hours' => 0.0,
                'overtime_75_hours' => 0.0,
                'overtime_100_hours' => 0.0,
                'is_holiday' => PayrollHoliday::isHolidayDate($start),
                'is_sunday' => $start->dayOfWeek === Carbon::SUNDAY,
            ];
        }

        $schedules = WorkSchedule::query()->get()->keyBy('day_of_week');
        $rulesByType = OvertimeRule::query()
            ->where('active', true)
            ->orderBy('priority')
            ->get()
            ->groupBy('day_type');

        $regularMinutes = 0;
        $ot25Minutes = 0;
        $ot50Minutes = 0;
        $ot75Minutes = 0;
        $ot100Minutes = 0;
        $hasHoliday = false;
        $hasSunday = false;

        $cursor = $start->copy();

        while ($cursor->lt($end)) {
            $dayStart = $cursor->copy()->startOfDay();
            $nextDayStart = $dayStart->copy()->addDay();
            $segEnd = $end->lt($nextDayStart) ? $end->copy() : $nextDayStart;

            $segStartMin = $this->minutesFromMidnight($cursor, $dayStart);
            $segEndMin = $this->minutesFromMidnight($segEnd, $dayStart);

            $isHoliday = PayrollHoliday::isHolidayDate($dayStart);
            $isSunday = $dayStart->dayOfWeek === Carbon::SUNDAY;

            if ($isHoliday) {
                $hasHoliday = true;
                $this->accumulateHolidayOrSunday(
                    $segStartMin,
                    $segEndMin,
                    $rulesByType->get('holiday', collect()),
                    $ot25Minutes,
                    $ot50Minutes,
                    $ot75Minutes,
                    $ot100Minutes,
                    100.0
                );
            } elseif ($isSunday) {
                $hasSunday = true;
                $this->accumulateHolidayOrSunday(
                    $segStartMin,
                    $segEndMin,
                    $rulesByType->get('sunday', collect()),
                    $ot25Minutes,
                    $ot50Minutes,
                    $ot75Minutes,
                    $ot100Minutes,
                    100.0
                );
            } else {
                $dayType = $dayStart->dayOfWeek === Carbon::SATURDAY ? 'saturday' : 'weekday';
                /** @var WorkSchedule|null $schedule */
                $schedule = $schedules->get($dayStart->dayOfWeek);
                $dayRules = $rulesByType->get($dayType, collect());

                $schedStartMin = null;
                $schedEndMin = null;
                $workedRegularInDay = 0;

                if ($schedule && $schedule->is_working_day && $schedule->active && $schedule->start_time && $schedule->end_time) {
                    $schedStartMin = $this->timeStringToMinutes($schedule->start_time);
                    $schedEndMin = $this->timeStringToMinutes($schedule->end_time);

                    $overlapStart = max($segStartMin, $schedStartMin);
                    $overlapEnd = min($segEndMin, $schedEndMin);

                    if ($overlapEnd > $overlapStart) {
                        $rawRegular = $overlapEnd - $overlapStart;
                        $breakDeduction = $this->calculateBreakDeduction($schedule, $overlapStart, $overlapEnd, $rawRegular);
                        $workedRegularInDay = max(0, $rawRegular - $breakDeduction);
                        $regularMinutes += $workedRegularInDay;
                    }
                }

                // Overtime intervals outside normal schedule on this day
                $overtimeSlices = $this->subtractInterval($segStartMin, $segEndMin, $schedStartMin, $schedEndMin);

                foreach ($overtimeSlices as [$sliceStart, $sliceEnd]) {
                    $this->accumulateOvertimeSlice(
                        $sliceStart,
                        $sliceEnd,
                        $dayRules,
                        $ot25Minutes,
                        $ot50Minutes,
                        $ot75Minutes,
                        $ot100Minutes
                    );
                }
            }

            $cursor = $segEnd;
        }

        return [
            'regular_hours' => round($regularMinutes / 60, 2),
            'overtime_25_hours' => round($ot25Minutes / 60, 2),
            'overtime_50_hours' => round($ot50Minutes / 60, 2),
            'overtime_75_hours' => round($ot75Minutes / 60, 2),
            'overtime_100_hours' => round($ot100Minutes / 60, 2),
            'is_holiday' => $hasHoliday,
            'is_sunday' => $hasSunday,
        ];
    }

    /**
     * Evalúa si una entrada constituye una llegada tarde respecto al horario laboral del día.
     *
     * @return array{is_late: bool, late_minutes: int}
     */
    public function evaluateLateArrival(CarbonInterface $clockIn, int $userId, ?int $excludeRecordId = null): array
    {
        $clockInCarbon = Carbon::instance($clockIn)->seconds(0);
        $workDate = $clockInCarbon->toDateString();

        if ($clockInCarbon->dayOfWeek === Carbon::SUNDAY || PayrollHoliday::isHolidayDate($clockInCarbon)) {
            return ['is_late' => false, 'late_minutes' => 0];
        }

        $schedule = WorkSchedule::query()
            ->where('day_of_week', $clockInCarbon->dayOfWeek)
            ->first();

        if (! $schedule || ! $schedule->is_working_day || ! $schedule->active || ! $schedule->start_time) {
            return ['is_late' => false, 'late_minutes' => 0];
        }

        // Solo se evalúa tardanza en la primera marca laboral del día
        $earlierExists = AttendanceRecord::query()
            ->where('user_id', $userId)
            ->whereDate('work_date', $workDate)
            ->where('entry_type', 'work')
            ->when($excludeRecordId, fn ($q) => $q->where('id', '!=', $excludeRecordId))
            ->whereNotNull('clock_in_at')
            ->where('clock_in_at', '<', $clockInCarbon)
            ->exists();

        if ($earlierExists) {
            return ['is_late' => false, 'late_minutes' => 0];
        }

        $shiftStart = Carbon::parse($workDate.' '.$schedule->start_time, $clockInCarbon->getTimezone());
        $graceDeadline = $shiftStart->copy()->addMinutes((int) $schedule->late_grace_minutes);

        if ($clockInCarbon->gt($graceDeadline)) {
            return [
                'is_late' => true,
                'late_minutes' => (int) $shiftStart->diffInMinutes($clockInCarbon),
            ];
        }

        return ['is_late' => false, 'late_minutes' => 0];
    }

    /**
     * Obtiene el resumen de asistencia de hoy para la barra superior derecha del usuario autenticado.
     *
     * @return array<string, mixed>
     */
    public function getTodaySummaryForUser(int $userId, ?string $employeeCode = null): array
    {
        $now = now();
        $today = $now->toDateString();

        $todayRecords = AttendanceRecord::query()
            ->where('user_id', $userId)
            ->whereDate('work_date', $today)
            ->orderBy('clock_in_at')
            ->orderBy('id')
            ->get();

        $openRecord = AttendanceRecord::query()
            ->where('user_id', $userId)
            ->where('entry_type', 'work')
            ->whereNotNull('clock_in_at')
            ->whereNull('clock_out_at')
            ->latest('clock_in_at')
            ->first();

        $workRecords = $todayRecords->where('entry_type', 'work');
        $firstClockIn = $workRecords->whereNotNull('clock_in_at')->first()?->clock_in_at;
        $lastClockOut = $workRecords->whereNotNull('clock_out_at')->last()?->clock_out_at;

        $totalMinutesToday = 0;
        foreach ($workRecords as $record) {
            if ($record->clock_in_at) {
                $end = $record->clock_out_at ?? $now;
                $totalMinutesToday += max(0, (int) $record->clock_in_at->diffInMinutes($end));
            }
        }

        $schedule = WorkSchedule::query()->where('day_of_week', $now->dayOfWeek)->first();
        $isHoliday = PayrollHoliday::isHolidayDate($now);
        $lateEvaluation = $this->evaluateLateArrival($now, $userId);

        $status = 'not_started';
        if ($openRecord) {
            $status = 'clocked_in';
        } elseif ($workRecords->isNotEmpty()) {
            $status = 'clocked_out';
        } elseif ($todayRecords->where('entry_type', 'vacation')->isNotEmpty()) {
            $status = 'vacation';
        }

        return [
            'status' => $status,
            'employee_code' => $employeeCode,
            'today_date' => $today,
            'active_record' => $openRecord ? [
                'id' => $openRecord->id,
                'work_date' => $openRecord->work_date?->toDateString(),
                'clock_in_at' => $openRecord->clock_in_at?->toIso8601String(),
                'clock_in_formatted' => $openRecord->clock_in_at?->format('h:i A'),
                'is_late' => (bool) $openRecord->is_late,
                'late_minutes' => (int) $openRecord->late_minutes,
                'late_reason' => $openRecord->late_reason,
            ] : null,
            'first_clock_in_formatted' => $firstClockIn?->format('h:i A'),
            'last_clock_out_formatted' => $lastClockOut?->format('h:i A'),
            'total_minutes_today' => $totalMinutesToday,
            'is_holiday_today' => $isHoliday,
            'will_be_late_now' => ! $openRecord && $lateEvaluation['is_late'],
            'late_minutes_now' => ! $openRecord ? $lateEvaluation['late_minutes'] : 0,
            'schedule_today' => $schedule ? [
                'day_name' => $schedule->day_name,
                'is_working_day' => (bool) $schedule->is_working_day,
                'start_time' => $schedule->start_time ? substr($schedule->start_time, 0, 5) : null,
                'end_time' => $schedule->end_time ? substr($schedule->end_time, 0, 5) : null,
                'break_minutes' => (int) $schedule->break_minutes,
            ] : null,
            'today_records' => $todayRecords->map(fn (AttendanceRecord $rec) => [
                'id' => $rec->id,
                'entry_type' => $rec->entry_type,
                'clock_in_formatted' => $rec->clock_in_at?->format('h:i A'),
                'clock_out_formatted' => $rec->clock_out_at?->format('h:i A'),
                'regular_hours' => (float) $rec->regular_hours,
                'overtime_hours' => round(
                    (float) $rec->overtime_25_hours +
                    (float) $rec->overtime_50_hours +
                    (float) $rec->overtime_75_hours +
                    (float) $rec->overtime_100_hours,
                    2
                ),
                'vacation_hours' => (float) $rec->vacation_hours,
                'is_late' => (bool) $rec->is_late,
                'late_minutes' => (int) $rec->late_minutes,
                'late_status' => $rec->late_status,
                'late_reason' => $rec->late_reason,
            ])->values()->all(),
        ];
    }

    /**
     * @param  Collection<int, OvertimeRule>  $rules
     */
    protected function accumulateHolidayOrSunday(
        int $segStartMin,
        int $segEndMin,
        Collection $rules,
        int &$ot25,
        int &$ot50,
        int &$ot75,
        int &$ot100,
        float $defaultPercentage
    ): void {
        if ($rules->isEmpty()) {
            $this->addMinutesToBucket($segEndMin - $segStartMin, $defaultPercentage, $ot25, $ot50, $ot75, $ot100);

            return;
        }

        $this->accumulateOvertimeSlice($segStartMin, $segEndMin, $rules, $ot25, $ot50, $ot75, $ot100, $defaultPercentage);
    }

    /**
     * @param  Collection<int, OvertimeRule>  $rules
     */
    protected function accumulateOvertimeSlice(
        int $sliceStart,
        int $sliceEnd,
        Collection $rules,
        int &$ot25,
        int &$ot50,
        int &$ot75,
        int &$ot100,
        ?float $fallbackPercentage = null
    ): void {
        if ($sliceEnd <= $sliceStart) {
            return;
        }

        $matchedMinutes = 0;

        foreach ($rules as $rule) {
            $ruleStart = $this->timeStringToMinutes($rule->start_time);
            $ruleEnd = $this->timeStringToEndMinutes($rule->end_time, $ruleStart);

            $overlapStart = max($sliceStart, $ruleStart);
            $overlapEnd = min($sliceEnd, $ruleEnd);

            if ($overlapEnd > $overlapStart) {
                $mins = $overlapEnd - $overlapStart;
                $matchedMinutes += $mins;
                $this->addMinutesToBucket($mins, (float) $rule->surcharge_percentage, $ot25, $ot50, $ot75, $ot100);
            }
        }

        $totalSlice = $sliceEnd - $sliceStart;
        if ($fallbackPercentage !== null && $matchedMinutes < $totalSlice) {
            $this->addMinutesToBucket($totalSlice - $matchedMinutes, $fallbackPercentage, $ot25, $ot50, $ot75, $ot100);
        }
    }

    protected function addMinutesToBucket(
        int $minutes,
        float $surchargePercentage,
        int &$ot25,
        int &$ot50,
        int &$ot75,
        int &$ot100
    ): void {
        if ($surchargePercentage <= 25.0) {
            $ot25 += $minutes;
        } elseif ($surchargePercentage <= 50.0) {
            $ot50 += $minutes;
        } elseif ($surchargePercentage <= 75.0) {
            $ot75 += $minutes;
        } else {
            $ot100 += $minutes;
        }
    }

    protected function calculateBreakDeduction(WorkSchedule $schedule, int $overlapStart, int $overlapEnd, int $rawRegular): int
    {
        $breakMinutes = (int) $schedule->break_minutes;
        if ($breakMinutes <= 0) {
            return 0;
        }

        if ($schedule->break_start_time) {
            $breakStart = $this->timeStringToMinutes($schedule->break_start_time);
            $breakEnd = $schedule->break_end_time
                ? $this->timeStringToMinutes($schedule->break_end_time)
                : $breakStart + $breakMinutes;

            $breakOverlapStart = max($overlapStart, $breakStart);
            $breakOverlapEnd = min($overlapEnd, $breakEnd);

            return $breakOverlapEnd > $breakOverlapStart
                ? min($breakMinutes, $breakOverlapEnd - $breakOverlapStart)
                : 0;
        }

        $expectedMinutes = (int) round(((float) $schedule->expected_hours) * 60);
        if ($expectedMinutes > 0 && $rawRegular > $expectedMinutes) {
            return min($breakMinutes, $rawRegular - $expectedMinutes);
        }

        return 0;
    }

    /**
     * @return array<int, array{0: int, 1: int}>
     */
    protected function subtractInterval(int $start, int $end, ?int $excludeStart, ?int $excludeEnd): array
    {
        if ($excludeStart === null || $excludeEnd === null || $excludeEnd <= $excludeStart) {
            return [[$start, $end]];
        }

        if ($end <= $excludeStart || $start >= $excludeEnd) {
            return [[$start, $end]];
        }

        $result = [];
        if ($start < $excludeStart) {
            $result[] = [$start, $excludeStart];
        }
        if ($end > $excludeEnd) {
            $result[] = [$excludeEnd, $end];
        }

        return $result;
    }

    protected function minutesFromMidnight(CarbonInterface $dt, CarbonInterface $dayStart): int
    {
        return (int) $dayStart->diffInMinutes($dt);
    }

    protected function timeStringToMinutes(string $time): int
    {
        $parts = explode(':', $time);
        $hours = (int) ($parts[0] ?? 0);
        $minutes = (int) ($parts[1] ?? 0);

        return ($hours * 60) + $minutes;
    }

    protected function timeStringToEndMinutes(string $time, int $ruleStart): int
    {
        $parts = explode(':', $time);
        $hours = (int) ($parts[0] ?? 0);
        $minutes = (int) ($parts[1] ?? 0);
        $seconds = (int) ($parts[2] ?? 0);

        if (($hours === 23 && $minutes === 59 && $seconds >= 59) || $hours >= 24) {
            return 1440;
        }

        $total = ($hours * 60) + $minutes;
        if ($total === 0 && $ruleStart > 0) {
            return 1440;
        }

        return $total;
    }

    /**
     * Devuelve el divisor configurado de horas mensuales para cálculo del valor hora.
     */
    public function getMonthlyHoursDivisor(): float
    {
        $val = Setting::query()->where('setting_key', 'payroll_monthly_hours_divisor')->value('setting_value');
        $parsed = (float) $val;

        return $parsed > 0 ? $parsed : 240.0;
    }
}
