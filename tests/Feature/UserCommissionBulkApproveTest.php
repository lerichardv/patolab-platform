<?php

use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\Department;
use App\Models\Municipality;
use App\Models\Permission;
use App\Models\Priority;
use App\Models\Referrer;
use App\Models\ReferrerType;
use App\Models\Role;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenReport;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Models\UserCommission;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

function makeBulkApproveUser(array $permissionSlugs): User
{
    $role = Role::create([
        'name' => 'Role '.uniqid(),
        'slug' => 'role_'.uniqid(),
    ]);

    $permissionIds = [];
    foreach ($permissionSlugs as $slug) {
        $permission = Permission::firstOrCreate(
            ['slug' => $slug],
            ['name' => $slug]
        );
        $permissionIds[] = $permission->id;
    }

    $role->permissions()->sync($permissionIds);

    return User::factory()->create([
        'role_id' => $role->id,
        'active' => true,
    ]);
}

function makeBulkApproveSpecimen(): Specimen
{
    $department = Department::firstOrCreate(['code' => '05'], ['name' => 'Cortés']);
    $municipality = Municipality::firstOrCreate(['code' => '0501'], ['department_id' => $department->id, 'name' => 'San Pedro Sula']);
    $customer = Customer::factory()->create(['state' => $department->id, 'city' => $municipality->id, 'active' => true]);
    $type = SpecimenType::create(['name' => 'Biopsia '.uniqid(), 'active' => true]);
    $exam = SpecimenTypeExamination::create([
        'specimen_type' => $type->id,
        'name' => 'Estudio '.uniqid(),
        'code' => 'EX'.random_int(100, 999),
        'price' => 1000.00,
        'active' => true,
    ]);
    $category = SpecimenCategory::create(['name' => 'Cat '.uniqid(), 'quantity' => 1, 'active' => true]);
    $refType = ReferrerType::firstOrCreate(['name' => 'Clínica']);
    $referrer = Referrer::create(['name' => 'Dr. Ref', 'referrer_type' => $refType->id, 'active' => true]);
    $priority = Priority::firstOrCreate(['name' => 'Media'], ['color' => '#f59e0b', 'order' => 1, 'active' => true]);
    $report = SpecimenReport::create([
        'report_date' => now()->toDateString(),
        'diagnosis_html' => '<p>DX</p>',
    ]);

    return Specimen::create([
        'sequence_code' => 'BX-'.random_int(1000, 9999).'-12-2026',
        'customer' => $customer->id,
        'specimen_type' => $type->id,
        'specimen_type_examination' => $exam->id,
        'specimen_category' => $category->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'report_id' => $report->id,
        'status' => 'finalized',
        'finalized_at' => now(),
        'commissions_configured_at' => now(),
        'access_token' => 'tok-'.uniqid(),
        'delivery_token' => 'del-'.uniqid(),
    ]);
}

function makeCommissionEntry(User $owner, Specimen $specimen, array $overrides = []): UserCommission
{
    return UserCommission::create(array_merge([
        'user_id' => $owner->id,
        'specimen_id' => $specimen->id,
        'phase' => 'microscopy',
        'participant_role' => 'pathologist',
        'calculation_type' => 'fixed',
        'fixed_amount' => 150.00,
        'percentage_value' => 0.00,
        'split_divisor' => 1,
        'is_positive_cytology' => false,
        'specimen_base_amount' => 1000.00,
        'paid_base_amount' => 1000.00,
        'calculated_comission_amount' => 150.00,
        'status' => UserCommission::STATUS_PENDING_APPROVAL,
    ], $overrides));
}

test('authorized user can bulk approve pending commissions and sync specimen approval state', function () {
    $approver = makeBulkApproveUser(['user_commissions.approve']);
    $ownerA = User::factory()->create(['active' => true]);
    $ownerB = User::factory()->create(['active' => true]);

    $specimenFullyApproved = makeBulkApproveSpecimen();
    $specimenPartiallyApproved = makeBulkApproveSpecimen();

    $commission1 = makeCommissionEntry($ownerA, $specimenFullyApproved, ['phase' => 'macroscopy', 'calculated_comission_amount' => 100.00]);
    $commission2 = makeCommissionEntry($ownerB, $specimenFullyApproved, ['phase' => 'microscopy', 'calculated_comission_amount' => 200.00]);

    $commission3 = makeCommissionEntry($ownerA, $specimenPartiallyApproved, ['phase' => 'macroscopy', 'calculated_comission_amount' => 75.00]);
    $unselectedCommission = makeCommissionEntry($ownerB, $specimenPartiallyApproved, ['phase' => 'microscopy', 'calculated_comission_amount' => 125.00]);

    $response = $this->actingAs($approver)->post(route('user-commissions.bulk-approve'), [
        'ids' => [$commission1->id, $commission2->id, $commission3->id],
    ]);

    $response->assertRedirect();
    $response->assertSessionHasNoErrors();

    foreach ([$commission1->fresh(), $commission2->fresh(), $commission3->fresh()] as $approved) {
        expect($approved->status)->toBe(UserCommission::STATUS_APPROVED)
            ->and($approved->approved_by)->toBe($approver->id)
            ->and($approved->approved_at)->not->toBeNull()
            ->and($approved->updated_by)->toBe($approver->id);
    }

    expect($unselectedCommission->fresh()->status)->toBe(UserCommission::STATUS_PENDING_APPROVAL)
        ->and($unselectedCommission->fresh()->approved_at)->toBeNull();

    // Specimen with all active commissions approved is marked approved
    $specimenFullyApproved->refresh();
    expect($specimenFullyApproved->commissions_approved_at)->not->toBeNull()
        ->and($specimenFullyApproved->commissions_approved_by)->toBe($approver->id);

    // Specimen with one remaining pending commission is NOT marked fully approved yet
    $specimenPartiallyApproved->refresh();
    expect($specimenPartiallyApproved->commissions_approved_at)->toBeNull();

    // Audit logs recorded for approved commissions
    expect(
        AuditLog::where('table', 'user_commissions')
            ->where('action', 'update')
            ->whereIn('row_id', [$commission1->id, $commission2->id, $commission3->id])
            ->exists()
    )->toBeTrue();
});

test('bulk approve rejects cancelled commissions without modifying pending ones', function () {
    $approver = makeBulkApproveUser(['user_commissions.approve']);
    $owner = User::factory()->create(['active' => true]);
    $specimen = makeBulkApproveSpecimen();

    $pending = makeCommissionEntry($owner, $specimen);
    $cancelled = makeCommissionEntry($owner, $specimen, [
        'phase' => 'macroscopy',
        'status' => UserCommission::STATUS_CANCELLED,
    ]);

    $this->actingAs($approver)
        ->post(route('user-commissions.bulk-approve'), [
            'ids' => [$pending->id, $cancelled->id],
        ])
        ->assertSessionHasErrors('ids');

    expect($pending->fresh()->status)->toBe(UserCommission::STATUS_PENDING_APPROVAL)
        ->and($cancelled->fresh()->status)->toBe(UserCommission::STATUS_CANCELLED);
});

test('bulk approve fails when selection has no pending commissions or empty ids', function () {
    $approver = makeBulkApproveUser(['user_commissions.approve']);
    $owner = User::factory()->create(['active' => true]);
    $specimen = makeBulkApproveSpecimen();

    $alreadyApproved = makeCommissionEntry($owner, $specimen, [
        'status' => UserCommission::STATUS_APPROVED,
        'approved_by' => $approver->id,
        'approved_at' => now()->subDay(),
    ]);

    $this->actingAs($approver)
        ->post(route('user-commissions.bulk-approve'), [
            'ids' => [$alreadyApproved->id],
        ])
        ->assertSessionHasErrors('ids');

    $this->actingAs($approver)
        ->post(route('user-commissions.bulk-approve'), [
            'ids' => [],
        ])
        ->assertSessionHasErrors('ids');
});

test('unauthorized user cannot bulk approve commissions', function () {
    $viewer = makeBulkApproveUser(['user_commissions.view_all']);
    $owner = User::factory()->create(['active' => true]);
    $specimen = makeBulkApproveSpecimen();
    $pending = makeCommissionEntry($owner, $specimen);

    $this->actingAs($viewer)
        ->post(route('user-commissions.bulk-approve'), [
            'ids' => [$pending->id],
        ])
        ->assertForbidden();

    expect($pending->fresh()->status)->toBe(UserCommission::STATUS_PENDING_APPROVAL);
});
