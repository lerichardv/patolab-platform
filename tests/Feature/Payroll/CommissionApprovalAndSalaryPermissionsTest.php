<?php

use App\Models\Customer;
use App\Models\Department;
use App\Models\Invoice;
use App\Models\InvoiceSpecimen;
use App\Models\Municipality;
use App\Models\PayrollDeductionPreset;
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
use App\Services\PayrollCalculationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;

uses(RefreshDatabase::class);

function makeRoleWithPermissions(string $slug, array $permissionSlugs): User
{
    $role = Role::create([
        'name' => ucfirst($slug),
        'slug' => $slug.'_'.uniqid(),
    ]);

    $ids = [];
    foreach ($permissionSlugs as $permSlug) {
        $perm = Permission::firstOrCreate(
            ['slug' => $permSlug],
            ['name' => $permSlug]
        );
        $ids[] = $perm->id;
    }

    $role->permissions()->sync($ids);

    return User::factory()->create([
        'role_id' => $role->id,
        'active' => true,
        'user_signature' => 'signatures/test.png',
    ]);
}

function makeSpecimenWithParticipants(float $paidAmount = 1000.0): array
{
    $department = Department::firstOrCreate(['code' => '05'], ['name' => 'Cortés']);
    $municipality = Municipality::firstOrCreate(['code' => '0501'], ['department_id' => $department->id, 'name' => 'San Pedro Sula']);
    $customer = Customer::factory()->create(['state' => $department->id, 'city' => $municipality->id, 'active' => true]);
    $type = SpecimenType::create(['name' => 'Biopsia '.uniqid(), 'active' => true]);
    $exam = SpecimenTypeExamination::create([
        'specimen_type' => $type->id,
        'name' => 'Estudio '.uniqid(),
        'code' => 'EX'.random_int(100, 999),
        'price' => $paidAmount,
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

    $specimen = Specimen::create([
        'sequence_code' => 'BX-'.random_int(1000, 9999).'-12-2026',
        'customer' => $customer->id,
        'specimen_type' => $type->id,
        'specimen_type_examination' => $exam->id,
        'specimen_category' => $category->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'report_id' => $report->id,
        'status' => 'microscopic_review',
        'access_token' => 'tok-'.uniqid(),
        'delivery_token' => 'del-'.uniqid(),
    ]);

    $invoice = Invoice::create([
        'customer_id' => $customer->id,
        'specimen_id' => $specimen->id,
        'payment_type' => 'cash',
        'invoice_type' => 'invoice',
        'total' => $paidAmount,
        'total_paid' => $paidAmount,
        'invoice_file' => 'invoices/test.pdf',
    ]);

    $specimen->update(['invoice' => $invoice->id]);

    InvoiceSpecimen::create([
        'invoice_id' => $invoice->id,
        'specimen_id' => $specimen->id,
        'examination_id' => $exam->id,
        'total' => $paidAmount,
        'is_paid' => true,
    ]);

    return compact('specimen', 'type', 'exam');
}

test('commissions-preview returns only own commission without user_commissions.view_all and omits customer amounts', function () {
    $fixture = makeSpecimenWithParticipants(2000.0);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];

    $pathologistA = makeRoleWithPermissions('path_a', ['specimens.finalize']);
    $pathologistB = makeRoleWithPermissions('path_b', ['specimens.finalize']);
    $viewerAll = makeRoleWithPermissions('viewer_all', ['user_commissions.view_all']);

    $specimen->users()->attach([
        $pathologistA->id => ['macroscopy_access' => false, 'microscopy_access' => true],
        $pathologistB->id => ['macroscopy_access' => false, 'microscopy_access' => true],
    ]);

    UserCommission::create([
        'user_id' => $pathologistA->id,
        'specimen_id' => $specimen->id,
        'participant_role' => 'pathologist',
        'phase' => 'microscopy',
        'calculation_type' => 'fixed',
        'fixed_amount' => 300,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'specimen_base_amount' => 2000,
        'paid_base_amount' => 2000,
        'calculated_comission_amount' => 300,
        'status' => UserCommission::STATUS_PENDING_APPROVAL,
    ]);

    UserCommission::create([
        'user_id' => $pathologistB->id,
        'specimen_id' => $specimen->id,
        'participant_role' => 'pathologist',
        'phase' => 'microscopy',
        'calculation_type' => 'fixed',
        'fixed_amount' => 450,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'specimen_base_amount' => 2000,
        'paid_base_amount' => 2000,
        'calculated_comission_amount' => 450,
        'status' => UserCommission::STATUS_APPROVED,
        'approved_by' => $viewerAll->id,
        'approved_at' => now(),
    ]);

    // Pathologist A without view_all sees ONLY their own entry and null customer amounts
    $ownRes = $this->actingAs($pathologistA)
        ->getJson(route('specimens.commissions-preview', $specimen->sequence_code))
        ->assertOk()
        ->assertJsonPath('permissions.can_view_all', false)
        ->assertJsonPath('invoiced_amount', null)
        ->assertJsonPath('paid_amount', null)
        ->assertJsonPath('specimen.commissions_approval_status', 'partially_approved');

    expect($ownRes->json('entries'))->toHaveCount(1)
        ->and($ownRes->json('entries.0.user_id'))->toBe($pathologistA->id)
        ->and((float) $ownRes->json('entries.0.calculated_comission_amount'))->toBe(300.0);

    // User with user_commissions.view_all sees both entries
    $allRes = $this->actingAs($viewerAll)
        ->getJson(route('specimens.commissions-preview', $specimen->sequence_code))
        ->assertOk()
        ->assertJsonPath('permissions.can_view_all', true);

    expect($allRes->json('entries'))->toHaveCount(2);
});

test('user without user_commissions.view_all only sees their own commissions on user-commissions index', function () {
    $fixture = makeSpecimenWithParticipants(1000.0);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];

    $userA = makeRoleWithPermissions('own_viewer', ['user_commission_rules.view']);
    $userB = makeRoleWithPermissions('other_user', ['user_commission_rules.view']);

    UserCommission::create([
        'user_id' => $userA->id,
        'specimen_id' => $specimen->id,
        'participant_role' => 'pathologist',
        'phase' => 'microscopy',
        'calculation_type' => 'fixed',
        'fixed_amount' => 200,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'specimen_base_amount' => 1000,
        'paid_base_amount' => 1000,
        'calculated_comission_amount' => 200,
        'status' => UserCommission::STATUS_PENDING_APPROVAL,
    ]);

    UserCommission::create([
        'user_id' => $userB->id,
        'specimen_id' => $specimen->id,
        'participant_role' => 'collaborator',
        'phase' => 'collaborator',
        'calculation_type' => 'fixed',
        'fixed_amount' => 500,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'specimen_base_amount' => 1000,
        'paid_base_amount' => 1000,
        'calculated_comission_amount' => 500,
        'status' => UserCommission::STATUS_PENDING_APPROVAL,
    ]);

    $this->actingAs($userA)
        ->get(route('user-commissions.index', ['user_id' => $userB->id]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('user-commissions/index')
            ->where('canViewAllCommissions', false)
            ->has('commissions.data', 1)
            ->where('commissions.data.0.user_id', $userA->id)
            ->missing('summaryTotals')
        );

    $this->actingAs($userA)
        ->getJson(route('user-commissions.summary', ['user_id' => $userB->id]))
        ->assertOk()
        ->assertJsonPath('pending_approval_total', 200)
        ->assertJsonPath('pending_approval_count', 1)
        ->assertJsonPath('total_records', 1);
});

test('creating commissions on unconfigured specimen leaves them pending_approval and only user_commissions.approve can approve individually or all', function () {
    $fixture = makeSpecimenWithParticipants(1000.0);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];

    $creator = makeRoleWithPermissions('creator', ['user_commission_rules.create', 'user_commission_rules.edit', 'user_commissions.view_all']);
    $approver = makeRoleWithPermissions('approver', ['user_commissions.view_all', 'user_commissions.approve']);
    $docA = User::factory()->create(['active' => true]);
    $docB = User::factory()->create(['active' => true]);

    // Preview shows has_configured_commissions = false
    $this->actingAs($creator)
        ->getJson(route('specimens.commissions-preview', $specimen->sequence_code))
        ->assertOk()
        ->assertJsonPath('has_configured_commissions', false)
        ->assertJsonPath('permissions.can_create', true)
        ->assertJsonPath('permissions.can_approve', false);

    // Creator can create commissions directly (saved as pending_approval, NOT approved)
    $this->actingAs($creator)
        ->postJson(route('specimens.approve-commissions-and-finalize', $specimen->sequence_code), [
            'finalize' => false,
            'approve_all' => false,
            'entries' => [
                [
                    'user_id' => $docA->id,
                    'participant_role' => 'pathologist',
                    'phase' => 'microscopy',
                    'calculation_type' => 'fixed',
                    'fixed_amount' => 250,
                    'percentage_value' => 0,
                    'split_divisor' => 1,
                ],
                [
                    'user_id' => $docB->id,
                    'participant_role' => 'collaborator',
                    'phase' => 'collaborator',
                    'calculation_type' => 'fixed',
                    'fixed_amount' => 100,
                    'percentage_value' => 0,
                    'split_divisor' => 1,
                ],
            ],
        ])
        ->assertOk()
        ->assertJsonPath('success', true);

    $commA = UserCommission::where('specimen_id', $specimen->id)->where('user_id', $docA->id)->firstOrFail();
    $commB = UserCommission::where('specimen_id', $specimen->id)->where('user_id', $docB->id)->firstOrFail();

    expect($commA->status)->toBe(UserCommission::STATUS_PENDING_APPROVAL)
        ->and($commB->status)->toBe(UserCommission::STATUS_PENDING_APPROVAL)
        ->and($specimen->fresh()->commissions_approved_at)->toBeNull();

    // Creator without user_commissions.approve gets 403 on single approve and approve-all
    $this->actingAs($creator)
        ->postJson(route('user-commissions.approve', $commA->id))
        ->assertForbidden();

    $this->actingAs($creator)
        ->postJson(route('specimens.commissions.approve-all', $specimen->sequence_code))
        ->assertForbidden();

    // Editing a pending_approval commission must NOT auto-approve it and creator cannot set status to approved
    $this->actingAs($creator)
        ->put(route('user-commissions.update', $commA->id), [
            'status' => UserCommission::STATUS_PENDING_APPROVAL,
            'calculation_type' => 'fixed',
            'fixed_amount' => 275,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    expect($commA->fresh()->status)->toBe(UserCommission::STATUS_PENDING_APPROVAL)
        ->and((float) $commA->fresh()->calculated_comission_amount)->toBe(275.0);

    $this->actingAs($creator)
        ->put(route('user-commissions.update', $commA->id), [
            'status' => UserCommission::STATUS_APPROVED,
        ])
        ->assertForbidden();

    // PayrollCalculationService excludes pending_approval commissions
    $today = now()->toDateString();
    $summaryBefore = app(PayrollCalculationService::class)->calculateSummary($today, $today, ['user_id' => $docA->id]);
    expect((float) ($summaryBefore['rows'][0]['commissions_amount'] ?? 0))->toBe(0.0);

    // Approver approves row A individually -> specimen becomes partially_approved
    $this->actingAs($approver)
        ->postJson(route('user-commissions.approve', $commA->id))
        ->assertOk()
        ->assertJsonPath('success', true);

    expect($commA->fresh()->status)->toBe(UserCommission::STATUS_APPROVED)
        ->and($commA->fresh()->approved_by)->toBe($approver->id)
        ->and($specimen->fresh()->commissions_approved_at)->toBeNull();

    // Now PayrollCalculationService includes approved commission A
    $summaryAfterA = app(PayrollCalculationService::class)->calculateSummary($today, $today, ['user_id' => $docA->id]);
    expect((float) ($summaryAfterA['rows'][0]['commissions_amount'] ?? 0))->toBe(275.0);

    // Approver approves remaining via approve-all -> specimen becomes fully approved
    $this->actingAs($approver)
        ->postJson(route('specimens.commissions.approve-all', $specimen->sequence_code))
        ->assertOk()
        ->assertJsonPath('success', true)
        ->assertJsonPath('preview.specimen.commissions_approval_status', 'approved');

    expect($commB->fresh()->status)->toBe(UserCommission::STATUS_APPROVED)
        ->and($specimen->fresh()->commissions_approved_at)->not->toBeNull();
});

test('approving a specimen with zero-amount entries marks preview entries as approved in Step 2', function () {
    $fixture = makeSpecimenWithParticipants(1000.0);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];

    $approver = makeRoleWithPermissions('zero_approver', [
        'user_commissions.view_all',
        'user_commissions.approve',
        'user_commission_rules.edit',
    ]);
    $collaborator = User::factory()->create(['active' => true]);

    $specimen->collaborators()->attach($collaborator->id, [
        'macroscopy_access' => false,
        'microscopy_access' => true,
    ]);

    $this->actingAs($approver)
        ->postJson(route('specimens.commissions.approve-all', $specimen->sequence_code), [
            'entries' => [
                [
                    'user_id' => $collaborator->id,
                    'participant_role' => 'collaborator',
                    'phase' => 'collaborator',
                    'calculation_type' => 'none',
                    'fixed_amount' => 0,
                    'percentage_value' => 0,
                    'split_divisor' => 1,
                ],
            ],
        ])
        ->assertOk()
        ->assertJsonPath('preview.specimen.commissions_approval_status', 'approved')
        ->assertJsonPath('preview.entries.0.status', UserCommission::STATUS_APPROVED)
        ->assertJsonPath('preview.entries.0.approved_by_name', $approver->name);

    // Subsequent Step 2 preview fetch also reports the zero-amount entry as approved
    $this->actingAs($approver)
        ->getJson(route('specimens.commissions-preview', $specimen->sequence_code))
        ->assertOk()
        ->assertJsonPath('specimen.commissions_approval_status', 'approved')
        ->assertJsonPath('entries.0.status', UserCommission::STATUS_APPROVED);
});

test('users.view_salaries permission protects salary visibility and prevents salary overwrite on user update', function () {
    $userManagerNoSalary = makeRoleWithPermissions('user_mgr_no_salary', ['users.view', 'users.edit']);
    $salaryManager = makeRoleWithPermissions('salary_mgr', ['users.view', 'users.edit', 'users.view_salaries']);

    $target = User::factory()->create([
        'name' => 'Empleado Confidencial',
        'active' => true,
        'receives_payroll' => true,
        'monthly_salary' => 24000.00,
        'hourly_rate' => 100.0000,
    ]);

    // Default model serialization hides monthly_salary and hourly_rate
    $serialized = $target->toArray();
    expect($serialized)->not->toHaveKey('monthly_salary')
        ->and($serialized)->not->toHaveKey('hourly_rate');

    // Manager WITHOUT users.view_salaries does not receive salary fields in Inertia props
    $this->actingAs($userManagerNoSalary)
        ->get(route('users.index', ['search' => 'Empleado Confidencial']))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('users/index')
            ->where('canViewSalaries', false)
            ->has('users.data', 1)
            ->missing('users.data.0.monthly_salary')
            ->missing('users.data.0.hourly_rate')
            ->missing('users.data.0.receives_payroll')
        );

    // Updating the user without users.view_salaries preserves existing salary even if request tampers with salary fields
    $this->actingAs($userManagerNoSalary)
        ->put(route('users.update', $target->id), [
            'name' => 'Empleado Actualizado',
            'email' => $target->email,
            'receives_payroll' => false,
            'monthly_salary' => 1.00,
            'hourly_rate' => 1.00,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $target->refresh();
    expect($target->name)->toBe('Empleado Actualizado')
        ->and((bool) $target->receives_payroll)->toBeTrue()
        ->and((float) $target->monthly_salary)->toBe(24000.0)
        ->and((float) $target->hourly_rate)->toBe(100.0);

    // Manager WITH users.view_salaries DOES see and update salary fields
    $this->actingAs($salaryManager)
        ->get(route('users.index', ['search' => 'Empleado Actualizado']))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('users/index')
            ->where('canViewSalaries', true)
            ->where('users.data.0.monthly_salary', '24000.00')
        );

    $this->actingAs($salaryManager)
        ->put(route('users.update', $target->id), [
            'name' => 'Empleado Actualizado',
            'email' => $target->email,
            'receives_payroll' => true,
            'monthly_salary' => 28000.00,
            'hourly_rate' => 116.6667,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    expect((float) $target->fresh()->monthly_salary)->toBe(28000.0);
});

test('user profile deduction validation only validates the active calculation field', function () {
    $salaryManager = makeRoleWithPermissions('deduction_mgr', ['users.view', 'users.edit', 'users.view_salaries']);

    $target = User::factory()->create([
        'name' => 'Empleado Deducciones',
        'active' => true,
        'receives_payroll' => true,
        'monthly_salary' => 30000.00,
    ]);

    $preset = PayrollDeductionPreset::create([
        'name' => 'IHSS Estándar',
        'type' => 'ihss',
        'calculation_type' => 'fixed',
        'default_amount' => 595.16,
        'percentage' => null,
        'active' => true,
    ]);

    // Percentage mode: stale/zero installment_amount must NOT fail validation
    $this->actingAs($salaryManager)
        ->put(route('users.update', $target->id), [
            'name' => $target->name,
            'email' => $target->email,
            'receives_payroll' => true,
            'monthly_salary' => 30000.00,
            'deductions' => [
                [
                    'preset_id' => $preset->id,
                    'name' => 'IHSS Porcentaje',
                    'calculation_type' => 'percentage',
                    'installment_amount' => '0',
                    'percentage' => '3.5',
                    'status' => 'active',
                ],
            ],
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $savedPct = $target->profileDeductions()->firstOrFail();
    expect($savedPct->calculation_type)->toBe('percentage')
        ->and((float) $savedPct->percentage)->toBe(3.5)
        ->and((float) $savedPct->installment_amount)->toBe(525.0);

    // Fixed mode: stale/zero percentage must NOT fail validation
    $this->actingAs($salaryManager)
        ->put(route('users.update', $target->id), [
            'name' => $target->name,
            'email' => $target->email,
            'receives_payroll' => true,
            'monthly_salary' => 30000.00,
            'deductions' => [
                [
                    'id' => $savedPct->id,
                    'preset_id' => $preset->id,
                    'name' => 'IHSS Fijo',
                    'calculation_type' => 'fixed',
                    'installment_amount' => '595.16',
                    'percentage' => '0',
                    'status' => 'active',
                ],
            ],
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $savedFixed = $target->profileDeductions()->firstOrFail();
    expect($savedFixed->calculation_type)->toBe('fixed')
        ->and((float) $savedFixed->installment_amount)->toBe(595.16)
        ->and($savedFixed->percentage)->toBeNull();
});

test('user-commissions unconfigured tab lists finalized specimens without commissions ordered by finalized_at desc and respects filters', function () {
    $admin = makeRoleWithPermissions('comm_admin_tab', [
        'user_commissions.view_all',
        'user_commission_rules.create',
        'user_commission_rules.edit',
        'user_commissions.approve',
    ]);
    $pathA = User::factory()->create(['name' => 'Dra. Patricia Alpha', 'active' => true]);
    $collabB = User::factory()->create(['name' => 'Lic. Bruno Beta', 'active' => true]);

    $fixOlder = makeSpecimenWithParticipants(1200.0);
    /** @var Specimen $specOlder */
    $specOlder = $fixOlder['specimen'];
    $specOlder->update([
        'status' => 'finalized',
        'finalized_at' => '2026-12-03 10:00:00',
        'commissions_configured_at' => null,
    ]);
    $specOlder->users()->attach($pathA->id, ['macroscopy_access' => false, 'microscopy_access' => true]);

    $fixNewer = makeSpecimenWithParticipants(1500.0);
    /** @var Specimen $specNewer */
    $specNewer = $fixNewer['specimen'];
    $specNewer->update([
        'status' => 'delivered',
        'finalized_at' => '2026-12-09 16:30:00',
        'commissions_configured_at' => null,
    ]);
    $specNewer->collaborators()->attach($collabB->id, ['macroscopy_access' => false, 'microscopy_access' => true]);

    // Already configured specimen -> must NOT appear in unconfigured tab
    $fixConfigured = makeSpecimenWithParticipants(900.0);
    /** @var Specimen $specConfigured */
    $specConfigured = $fixConfigured['specimen'];
    $specConfigured->update([
        'status' => 'finalized',
        'finalized_at' => '2026-12-10 09:00:00',
        'commissions_configured_at' => now(),
    ]);

    // Default unconfigured tab in date range returns newer first, older second, excluding configured
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'tab' => 'unconfigured',
            'date_from' => '2026-12-01',
            'date_to' => '2026-12-15',
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('user-commissions/index')
            ->where('filters.tab', 'unconfigured')
            ->where('canCreateCommissions', true)
            ->has('unconfiguredSpecimens.data', 2)
            ->where('unconfiguredSpecimens.data.0.id', $specNewer->id)
            ->where('unconfiguredSpecimens.data.1.id', $specOlder->id)
        );

    // Filter by user_id & participant_role=collaborator returns only specNewer
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'tab' => 'unconfigured',
            'date_from' => '2026-12-01',
            'date_to' => '2026-12-15',
            'user_id' => $collabB->id,
            'participant_role' => 'collaborator',
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->has('unconfiguredSpecimens.data', 1)
            ->where('unconfiguredSpecimens.data.0.id', $specNewer->id)
        );

    // Filter by search (sequence_code) returns only matching specimen
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'tab' => 'unconfigured',
            'date_from' => '2026-12-01',
            'date_to' => '2026-12-15',
            'search' => $specOlder->sequence_code,
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->has('unconfiguredSpecimens.data', 1)
            ->where('unconfiguredSpecimens.data.0.id', $specOlder->id)
        );
});

test('user-commissions index supports server pagination per_page, active-tab-only payloads, and tabCounts', function () {
    $admin = makeRoleWithPermissions('comm_admin_paginated', [
        'user_commissions.view_all',
        'user_commission_rules.create',
    ]);
    $collaborators = User::factory()->count(18)->create(['active' => true]);

    $fixture = makeSpecimenWithParticipants(1000.0);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];
    $specimen->update([
        'status' => 'finalized',
        'finalized_at' => now(),
        'commissions_configured_at' => now(),
    ]);

    foreach ($collaborators as $i => $collaborator) {
        UserCommission::create([
            'user_id' => $collaborator->id,
            'specimen_id' => $specimen->id,
            'participant_role' => 'collaborator',
            'phase' => 'microscopy',
            'calculation_type' => 'fixed',
            'fixed_amount' => 100 + $i,
            'percentage_value' => 0,
            'split_divisor' => 1,
            'specimen_base_amount' => 1000,
            'paid_base_amount' => 1000,
            'calculated_comission_amount' => 100 + $i,
            'status' => UserCommission::STATUS_PENDING_APPROVAL,
        ]);
    }

    // Create 2 finalized specimens without commissions configured
    for ($j = 0; $j < 2; $j++) {
        $unconfFix = makeSpecimenWithParticipants(500.0);
        $unconfFix['specimen']->update([
            'status' => 'finalized',
            'finalized_at' => now(),
            'commissions_configured_at' => null,
        ]);
    }

    // Default per_page = 15 on commissions tab; unconfiguredSpecimens is null on commissions tab
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'date_from' => now()->toDateString(),
            'date_to' => now()->toDateString(),
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('filters.per_page', 15)
            ->where('tabCounts.commissions', 18)
            ->where('tabCounts.unconfigured', 2)
            ->where('unconfiguredSpecimens', null)
            ->has('commissions.data', 15)
            ->where('commissions.total', 18)
        );

    // Selecting per_page = 25 returns all 18 rows on page 1
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'per_page' => 25,
            'date_from' => now()->toDateString(),
            'date_to' => now()->toDateString(),
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('filters.per_page', 25)
            ->has('commissions.data', 18)
        );

    // Invalid per_page falls back to 15
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'per_page' => 999,
            'date_from' => now()->toDateString(),
            'date_to' => now()->toDateString(),
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('filters.per_page', 15)
            ->has('commissions.data', 15)
        );

    // Switching to unconfigured tab omits commissions payload and paginates unconfiguredSpecimens
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'tab' => 'unconfigured',
            'per_page' => 25,
            'date_from' => now()->toDateString(),
            'date_to' => now()->toDateString(),
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('commissions', null)
            ->where('tabCounts.commissions', 18)
            ->where('tabCounts.unconfigured', 2)
            ->has('unconfiguredSpecimens.data', 2)
        );
});

test('user-commissions server search matches patient name, collaborator name, and specimen sequence code', function () {
    $admin = makeRoleWithPermissions('comm_admin_search', [
        'user_commissions.view_all',
    ]);
    $collabAlpha = User::factory()->create(['name' => 'Dr. Alpha Busqueda', 'active' => true]);
    $collabBeta = User::factory()->create(['name' => 'Dra. Beta Otra', 'active' => true]);

    $fixOne = makeSpecimenWithParticipants(1000.0);
    /** @var Specimen $specOne */
    $specOne = $fixOne['specimen'];
    $specOne->update([
        'sequence_code' => 'BX-9011-12-2026',
        'status' => 'finalized',
        'finalized_at' => now(),
        'commissions_configured_at' => now(),
    ]);
    Customer::whereKey($specOne->customer)->update(['name' => 'Paciente Estelar Único']);

    $fixTwo = makeSpecimenWithParticipants(1200.0);
    /** @var Specimen $specTwo */
    $specTwo = $fixTwo['specimen'];
    $specTwo->update([
        'sequence_code' => 'CX-9022-12-2026',
        'status' => 'finalized',
        'finalized_at' => now(),
        'commissions_configured_at' => now(),
    ]);
    Customer::whereKey($specTwo->customer)->update(['name' => 'Paciente Secundario']);

    $commOne = UserCommission::create([
        'user_id' => $collabAlpha->id,
        'specimen_id' => $specOne->id,
        'participant_role' => 'pathologist',
        'phase' => 'microscopy',
        'calculation_type' => 'fixed',
        'fixed_amount' => 250,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'specimen_base_amount' => 1000,
        'paid_base_amount' => 1000,
        'calculated_comission_amount' => 250,
        'status' => UserCommission::STATUS_APPROVED,
        'approved_by' => $admin->id,
        'approved_at' => now(),
    ]);

    UserCommission::create([
        'user_id' => $collabBeta->id,
        'specimen_id' => $specTwo->id,
        'participant_role' => 'collaborator',
        'phase' => 'microscopy',
        'calculation_type' => 'fixed',
        'fixed_amount' => 180,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'specimen_base_amount' => 1200,
        'paid_base_amount' => 1200,
        'calculated_comission_amount' => 180,
        'status' => UserCommission::STATUS_PENDING_APPROVAL,
    ]);

    // Search by patient name matches commOne only
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'search' => 'Estelar',
            'date_from' => now()->toDateString(),
            'date_to' => now()->toDateString(),
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->has('commissions.data', 1)
            ->where('commissions.data.0.id', $commOne->id)
            ->where('tabCounts.commissions', 1)
        );

    // Search by specimen code matches specTwo only
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'search' => 'CX-9022',
            'date_from' => now()->toDateString(),
            'date_to' => now()->toDateString(),
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->has('commissions.data', 1)
            ->where('commissions.data.0.specimen.sequence_code', 'CX-9022-12-2026')
        );

    // Search by collaborator name matches commOne only
    $this->actingAs($admin)
        ->get(route('user-commissions.index', [
            'search' => 'Alpha Busqueda',
            'date_from' => now()->toDateString(),
            'date_to' => now()->toDateString(),
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->has('commissions.data', 1)
            ->where('commissions.data.0.id', $commOne->id)
        );
});

test('user-commissions summary endpoint calculates KPI totals accurately across filters and permissions', function () {
    $admin = makeRoleWithPermissions('comm_admin_summary', [
        'user_commissions.view_all',
    ]);
    $pathologist = makeRoleWithPermissions('comm_path_summary', [
        'user_commission_rules.view',
    ]);
    $collaborator = User::factory()->create(['name' => 'Lic. Resumen Test', 'active' => true]);

    $fixOne = makeSpecimenWithParticipants(1000.0);
    /** @var Specimen $specOne */
    $specOne = $fixOne['specimen'];
    Customer::whereKey($specOne->customer)->update(['name' => 'Paciente Resumen Uno']);

    $fixTwo = makeSpecimenWithParticipants(2000.0);
    /** @var Specimen $specTwo */
    $specTwo = $fixTwo['specimen'];
    Customer::whereKey($specTwo->customer)->update(['name' => 'Paciente Resumen Dos']);

    // Approved for pathologist (300)
    UserCommission::create([
        'user_id' => $pathologist->id,
        'specimen_id' => $specOne->id,
        'participant_role' => 'pathologist',
        'phase' => 'microscopy',
        'calculation_type' => 'fixed',
        'fixed_amount' => 300,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'specimen_base_amount' => 1000,
        'paid_base_amount' => 1000,
        'calculated_comission_amount' => 300,
        'status' => UserCommission::STATUS_APPROVED,
        'is_positive_cytology' => true,
        'approved_by' => $admin->id,
        'approved_at' => now(),
    ]);

    // Pending approval for collaborator (150)
    UserCommission::create([
        'user_id' => $collaborator->id,
        'specimen_id' => $specTwo->id,
        'participant_role' => 'collaborator',
        'phase' => 'microscopy',
        'calculation_type' => 'percentage',
        'fixed_amount' => 0,
        'percentage_value' => 7.5,
        'split_divisor' => 1,
        'specimen_base_amount' => 2000,
        'paid_base_amount' => 2000,
        'calculated_comission_amount' => 150,
        'status' => UserCommission::STATUS_PENDING_APPROVAL,
        'is_positive_cytology' => false,
    ]);

    // Cancelled for collaborator (500) -> excluded from total_valid_amount, counted in cancelled_count
    UserCommission::create([
        'user_id' => $collaborator->id,
        'specimen_id' => $specOne->id,
        'participant_role' => 'collaborator',
        'phase' => 'macroscopy',
        'calculation_type' => 'fixed',
        'fixed_amount' => 500,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'specimen_base_amount' => 1000,
        'paid_base_amount' => 1000,
        'calculated_comission_amount' => 500,
        'status' => UserCommission::STATUS_CANCELLED,
    ]);

    $today = now()->toDateString();

    // Admin with view_all sees combined KPI breakdown
    $this->actingAs($admin)
        ->getJson(route('user-commissions.summary', [
            'date_from' => $today,
            'date_to' => $today,
        ]))
        ->assertOk()
        ->assertJson([
            'pending_approval_count' => 1,
            'pending_approval_total' => 150,
            'approved_count' => 1,
            'approved_total' => 300,
            'cancelled_count' => 1,
            'total_valid_amount' => 450,
            'positive_cytology_count' => 1,
            'total_records' => 3,
        ]);

    // Filtered by search (patient name "Resumen Uno") matches approved + cancelled on specOne
    $this->actingAs($admin)
        ->getJson(route('user-commissions.summary', [
            'search' => 'Resumen Uno',
            'date_from' => $today,
            'date_to' => $today,
        ]))
        ->assertOk()
        ->assertJson([
            'pending_approval_count' => 0,
            'pending_approval_total' => 0,
            'approved_count' => 1,
            'approved_total' => 300,
            'cancelled_count' => 1,
            'total_valid_amount' => 300,
            'total_records' => 2,
        ]);

    // Pathologist without view_all only sees their own totals even if passing user_id
    $this->actingAs($pathologist)
        ->getJson(route('user-commissions.summary', [
            'user_id' => $collaborator->id,
            'date_from' => $today,
            'date_to' => $today,
        ]))
        ->assertOk()
        ->assertJson([
            'pending_approval_count' => 0,
            'pending_approval_total' => 0,
            'approved_count' => 1,
            'approved_total' => 300,
            'cancelled_count' => 0,
            'total_valid_amount' => 300,
            'total_records' => 1,
        ]);
});
