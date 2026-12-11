<?php

use App\Models\AttendanceRecord;
use App\Models\PayrollHoliday;
use App\Models\User;
use App\Models\WorkSchedule;
use App\Services\AttendanceCalculatorService;
use Carbon\Carbon;
use Database\Seeders\PayrollSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->seed(PayrollSeeder::class);
    $this->calculator = app(AttendanceCalculatorService::class);
});

test('calculates normal weekday hours with configurable lunch break', function () {
    // Monday 2026-10-05 08:00 to 17:00 with 60m lunch = 8.00 regular hours
    $result = $this->calculator->calculateHours(
        Carbon::parse('2026-10-05 08:00:00'),
        Carbon::parse('2026-10-05 17:00:00')
    );

    expect($result['regular_hours'])->toBe(8.0)
        ->and($result['overtime_25_hours'])->toBe(0.0)
        ->and($result['overtime_50_hours'])->toBe(0.0)
        ->and($result['overtime_75_hours'])->toBe(0.0)
        ->and($result['overtime_100_hours'])->toBe(0.0);

    // Update Monday lunch break to 30 minutes
    WorkSchedule::where('day_of_week', 1)->update([
        'break_minutes' => 30,
        'break_end_time' => '12:30:00',
        'expected_hours' => 8.5,
    ]);

    $updated = $this->calculator->calculateHours(
        Carbon::parse('2026-10-05 08:00:00'),
        Carbon::parse('2026-10-05 17:00:00')
    );

    expect($updated['regular_hours'])->toBe(8.5);
});

test('calculates weekday overtime tiers across 25, 50, 75, and 100 percent', function () {
    // Monday 2026-10-05 16:00 to Tuesday 2026-10-06 02:00:
    // 16:00-17:00 => 1h regular
    // 17:00-19:00 => 2h @ +25%
    // 19:00-21:00 => 2h @ +50%
    // 21:00-24:00 => 3h @ +75%
    // 00:00-02:00 => 2h @ +100%
    $result = $this->calculator->calculateHours(
        Carbon::parse('2026-10-05 16:00:00'),
        Carbon::parse('2026-10-06 02:00:00')
    );

    expect($result['regular_hours'])->toBe(1.0)
        ->and($result['overtime_25_hours'])->toBe(2.0)
        ->and($result['overtime_50_hours'])->toBe(2.0)
        ->and($result['overtime_75_hours'])->toBe(3.0)
        ->and($result['overtime_100_hours'])->toBe(2.0);
});

test('calculates saturday normal hours and saturday overtime tiers', function () {
    // Saturday 2026-10-03 08:00 to 23:00:
    // 08:00-12:00 => 4h regular
    // 12:00-19:00 => 7h @ +25%
    // 19:00-21:00 => 2h @ +50%
    // 21:00-23:00 => 2h @ +75%
    $result = $this->calculator->calculateHours(
        Carbon::parse('2026-10-03 08:00:00'),
        Carbon::parse('2026-10-03 23:00:00')
    );

    expect($result['regular_hours'])->toBe(4.0)
        ->and($result['overtime_25_hours'])->toBe(7.0)
        ->and($result['overtime_50_hours'])->toBe(2.0)
        ->and($result['overtime_75_hours'])->toBe(2.0)
        ->and($result['overtime_100_hours'])->toBe(0.0);
});

test('calculates sunday and national holiday at 100 percent double rate', function () {
    // Sunday 2026-10-04 08:00 to 14:00 => 6h @ +100%
    $sunday = $this->calculator->calculateHours(
        Carbon::parse('2026-10-04 08:00:00'),
        Carbon::parse('2026-10-04 14:00:00')
    );

    expect($sunday['is_sunday'])->toBeTrue()
        ->and($sunday['regular_hours'])->toBe(0.0)
        ->and($sunday['overtime_100_hours'])->toBe(6.0);

    // National holiday (2026-09-15 Tuesday) 08:00 to 16:00 => 8h @ +100%
    PayrollHoliday::updateOrCreate(
        ['date' => '2026-09-15', 'name' => 'Día de la Independencia'],
        ['is_recurring' => true, 'multiplier' => 2.00, 'active' => true]
    );

    $holiday = $this->calculator->calculateHours(
        Carbon::parse('2026-09-15 08:00:00'),
        Carbon::parse('2026-09-15 16:00:00')
    );

    expect($holiday['is_holiday'])->toBeTrue()
        ->and($holiday['regular_hours'])->toBe(0.0)
        ->and($holiday['overtime_100_hours'])->toBe(8.0);
});

test('evaluates late arrival only on first punch of a working day', function () {
    $user = User::factory()->create();

    $lateFirst = $this->calculator->evaluateLateArrival(
        Carbon::parse('2026-10-05 08:25:00'),
        $user->id
    );

    expect($lateFirst['is_late'])->toBeTrue()
        ->and($lateFirst['late_minutes'])->toBe(25);

    AttendanceRecord::create([
        'user_id' => $user->id,
        'work_date' => '2026-10-05',
        'entry_type' => 'work',
        'clock_in_at' => Carbon::parse('2026-10-05 07:55:00'),
        'clock_out_at' => Carbon::parse('2026-10-05 12:00:00'),
        'clock_in_method' => 'self_topbar',
    ]);

    $secondPunch = $this->calculator->evaluateLateArrival(
        Carbon::parse('2026-10-05 13:05:00'),
        $user->id
    );

    expect($secondPunch['is_late'])->toBeFalse()
        ->and($secondPunch['late_minutes'])->toBe(0);
});
