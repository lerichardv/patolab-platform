<?php

use App\Models\PayrollDeductionPreset;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Models\UserDeduction;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

function makeBulkDeductionsUser(string $roleSlug, array $permissionSlugs): User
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
        'receives_payroll' => true,
        'monthly_salary' => 20000.00,
    ]);
}

test('user without payroll.manage permission receives 403 on bulk deduction endpoints', function () {
    $user = makeBulkDeductionsUser('viewer_only', ['payroll.view']);

    $this->actingAs($user)
        ->getJson(route('payroll.user-deductions.bulk-preview'))
        ->assertForbidden();

    $this->actingAs($user)
        ->postJson(route('payroll.user-deductions.bulk-assign'), [
            'mode' => 'merge',
            'user_ids' => [$user->id],
            'deductions' => [],
        ])
        ->assertForbidden();
});

test('bulkPreview hides monthly_salary without users.view_salaries and exposes it with the permission', function () {
    $managerNoSalary = makeBulkDeductionsUser('payroll_mgr_no_sal', ['payroll.manage']);
    $managerWithSalary = makeBulkDeductionsUser('payroll_mgr_with_sal', ['payroll.manage', 'users.view_salaries']);

    $employee = User::factory()->create([
        'name' => 'Empleado Salario',
        'active' => true,
        'receives_payroll' => true,
        'monthly_salary' => 30000.00,
    ]);

    PayrollDeductionPreset::create([
        'type' => 'ihss',
        'name' => 'IHSS Estándar',
        'calculation_type' => 'fixed',
        'default_amount' => 595.16,
        'active' => true,
    ]);

    $responseWithout = $this->actingAs($managerNoSalary)
        ->getJson(route('payroll.user-deductions.bulk-preview'))
        ->assertOk()
        ->assertJsonPath('can_view_salaries', false);

    $employeeWithout = collect($responseWithout->json('employees'))->firstWhere('id', $employee->id);
    expect($employeeWithout)->not->toBeNull()
        ->and($employeeWithout['monthly_salary'])->toBeNull();

    $responseWith = $this->actingAs($managerWithSalary)
        ->getJson(route('payroll.user-deductions.bulk-preview'))
        ->assertOk()
        ->assertJsonPath('can_view_salaries', true);

    $employeeWith = collect($responseWith->json('employees'))->firstWhere('id', $employee->id);
    expect($employeeWith)->not->toBeNull()
        ->and((float) $employeeWith['monthly_salary'])->toBe(30000.0);
});

test('bulkAssign in merge mode applies fixed and percentage deductions, updates matching presets, and preserves other deductions and loans', function () {
    $manager = makeBulkDeductionsUser('payroll_merger', ['payroll.manage']);

    $ihssPreset = PayrollDeductionPreset::create([
        'type' => 'ihss',
        'name' => 'IHSS',
        'calculation_type' => 'fixed',
        'default_amount' => 595.16,
        'active' => true,
    ]);

    $rapPreset = PayrollDeductionPreset::create([
        'type' => 'rap',
        'name' => 'RAP',
        'calculation_type' => 'percentage',
        'percentage' => 1.5,
        'active' => true,
    ]);

    $isrPreset = PayrollDeductionPreset::create([
        'type' => 'isr',
        'name' => 'ISR',
        'calculation_type' => 'fixed',
        'default_amount' => 400.00,
        'active' => true,
    ]);

    $empA = User::factory()->create([
        'name' => 'Ana Merge',
        'active' => true,
        'receives_payroll' => true,
        'monthly_salary' => 30000.00, // biweekly = 15000
    ]);

    $empB = User::factory()->create([
        'name' => 'Beto Merge',
        'active' => true,
        'receives_payroll' => true,
        'monthly_salary' => 20000.00, // biweekly = 10000
    ]);

    // Existing IHSS on empA (should be updated) + ISR (should be preserved) + Loan (must be untouched)
    $existingIhss = UserDeduction::create([
        'user_id' => $empA->id,
        'preset_id' => $ihssPreset->id,
        'type' => 'ihss',
        'name' => 'IHSS',
        'calculation_type' => 'fixed',
        'total_amount' => 450.00,
        'remaining_amount' => 450.00,
        'installment_amount' => 450.00,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);

    $existingIsr = UserDeduction::create([
        'user_id' => $empA->id,
        'preset_id' => $isrPreset->id,
        'type' => 'isr',
        'name' => 'ISR Personal',
        'calculation_type' => 'fixed',
        'total_amount' => 320.00,
        'remaining_amount' => 320.00,
        'installment_amount' => 320.00,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);

    $loan = UserDeduction::create([
        'user_id' => $empA->id,
        'type' => 'loan',
        'name' => 'Préstamo Personal',
        'calculation_type' => 'fixed',
        'total_amount' => 5000.00,
        'remaining_amount' => 3500.00,
        'installment_amount' => 500.00,
        'is_recurring' => false,
        'is_profile_deduction' => false,
        'status' => 'active',
    ]);

    $this->actingAs($manager)
        ->postJson(route('payroll.user-deductions.bulk-assign'), [
            'mode' => 'merge',
            'user_ids' => [$empA->id, $empB->id],
            'respect_salary_brackets' => false,
            'deductions' => [
                [
                    'preset_id' => $ihssPreset->id,
                    'name' => 'IHSS',
                    'calculation_type' => 'fixed',
                    'installment_amount' => 595.16,
                    'percentage' => null,
                ],
                [
                    'preset_id' => $rapPreset->id,
                    'name' => 'RAP 2%',
                    'calculation_type' => 'percentage',
                    'installment_amount' => null,
                    'percentage' => 2.0,
                ],
            ],
        ])
        ->assertOk()
        ->assertJsonPath('success', true)
        ->assertJsonPath('updated_employees', 2)
        ->assertJsonPath('applied_count', 4);

    // Existing IHSS was updated in place rather than duplicated
    expect((float) $existingIhss->fresh()->installment_amount)->toBe(595.16)
        ->and(UserDeduction::where('user_id', $empA->id)->where('preset_id', $ihssPreset->id)->count())->toBe(1);

    // Existing ISR & Loan remain untouched
    expect($existingIsr->fresh())->not->toBeNull()
        ->and((float) $existingIsr->fresh()->installment_amount)->toBe(320.0)
        ->and($loan->fresh())->not->toBeNull()
        ->and((float) $loan->fresh()->remaining_amount)->toBe(3500.0);

    // Percentage RAP computed per employee's biweekly salary (2% of 15000 = 300; 2% of 10000 = 200)
    $empARap = UserDeduction::where('user_id', $empA->id)->where('preset_id', $rapPreset->id)->first();
    $empBRap = UserDeduction::where('user_id', $empB->id)->where('preset_id', $rapPreset->id)->first();

    expect($empARap)->not->toBeNull()
        ->and($empARap->calculation_type)->toBe('percentage')
        ->and((float) $empARap->percentage)->toBe(2.0)
        ->and((float) $empARap->installment_amount)->toBe(300.0)
        ->and($empBRap)->not->toBeNull()
        ->and((float) $empBRap->installment_amount)->toBe(200.0);
});

test('bulkAssign in replace mode overrides profile deductions while preserving loans and unselected employees', function () {
    $manager = makeBulkDeductionsUser('payroll_replacer', ['payroll.manage']);

    $ihssPreset = PayrollDeductionPreset::create([
        'type' => 'ihss',
        'name' => 'IHSS',
        'calculation_type' => 'fixed',
        'default_amount' => 595.16,
        'active' => true,
    ]);

    $rapPreset = PayrollDeductionPreset::create([
        'type' => 'rap',
        'name' => 'RAP',
        'calculation_type' => 'fixed',
        'default_amount' => 250.00,
        'active' => true,
    ]);

    $selectedEmp = User::factory()->create(['active' => true, 'monthly_salary' => 24000.00]);
    $unselectedEmp = User::factory()->create(['active' => true, 'monthly_salary' => 24000.00]);

    $oldProfileDed = UserDeduction::create([
        'user_id' => $selectedEmp->id,
        'preset_id' => $ihssPreset->id,
        'type' => 'ihss',
        'name' => 'IHSS Viejo',
        'calculation_type' => 'fixed',
        'total_amount' => 400.00,
        'remaining_amount' => 400.00,
        'installment_amount' => 400.00,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);

    $advance = UserDeduction::create([
        'user_id' => $selectedEmp->id,
        'type' => 'advance',
        'name' => 'Anticipo Quincena',
        'calculation_type' => 'fixed',
        'total_amount' => 1000.00,
        'remaining_amount' => 1000.00,
        'installment_amount' => 1000.00,
        'is_recurring' => false,
        'is_profile_deduction' => false,
        'status' => 'active',
    ]);

    $unselectedProfileDed = UserDeduction::create([
        'user_id' => $unselectedEmp->id,
        'preset_id' => $ihssPreset->id,
        'type' => 'ihss',
        'name' => 'IHSS Intacto',
        'calculation_type' => 'fixed',
        'total_amount' => 500.00,
        'remaining_amount' => 500.00,
        'installment_amount' => 500.00,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);

    $this->actingAs($manager)
        ->postJson(route('payroll.user-deductions.bulk-assign'), [
            'mode' => 'replace',
            'user_ids' => [$selectedEmp->id],
            'respect_salary_brackets' => false,
            'deductions' => [
                [
                    'preset_id' => $rapPreset->id,
                    'name' => 'RAP Nuevo',
                    'calculation_type' => 'fixed',
                    'installment_amount' => 275.00,
                ],
            ],
        ])
        ->assertOk()
        ->assertJsonPath('success', true)
        ->assertJsonPath('updated_employees', 1)
        ->assertJsonPath('applied_count', 1);

    expect($oldProfileDed->fresh())->toBeNull()
        ->and($advance->fresh())->not->toBeNull()
        ->and($unselectedProfileDed->fresh())->not->toBeNull()
        ->and(UserDeduction::where('user_id', $selectedEmp->id)->where('is_profile_deduction', true)->count())->toBe(1)
        ->and(UserDeduction::where('user_id', $selectedEmp->id)->where('is_profile_deduction', true)->first()->name)->toBe('RAP Nuevo');
});

test('bulkAssign respects salary brackets when respect_salary_brackets is enabled', function () {
    $manager = makeBulkDeductionsUser('payroll_brackets', ['payroll.manage']);

    $isrBracketPreset = PayrollDeductionPreset::create([
        'type' => 'isr',
        'name' => 'ISR Tramo Alto',
        'calculation_type' => 'percentage',
        'min_salary' => 25000.00,
        'max_salary' => 50000.00,
        'percentage' => 5.0,
        'active' => true,
    ]);

    $lowEarner = User::factory()->create(['active' => true, 'monthly_salary' => 15000.00]);
    $midEarner = User::factory()->create(['active' => true, 'monthly_salary' => 30000.00]);
    $highEarner = User::factory()->create(['active' => true, 'monthly_salary' => 60000.00]);

    $this->actingAs($manager)
        ->postJson(route('payroll.user-deductions.bulk-assign'), [
            'mode' => 'merge',
            'user_ids' => [$lowEarner->id, $midEarner->id, $highEarner->id],
            'respect_salary_brackets' => true,
            'deductions' => [
                [
                    'preset_id' => $isrBracketPreset->id,
                    'name' => 'ISR Tramo Alto',
                    'calculation_type' => 'percentage',
                    'percentage' => 5.0,
                ],
            ],
        ])
        ->assertOk()
        ->assertJsonPath('updated_employees', 1)
        ->assertJsonPath('applied_count', 1)
        ->assertJsonPath('skipped_by_bracket', 2);

    expect(UserDeduction::where('user_id', $lowEarner->id)->count())->toBe(0)
        ->and(UserDeduction::where('user_id', $highEarner->id)->count())->toBe(0)
        ->and(UserDeduction::where('user_id', $midEarner->id)->count())->toBe(1)
        ->and((float) UserDeduction::where('user_id', $midEarner->id)->first()->installment_amount)->toBe(750.0);
});

test('bulkAssign validates only the active calculation_type field via exclude_unless', function () {
    $manager = makeBulkDeductionsUser('payroll_validator', ['payroll.manage']);

    $preset = PayrollDeductionPreset::create([
        'type' => 'other',
        'name' => 'Seguro',
        'calculation_type' => 'fixed',
        'default_amount' => 100.00,
        'active' => true,
    ]);

    $emp = User::factory()->create(['active' => true, 'monthly_salary' => 20000.00]);

    // Stale percentage string when calculation_type is fixed should be excluded and pass
    $this->actingAs($manager)
        ->postJson(route('payroll.user-deductions.bulk-assign'), [
            'mode' => 'merge',
            'user_ids' => [$emp->id],
            'deductions' => [
                [
                    'preset_id' => $preset->id,
                    'name' => 'Seguro Médico',
                    'calculation_type' => 'fixed',
                    'installment_amount' => 150.00,
                    'percentage' => 0,
                ],
            ],
        ])
        ->assertOk();

    // Missing installment_amount when fixed should fail with 422
    $this->actingAs($manager)
        ->postJson(route('payroll.user-deductions.bulk-assign'), [
            'mode' => 'merge',
            'user_ids' => [$emp->id],
            'deductions' => [
                [
                    'preset_id' => $preset->id,
                    'name' => 'Seguro Médico',
                    'calculation_type' => 'fixed',
                    'installment_amount' => null,
                ],
            ],
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['deductions.0.installment_amount']);
});
