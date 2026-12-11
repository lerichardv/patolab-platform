<?php

use App\Models\AttendanceRecord;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Carbon\Carbon;
use Database\Seeders\PayrollSeeder;
use Database\Seeders\PermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->seed(PermissionsSeeder::class);
    $this->seed(PayrollSeeder::class);
});

function createUserWithPermissions(array $slugs, array $attributes = []): User
{
    $role = Role::create([
        'name' => 'Role '.uniqid(),
        'slug' => 'role_'.uniqid(),
    ]);

    $permissionIds = Permission::whereIn('slug', $slugs)->pluck('id');
    $role->permissions()->sync($permissionIds);

    return User::factory()->create(array_merge([
        'role_id' => $role->id,
        'active' => true,
    ], $attributes));
}

test('authenticated user can clock in and clock out from topbar control', function () {
    $user = createUserWithPermissions(['attendance.clock'], ['employee_code' => 'EMP-100']);

    Carbon::setTestNow(Carbon::parse('2026-10-05 08:15:00'));

    $this->actingAs($user)
        ->post(route('attendance.clock-in'), ['late_reason' => 'Tráfico'])
        ->assertRedirect();

    $record = AttendanceRecord::where('user_id', $user->id)->first();
    expect($record)->not->toBeNull()
        ->and($record->is_late)->toBeTrue()
        ->and($record->late_minutes)->toBe(15)
        ->and($record->late_status)->toBe('pending')
        ->and($record->late_reason)->toBe('Tráfico')
        ->and($record->clock_out_at)->toBeNull();

    // Dashboard Inertia response shares todayAttendance
    $this->actingAs($user)
        ->get(route('dashboard'))
        ->assertSuccessful()
        ->assertInertia(fn ($page) => $page
            ->where('auth.todayAttendance.status', 'clocked_in')
            ->where('auth.todayAttendance.employee_code', 'EMP-100')
        );

    Carbon::setTestNow(Carbon::parse('2026-10-05 18:00:00'));

    $this->actingAs($user)
        ->post(route('attendance.clock-out'))
        ->assertRedirect();

    $record->refresh();
    expect($record->clock_out_at)->not->toBeNull()
        ->and((float) $record->regular_hours)->toBe(7.75)
        ->and((float) $record->overtime_25_hours)->toBe(1.0);

    Carbon::setTestNow();
});

test('admin can clock employee in and out by employee code', function () {
    $admin = createUserWithPermissions(['attendance.view', 'attendance.manage']);
    $employee = User::factory()->create([
        'employee_code' => 'EMP-777',
        'active' => true,
    ]);

    Carbon::setTestNow(Carbon::parse('2026-10-05 08:00:00'));

    $this->actingAs($admin)
        ->post(route('payroll.attendance.clock-by-code'), ['employee_code' => 'EMP-777'])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    Carbon::setTestNow(Carbon::parse('2026-10-05 17:00:00'));

    $this->actingAs($admin)
        ->post(route('payroll.attendance.clock-by-code'), ['employee_code' => 'EMP-777'])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $record = AttendanceRecord::where('user_id', $employee->id)->first();
    expect($record)->not->toBeNull()
        ->and($record->clock_in_method)->toBe('employee_code')
        ->and((float) $record->regular_hours)->toBe(8.0);

    Carbon::setTestNow();
});

test('resolving a late arrival requires a reason message at admin discretion', function () {
    $admin = createUserWithPermissions(['attendance.view', 'attendance.manage']);
    $employee = User::factory()->create();

    $record = AttendanceRecord::create([
        'user_id' => $employee->id,
        'work_date' => '2026-10-05',
        'entry_type' => 'work',
        'clock_in_at' => '2026-10-05 08:30:00',
        'is_late' => true,
        'late_minutes' => 30,
        'late_status' => 'pending',
    ]);

    $this->actingAs($admin)
        ->post(route('payroll.attendance.resolve-late', $record->id), [
            'late_status' => 'excused',
            'late_reason' => '',
        ])
        ->assertSessionHasErrors('late_reason');

    $this->actingAs($admin)
        ->post(route('payroll.attendance.resolve-late', $record->id), [
            'late_status' => 'excused',
            'late_reason' => 'Cita médica autorizada',
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $record->refresh();
    expect($record->late_status)->toBe('excused')
        ->and($record->late_reason)->toBe('Cita médica autorizada')
        ->and($record->late_reviewed_by)->toBe($admin->id);
});

test('admin can register individual and bulk vacation hours', function () {
    $admin = createUserWithPermissions(['attendance.view', 'attendance.manage']);
    $emp1 = User::factory()->create();
    $emp2 = User::factory()->create();

    $this->actingAs($admin)
        ->post(route('payroll.attendance.vacations.store'), [
            'user_ids' => [$emp1->id, $emp2->id],
            'start_date' => '2026-10-12',
            'end_date' => '2026-10-13',
            'vacation_hours' => 8,
            'vacation_approved' => true,
            'notes' => 'Vacaciones anuales',
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    expect(AttendanceRecord::where('entry_type', 'vacation')->count())->toBe(4)
        ->and(AttendanceRecord::where('user_id', $emp1->id)->where('vacation_approved', true)->sum('vacation_hours'))->toBe(16);
});

test('attendance endpoints enforce authorization', function () {
    $userWithoutPerms = createUserWithPermissions([]);

    $this->actingAs($userWithoutPerms)
        ->get(route('payroll.attendance.index'))
        ->assertForbidden();

    $this->actingAs($userWithoutPerms)
        ->post(route('attendance.clock-in'))
        ->assertForbidden();
});
