<?php

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Models\UserDeduction;
use Database\Seeders\PayrollSeeder;
use Database\Seeders\PermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->seed(PermissionsSeeder::class);
    $this->seed(PayrollSeeder::class);
});

function createLoansTestUser(array $slugs, array $attrs = []): User
{
    $role = Role::create([
        'name' => 'Role '.uniqid(),
        'slug' => 'role_'.uniqid(),
    ]);
    $role->permissions()->sync(Permission::whereIn('slug', $slugs)->pluck('id'));

    return User::factory()->create(array_merge([
        'role_id' => $role->id,
        'active' => true,
    ], $attrs));
}

test('payroll loans index renders filtered loans table and summary totals', function () {
    $manager = createLoansTestUser(['payroll.view', 'payroll.manage']);
    $employee = User::factory()->create(['name' => 'Carlos Méndez', 'active' => true, 'receives_payroll' => true, 'monthly_salary' => 16000]);

    UserDeduction::create([
        'user_id' => $employee->id,
        'type' => 'loan',
        'name' => 'Préstamo Personal',
        'deduction_date' => '2026-12-01',
        'total_amount' => 3000.00,
        'remaining_amount' => 2000.00,
        'installment_amount' => 500.00,
        'is_recurring' => false,
        'start_date' => '2026-12-01',
        'end_date' => '2027-02-28',
        'status' => 'active',
        'created_by' => $manager->id,
    ]);

    UserDeduction::create([
        'user_id' => $employee->id,
        'type' => 'advance',
        'name' => 'Anticipo Quincenal',
        'deduction_date' => '2026-12-02',
        'total_amount' => 1000.00,
        'remaining_amount' => 0.00,
        'installment_amount' => 1000.00,
        'is_recurring' => false,
        'start_date' => '2026-12-01',
        'status' => 'completed',
        'created_by' => $manager->id,
    ]);

    UserDeduction::create([
        'user_id' => $employee->id,
        'type' => 'ihss',
        'name' => 'IHSS Mensual',
        'total_amount' => 500.00,
        'remaining_amount' => 500.00,
        'installment_amount' => 500.00,
        'is_recurring' => true,
        'status' => 'active',
    ]);

    $this->actingAs($manager)
        ->get(route('payroll.loans.index'))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('payroll/loans/index')
            ->has('deductions.data', 2)
            ->where('summaryTotals.total_loaned', 4000)
            ->where('summaryTotals.total_paid', 2000)
            ->where('summaryTotals.total_remaining', 2000)
            ->where('summaryTotals.active_count', 1)
            ->where('summaryTotals.completed_count', 1)
        );
});

test('loan detail endpoint returns balance metrics and supports manual payment and status transitions', function () {
    $manager = createLoansTestUser(['payroll.view', 'payroll.manage']);
    $viewerOnly = createLoansTestUser(['payroll.view']);
    $employee = User::factory()->create(['active' => true, 'receives_payroll' => true, 'monthly_salary' => 12000]);

    $today = now()->format('Y-m-d');
    $loan = UserDeduction::create([
        'user_id' => $employee->id,
        'type' => 'loan',
        'name' => 'Préstamo Equipos',
        'deduction_date' => $today,
        'total_amount' => 2000.00,
        'remaining_amount' => 2000.00,
        'installment_amount' => 500.00,
        'is_recurring' => false,
        'start_date' => $today,
        'status' => 'active',
        'created_by' => $manager->id,
    ]);

    // Manual payment update reduces remaining amount
    $this->actingAs($manager)
        ->put(route('payroll.user-deductions.update', $loan->id), [
            'status' => 'active',
            'remaining_amount' => 1500.00,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $loan->refresh();
    expect((float) $loan->remaining_amount)->toBe(1500.0)
        ->and($loan->status)->toBe('active');

    $this->actingAs($viewerOnly)
        ->getJson(route('payroll.user-deductions.show', $loan->id))
        ->assertOk()
        ->assertJsonPath('metrics.total_amount', 2000)
        ->assertJsonPath('metrics.paid_amount', 500)
        ->assertJsonPath('metrics.remaining_amount', 1500)
        ->assertJsonPath('metrics.monthly_amount', 1000)
        ->assertJsonPath('metrics.remaining_installments', 3)
        ->assertJsonPath('metrics.is_installment_plan', true);

    // Quick status update (paused -> completed)
    $this->actingAs($viewerOnly)
        ->put(route('payroll.user-deductions.update', $loan->id), ['status' => 'paused'])
        ->assertForbidden();

    $this->actingAs($manager)
        ->put(route('payroll.user-deductions.update', $loan->id), ['status' => 'paused'])
        ->assertRedirect()
        ->assertSessionHasNoErrors();
    expect($loan->fresh()->status)->toBe('paused');

    $this->actingAs($manager)
        ->put(route('payroll.user-deductions.update', $loan->id), ['status' => 'completed'])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $loan->refresh();
    expect($loan->status)->toBe('completed')
        ->and((float) $loan->remaining_amount)->toBe(0.0);
});
