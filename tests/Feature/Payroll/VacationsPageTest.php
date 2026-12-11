<?php

use App\Models\AttendanceRecord;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;

uses(RefreshDatabase::class);

function makeVacationsTestUser(string $roleSlug, array $permissionSlugs): User
{
    $role = Role::create([
        'name' => ucfirst($roleSlug),
        'slug' => $roleSlug.'_'.uniqid(),
    ]);

    $permIds = [];
    foreach ($permissionSlugs as $slug) {
        $perm = Permission::firstOrCreate(
            ['slug' => $slug],
            ['name' => $slug]
        );
        $permIds[] = $perm->id;
    }

    $role->permissions()->sync($permIds);

    return User::factory()->create([
        'role_id' => $role->id,
        'active' => true,
    ]);
}

test('user without vacations.view permission receives 403 on payroll vacations page', function () {
    $user = makeVacationsTestUser('no_vacations', ['attendance.view', 'payroll.view']);

    $this->actingAs($user)
        ->get(route('payroll.vacations.index'))
        ->assertForbidden();
});

test('user with vacations.view sees only vacation records with accurate KPIs and per-user summaries', function () {
    $viewer = makeVacationsTestUser('vac_viewer', ['vacations.view']);
    $empA = User::factory()->create(['name' => 'Ana Vacaciones', 'employee_code' => '0101', 'active' => true]);
    $empB = User::factory()->create(['name' => 'Beto Vacaciones', 'employee_code' => '0102', 'active' => true]);

    // Regular work record that MUST be excluded
    AttendanceRecord::create([
        'user_id' => $empA->id,
        'work_date' => '2026-12-01',
        'entry_type' => 'work',
        'clock_in_method' => 'admin_manual',
        'regular_hours' => 8,
    ]);

    // Paid vacations for empA (2 days = 16h)
    AttendanceRecord::create([
        'user_id' => $empA->id,
        'work_date' => '2026-12-02',
        'entry_type' => 'vacation',
        'clock_in_method' => 'bulk_vacation',
        'vacation_hours' => 8,
        'vacation_approved' => true,
        'vacation_approved_by' => $viewer->id,
        'notes' => 'Vacaciones diciembre',
    ]);
    AttendanceRecord::create([
        'user_id' => $empA->id,
        'work_date' => '2026-12-03',
        'entry_type' => 'vacation',
        'clock_in_method' => 'bulk_vacation',
        'vacation_hours' => 8,
        'vacation_approved' => true,
        'vacation_approved_by' => $viewer->id,
        'notes' => 'Vacaciones diciembre',
    ]);

    // Unpaid vacation for empB (1 day = 4h)
    AttendanceRecord::create([
        'user_id' => $empB->id,
        'work_date' => '2026-12-05',
        'entry_type' => 'vacation',
        'clock_in_method' => 'admin_manual',
        'vacation_hours' => 4,
        'vacation_approved' => false,
        'notes' => 'Permiso personal sin goce',
    ]);

    $this->actingAs($viewer)
        ->get(route('payroll.vacations.index'))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('payroll/vacations/index')
            ->has('records.data', 3)
            ->where('summaryTotals.total_records', 3)
            ->where('summaryTotals.total_hours', 20)
            ->where('summaryTotals.paid_count', 2)
            ->where('summaryTotals.paid_hours', 16)
            ->where('summaryTotals.unpaid_count', 1)
            ->where('summaryTotals.unpaid_hours', 4)
            ->where('summaryTotals.unique_users_count', 2)
            ->has('userSummaries', 2)
            ->where('userSummaries.0.user_id', $empA->id)
            ->where('userSummaries.0.total_hours', 16)
            ->where('userSummaries.1.user_id', $empB->id)
            ->where('userSummaries.1.unpaid_hours', 4)
        );
});

test('vacations page filters by user, approval status, search, and date range', function () {
    $viewer = makeVacationsTestUser('vac_filter_viewer', ['vacations.view']);
    $empA = User::factory()->create(['name' => 'Carlos Ramos', 'employee_code' => '0201', 'active' => true]);
    $empB = User::factory()->create(['name' => 'Diana Lopez', 'employee_code' => '0202', 'active' => true]);

    AttendanceRecord::create([
        'user_id' => $empA->id,
        'work_date' => '2026-11-10',
        'entry_type' => 'vacation',
        'clock_in_method' => 'admin_manual',
        'vacation_hours' => 8,
        'vacation_approved' => true,
        'notes' => 'Viaje familiar',
    ]);
    AttendanceRecord::create([
        'user_id' => $empB->id,
        'work_date' => '2026-12-08',
        'entry_type' => 'vacation',
        'clock_in_method' => 'admin_manual',
        'vacation_hours' => 6,
        'vacation_approved' => false,
        'notes' => 'Descanso médico',
    ]);

    // Filter by unpaid only
    $this->actingAs($viewer)
        ->get(route('payroll.vacations.index', ['vacation_approved' => 'unpaid']))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->has('records.data', 1)
            ->where('records.data.0.user_id', $empB->id)
            ->where('summaryTotals.unpaid_hours', 6)
        );

    // Filter by date range covering only November
    $this->actingAs($viewer)
        ->get(route('payroll.vacations.index', [
            'date_from' => '2026-11-01',
            'date_to' => '2026-11-30',
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->has('records.data', 1)
            ->where('records.data.0.user_id', $empA->id)
        );

    // Filter by search matching notes
    $this->actingAs($viewer)
        ->get(route('payroll.vacations.index', ['search' => 'Viaje familiar']))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->has('records.data', 1)
            ->where('records.data.0.user_id', $empA->id)
        );
});

test('admin role can access vacations page automatically', function () {
    $adminRole = Role::firstOrCreate(['slug' => 'admin'], ['name' => 'Administrador']);
    $admin = User::factory()->create(['role_id' => $adminRole->id, 'active' => true]);

    $this->actingAs($admin)
        ->get(route('payroll.vacations.index'))
        ->assertOk();
});
