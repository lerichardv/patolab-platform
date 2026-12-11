<?php

use App\Models\Credit;
use App\Models\Customer;
use App\Models\Invoice;
use App\Models\InvoiceSpecimen;
use App\Models\Permission;
use App\Models\Priority;
use App\Models\Referrer;
use App\Models\ReferrerType;
use App\Models\Role;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Models\UserCommission;
use App\Models\UserCommissionRule;
use App\Services\CommissionService;
use App\Services\ReportPdfService;
use App\Services\SpecimenStatusService;
use Database\Seeders\PayrollSeeder;
use Database\Seeders\PermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->seed(PermissionsSeeder::class);
    $this->seed(PayrollSeeder::class);
});

function createCommissionWorkflowUser(array $slugs, array $attrs = []): User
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
        'user_signature' => 'signatures/dummy.png',
    ], $attrs));
}

function createCommissionSpecimenFixture(string $status = 'microscopic_review', float $invoicedAmount = 2000.00, ?float $paidAmount = null): array
{
    $type = SpecimenType::create([
        'name' => 'Citología / Biopsia '.uniqid(),
        'active' => true,
        'requires_report' => false,
    ]);
    $type->states()->create(['status' => 'microscopic_review', 'step_order' => 1, 'active' => true]);
    $type->states()->create(['status' => 'finalized', 'step_order' => 2, 'active' => true]);

    $exam = SpecimenTypeExamination::create([
        'specimen_type' => $type->id,
        'name' => 'Examen Completo '.uniqid(),
        'price' => $invoicedAmount,
        'active' => true,
    ]);

    $priority = Priority::create(['name' => 'Normal '.uniqid(), 'order' => 1, 'color' => '#111111']);
    $customer = Customer::factory()->create();
    $category = SpecimenCategory::create(['name' => 'Cat '.uniqid(), 'quantity' => 1, 'active' => true]);
    $referrerType = ReferrerType::create(['name' => 'Médico '.uniqid(), 'active' => true]);
    $referrer = Referrer::create(['name' => 'Dr. Ref '.uniqid(), 'referrer_type' => $referrerType->id, 'active' => true]);

    $effectivePaid = $paidAmount ?? $invoicedAmount;
    $isPartialCredit = $effectivePaid < $invoicedAmount;

    $specimen = Specimen::create([
        'sequence_code' => 'COM-'.uniqid(),
        'status' => $status,
        'specimen_type' => $type->id,
        'specimen_type_examination' => $exam->id,
        'customer' => $customer->id,
        'specimen_category' => $category->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
    ]);

    $credit = null;
    if ($isPartialCredit) {
        $credit = Credit::create([
            'customer_id' => $customer->id,
            'specimen_id' => $specimen->id,
            'credit_amount' => $invoicedAmount,
            'amount_paid' => $effectivePaid,
            'amount_remaining' => max(0, $invoicedAmount - $effectivePaid),
            'status' => 'pending',
        ]);
    }

    $invoice = Invoice::create([
        'customer_id' => $customer->id,
        'specimen_id' => $specimen->id,
        'payment_type' => $isPartialCredit ? 'credit' : 'cash',
        'credit_payment_id' => $credit?->id,
        'invoice_type' => 'invoice',
        'total' => $invoicedAmount,
        'total_paid' => $effectivePaid,
        'invoice_file' => 'invoices/test.pdf',
    ]);

    $specimen->update(['invoice' => $invoice->id]);

    InvoiceSpecimen::create([
        'invoice_id' => $invoice->id,
        'specimen_id' => $specimen->id,
        'examination_id' => $exam->id,
        'total' => $invoicedAmount,
        'is_paid' => ! $isPartialCredit,
        'credit_id' => $credit?->id,
    ]);

    return compact('specimen', 'type', 'exam', 'customer', 'invoice', 'credit');
}

test('can finalize specimen without prior approval generating pending_approval commissions and approve afterwards', function () {
    $pdfServiceMock = Mockery::mock(ReportPdfService::class);
    $pdfServiceMock->shouldReceive('generateAndStoreReport')->andReturn('reports/dummy.pdf');
    app()->instance(ReportPdfService::class, $pdfServiceMock);

    $fixture = createCommissionSpecimenFixture('microscopic_review', 2000.00, 1200.00);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];

    $pathologist = createCommissionWorkflowUser(['specimens.view', 'specimens.finalize', 'user_commissions.view_all', 'user_commissions.approve']);
    $specimen->users()->attach($pathologist->id, ['macroscopy_access' => false, 'microscopy_access' => true]);

    UserCommissionRule::create([
        'user_id' => $pathologist->id,
        'specimen_type_id' => $fixture['type']->id,
        'specimen_type_examination_id' => $fixture['exam']->id,
        'participant_role' => 'pathologist',
        'microscopy_commission_enabled' => true,
        'microscopy_calculation_type' => 'percentage',
        'microscopy_commission_value' => 25,
        'microscopy_percentage' => 25,
        'microscopy_split_among_pathologists' => false,
    ]);

    $previewResponse = $this->actingAs($pathologist)
        ->getJson(route('specimens.commissions-preview', $specimen->sequence_code));

    $previewResponse->assertOk()
        ->assertJsonPath('invoiced_amount', 2000)
        ->assertJsonPath('paid_amount', 1200)
        ->assertJsonPath('specimen.commissions_approval_status', 'pending_approval');

    $entries = $previewResponse->json('entries');
    expect($entries)->toHaveCount(1)
        ->and((float) $entries[0]['calculated_comission_amount'])->toBe(300.0); // 25% of 1200 paid, not 2000 invoiced

    // Finalizing directly succeeds without blocking and creates a pending_approval commission
    app(SpecimenStatusService::class)->transition($specimen->fresh(), 'finalized', ['user' => $pathologist]);

    $specimen->refresh();
    expect($specimen->status)->toBe('finalized')
        ->and($specimen->commissions_approved_at)->toBeNull();

    $commission = UserCommission::where('specimen_id', $specimen->id)->firstOrFail();
    expect((float) $commission->paid_base_amount)->toBe(1200.0)
        ->and((float) $commission->specimen_base_amount)->toBe(2000.0)
        ->and((float) $commission->calculated_comission_amount)->toBe(300.0)
        ->and($commission->calculation_type)->toBe('percentage')
        ->and($commission->status)->toBe(UserCommission::STATUS_PENDING_APPROVAL)
        ->and($commission->approved_by)->toBeNull();

    // Approver explicitly approves all commissions on the specimen
    $this->actingAs($pathologist)
        ->postJson(route('specimens.commissions.approve-all', $specimen->sequence_code))
        ->assertOk()
        ->assertJsonPath('success', true);

    $commission->refresh();
    $specimen->refresh();
    expect($commission->status)->toBe(UserCommission::STATUS_APPROVED)
        ->and($commission->approved_by)->toBe($pathologist->id)
        ->and($specimen->commissions_approved_at)->not->toBeNull();
});

test('percentage split among non-exempt pathologists skips exempt users like Dra Ana Urbina and supports mixed rules, collaborators, and positive cytology', function () {
    $fixture = createCommissionSpecimenFixture('microscopic_review', 1500.00, 1000.00);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];

    $admin = createCommissionWorkflowUser(['specimens.finalize', 'user_commission_rules.edit']);
    $pathA = User::factory()->create(['name' => 'Dr. Patologo A', 'active' => true, 'commission_exempt' => false]);
    $pathB = User::factory()->create(['name' => 'Dr. Patologo B', 'active' => true, 'commission_exempt' => false]);
    $exemptPath = User::factory()->create(['name' => 'Dra. Ana Urbina', 'active' => true, 'commission_exempt' => true]);
    $cytotech = User::factory()->create(['name' => 'Lic. Citotecnologa', 'active' => true, 'commission_exempt' => false]);

    $specimen->users()->attach([
        $pathA->id => ['macroscopy_access' => false, 'microscopy_access' => true],
        $pathB->id => ['macroscopy_access' => false, 'microscopy_access' => true],
        $exemptPath->id => ['macroscopy_access' => false, 'microscopy_access' => true],
    ]);
    $specimen->collaborators()->attach($cytotech->id, [
        'macroscopy_access' => true,
        'microscopy_access' => true,
    ]);

    // Pathologist A: mixed rule (L. 100 fixed + 40% split among 2 non-exempt pathologists = 100 + (1000*40%/2) = 300) + positive cytology 10% split (50)
    UserCommissionRule::create([
        'user_id' => $pathA->id,
        'specimen_type_id' => $fixture['type']->id,
        'specimen_type_examination_id' => $fixture['exam']->id,
        'participant_role' => 'pathologist',
        'microscopy_commission_enabled' => true,
        'microscopy_calculation_type' => 'mixed',
        'microscopy_commission_value' => 100,
        'microscopy_percentage' => 40,
        'microscopy_split_among_pathologists' => true,
        'positive_cytology_pathologist_pct' => 10,
        'positive_cytology_split' => true,
    ]);

    // Pathologist B: fixed L. 250
    UserCommissionRule::create([
        'user_id' => $pathB->id,
        'specimen_type_id' => $fixture['type']->id,
        'specimen_type_examination_id' => $fixture['exam']->id,
        'participant_role' => 'pathologist',
        'microscopy_commission_enabled' => true,
        'microscopy_calculation_type' => 'fixed',
        'microscopy_commission_value' => 250,
    ]);

    // Collaborator: mixed (L. 50 fixed + 5% = 100) + positive cytology 8% (= 80)
    UserCommissionRule::create([
        'user_id' => $cytotech->id,
        'specimen_type_id' => $fixture['type']->id,
        'specimen_type_examination_id' => $fixture['exam']->id,
        'participant_role' => 'collaborator',
        'collaborator_commission_enabled' => true,
        'collaborator_calculation_type' => 'mixed',
        'collaborator_fixed_amount' => 50,
        'collaborator_percentage' => 5,
        'positive_cytology_collaborator_pct' => 8,
    ]);

    $preview = app(CommissionService::class)->buildApprovalPreview($specimen->fresh(), true);

    expect($preview['specimen']['non_exempt_pathologists_count'])->toBe(2)
        ->and($preview['is_positive_cytology'])->toBeTrue();

    $entries = collect($preview['entries']);

    $pathAMicro = $entries->first(fn ($e) => $e['user_id'] === $pathA->id && $e['phase'] === 'microscopy');
    $pathACyt = $entries->first(fn ($e) => $e['user_id'] === $pathA->id && $e['phase'] === 'positive_cytology');
    $pathBMicro = $entries->first(fn ($e) => $e['user_id'] === $pathB->id && $e['phase'] === 'microscopy');
    $exemptEntry = $entries->first(fn ($e) => $e['user_id'] === $exemptPath->id);
    $collabMain = $entries->first(fn ($e) => $e['user_id'] === $cytotech->id && $e['phase'] === 'collaborator');
    $collabCyt = $entries->first(fn ($e) => $e['user_id'] === $cytotech->id && $e['phase'] === 'positive_cytology');

    expect($pathAMicro['calculation_type'])->toBe('mixed')
        ->and((int) $pathAMicro['split_divisor'])->toBe(2)
        ->and((float) $pathAMicro['calculated_comission_amount'])->toBe(300.0)
        ->and((float) $pathACyt['calculated_comission_amount'])->toBe(50.0)
        ->and((float) $pathBMicro['calculated_comission_amount'])->toBe(250.0)
        ->and($exemptEntry['is_exempt'])->toBeTrue()
        ->and($exemptEntry['calculation_type'])->toBe('none')
        ->and((float) $exemptEntry['calculated_comission_amount'])->toBe(0.0)
        ->and($collabMain['participant_role'])->toBe('collaborator')
        ->and((float) $collabMain['calculated_comission_amount'])->toBe(100.0)
        ->and((float) $collabCyt['calculated_comission_amount'])->toBe(80.0);

    app(CommissionService::class)->approveForSpecimen($specimen, $preview['entries'], [
        'paid_base_amount' => 1000,
        'invoiced_base_amount' => 1500,
        'is_positive_cytology' => true,
    ], $admin);

    expect($specimen->fresh()->is_positive_cytology)->toBeTrue()
        ->and(UserCommission::where('specimen_id', $specimen->id)->where('user_id', $exemptPath->id)->exists())->toBeFalse()
        ->and(UserCommission::where('specimen_id', $specimen->id)->count())->toBe(5);
});

test('authorized users with user_commission_rules.edit or payroll.manage can edit commissions afterwards and payroll period payment syncs them', function () {
    $fixture = createCommissionSpecimenFixture('finalized', 1000.00, 1000.00);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];

    $payrollManager = createCommissionWorkflowUser(['payroll.view', 'payroll.manage', 'user_commissions.view_all', 'user_commissions.approve']);
    $ruleEditor = createCommissionWorkflowUser(['user_commission_rules.view', 'user_commission_rules.edit', 'user_commissions.view_all']);
    $unauthorized = createCommissionWorkflowUser(['specimens.view']);
    $doctor = User::factory()->create(['active' => true, 'receives_payroll' => true]);

    $commission = UserCommission::create([
        'user_id' => $doctor->id,
        'specimen_id' => $specimen->id,
        'user_commission_rule_id' => null,
        'participant_role' => 'pathologist',
        'phase' => 'microscopy',
        'calculation_type' => 'fixed',
        'fixed_amount' => 150,
        'percentage_value' => 0,
        'split_divisor' => 1,
        'is_positive_cytology' => false,
        'specimen_base_amount' => 1000,
        'paid_base_amount' => 1000,
        'calculated_comission_amount' => 150,
        'user_commission_rule_applied' => [],
        'status' => UserCommission::STATUS_APPROVED,
        'approved_by' => $payrollManager->id,
        'approved_at' => now(),
    ]);

    // Unauthorized user gets 403
    $this->actingAs($unauthorized)
        ->put(route('user-commissions.update', $commission->id), [
            'status' => UserCommission::STATUS_APPROVED,
            'calculation_type' => 'fixed',
            'fixed_amount' => 999,
        ])
        ->assertForbidden();

    // Payroll manager can edit commission calculation to mixed
    $this->actingAs($payrollManager)
        ->put(route('user-commissions.update', $commission->id), [
            'status' => UserCommission::STATUS_APPROVED,
            'participant_role' => 'collaborator',
            'phase' => 'collaborator',
            'calculation_type' => 'mixed',
            'fixed_amount' => 100,
            'percentage_value' => 20,
            'split_divisor' => 2,
            'paid_base_amount' => 1000,
            'is_positive_cytology' => true,
            'notes' => 'Ajuste aprobado por planilla',
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $commission->refresh();
    expect($commission->calculation_type)->toBe('mixed')
        ->and($commission->participant_role)->toBe('collaborator')
        ->and($commission->is_positive_cytology)->toBeTrue()
        ->and((float) $commission->calculated_comission_amount)->toBe(200.0) // 100 + (1000 * 20% / 2)
        ->and($commission->notes)->toBe('Ajuste aprobado por planilla');

    // User with user_commission_rules.edit can also edit full specimen configuration without finalizing again
    $this->actingAs($ruleEditor)
        ->postJson(route('specimens.approve-commissions-and-finalize', $specimen->sequence_code), [
            'finalize' => false,
            'paid_base_amount' => 1000,
            'invoiced_base_amount' => 1000,
            'is_positive_cytology' => false,
            'entries' => [
                [
                    'id' => $commission->id,
                    'user_id' => $doctor->id,
                    'participant_role' => 'pathologist',
                    'phase' => 'microscopy',
                    'calculation_type' => 'fixed',
                    'fixed_amount' => 320,
                    'percentage_value' => 0,
                    'split_divisor' => 1,
                    'paid_base_amount' => 1000,
                    'is_positive_cytology' => false,
                    'notes' => 'Actualizado posteriormente',
                ],
            ],
        ])
        ->assertOk()
        ->assertJsonPath('success', true);

    expect((float) $commission->fresh()->calculated_comission_amount)->toBe(320.0);

    // Payroll userDetails returns enriched commission fields
    $today = now()->format('Y-m-d');
    $this->actingAs($payrollManager)
        ->getJson(route('payroll.summary.details', [
            'user' => $doctor->id,
            'date_from' => $today,
            'date_to' => $today,
        ]))
        ->assertOk()
        ->assertJsonPath('commissions.0.calculated_comission_amount', '320.00')
        ->assertJsonPath('commissions.0.notes', 'Actualizado posteriormente');

    // Cancel commission via user-commissions.update
    $this->actingAs($payrollManager)
        ->put(route('user-commissions.update', $commission->id), [
            'status' => UserCommission::STATUS_CANCELLED,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $commission->refresh();
    expect($commission->status)->toBe(UserCommission::STATUS_CANCELLED)
        ->and($commission->approved_by)->toBeNull()
        ->and($commission->approved_at)->toBeNull();
});

test('save_as_rule creates a commission rule only when none exists and saves granted commissions to user_commissions', function () {
    $pdfServiceMock = Mockery::mock(ReportPdfService::class);
    $pdfServiceMock->shouldReceive('generateAndStoreReport')->andReturn('reports/dummy.pdf');
    app()->instance(ReportPdfService::class, $pdfServiceMock);

    $fixture = createCommissionSpecimenFixture('microscopic_review', 2000.00, 2000.00);
    /** @var Specimen $specimen */
    $specimen = $fixture['specimen'];

    $approver = createCommissionWorkflowUser([
        'specimens.finalize',
        'user_commission_rules.view',
        'user_commission_rules.edit',
        'user_commissions.view_all',
        'user_commissions.approve',
    ]);
    $newPathologist = User::factory()->create(['name' => 'Dra. Sin Regla', 'active' => true, 'user_signature' => 'signatures/a.png']);
    $existingPathologist = User::factory()->create(['name' => 'Dr. Con Regla', 'active' => true, 'user_signature' => 'signatures/b.png']);
    $collaborator = User::factory()->create(['name' => 'Tec. Sin Regla', 'active' => true]);

    $specimen->users()->attach([
        $newPathologist->id => ['macroscopy_access' => false, 'microscopy_access' => true],
        $existingPathologist->id => ['macroscopy_access' => false, 'microscopy_access' => true],
    ]);
    $specimen->collaborators()->attach($collaborator->id, [
        'macroscopy_access' => false,
        'microscopy_access' => true,
    ]);

    $existingRule = UserCommissionRule::create([
        'user_id' => $existingPathologist->id,
        'specimen_type_id' => $fixture['type']->id,
        'specimen_type_examination_id' => $fixture['exam']->id,
        'participant_role' => 'pathologist',
        'microscopy_commission_enabled' => true,
        'microscopy_calculation_type' => 'fixed',
        'microscopy_commission_value' => 250,
        'microscopy_percentage' => 0,
        'microscopy_split_among_pathologists' => false,
    ]);

    $preview = $this->actingAs($approver)
        ->getJson(route('specimens.commissions-preview', $specimen->sequence_code))
        ->assertOk()
        ->assertJsonPath('can_save_rules', true)
        ->json();

    $entries = collect($preview['entries']);
    $newPathRow = $entries->firstWhere('user_id', $newPathologist->id);
    $existingPathRow = $entries->firstWhere('user_id', $existingPathologist->id);
    $collabRow = $entries->firstWhere('user_id', $collaborator->id);

    expect($newPathRow['has_rule'])->toBeFalse()
        ->and($existingPathRow['has_rule'])->toBeTrue()
        ->and($collabRow['has_rule'])->toBeFalse();

    $this->actingAs($approver)
        ->postJson(route('specimens.approve-commissions-and-finalize', $specimen->sequence_code), [
            'finalize' => true,
            'paid_base_amount' => 2000,
            'invoiced_base_amount' => 2000,
            'is_positive_cytology' => false,
            'entries' => [
                [
                    ...$newPathRow,
                    'calculation_type' => 'percentage',
                    'percentage_value' => 30,
                    'fixed_amount' => 0,
                    'split_divisor' => 1,
                    'save_as_rule' => true,
                ],
                [
                    ...$existingPathRow,
                    'calculation_type' => 'percentage',
                    'percentage_value' => 90,
                    'fixed_amount' => 0,
                    'split_divisor' => 1,
                    'save_as_rule' => true, // Should NOT overwrite $existingRule
                ],
                [
                    ...$collabRow,
                    'calculation_type' => 'fixed',
                    'fixed_amount' => 150,
                    'percentage_value' => 0,
                    'split_divisor' => 1,
                    'save_as_rule' => true,
                ],
            ],
        ])
        ->assertOk()
        ->assertJsonPath('specimen.status', 'finalized');

    // Commission granted to pathologist is 30% (L. 600), not full L. 2,000 study payment
    $newPathCommission = UserCommission::where('specimen_id', $specimen->id)
        ->where('user_id', $newPathologist->id)
        ->firstOrFail();
    $collabCommission = UserCommission::where('specimen_id', $specimen->id)
        ->where('user_id', $collaborator->id)
        ->firstOrFail();

    expect((float) $newPathCommission->calculated_comission_amount)->toBe(600.0)
        ->and($newPathCommission->calculation_type)->toBe('percentage')
        ->and((float) $collabCommission->calculated_comission_amount)->toBe(150.0)
        ->and($collabCommission->calculation_type)->toBe('fixed');

    // Granted commissions show up in Comisiones Otorgadas listing
    $grantedResponse = $this->actingAs($approver)
        ->get(route('user-commissions.index'));
    $grantedResponse->assertOk();

    $createdPathRule = UserCommissionRule::where('user_id', $newPathologist->id)
        ->where('specimen_type_id', $fixture['type']->id)
        ->where('specimen_type_examination_id', $fixture['exam']->id)
        ->first();
    $createdCollabRule = UserCommissionRule::where('user_id', $collaborator->id)
        ->where('specimen_type_id', $fixture['type']->id)
        ->where('specimen_type_examination_id', $fixture['exam']->id)
        ->first();

    expect($createdPathRule)->not->toBeNull()
        ->and($createdPathRule->participant_role)->toBe('pathologist')
        ->and($createdPathRule->microscopy_commission_enabled)->toBeTrue()
        ->and($createdPathRule->microscopy_calculation_type)->toBe('percentage')
        ->and((float) $createdPathRule->microscopy_percentage)->toBe(30.0)
        ->and($createdPathRule->microscopy_split_among_pathologists)->toBeFalse()
        ->and($createdCollabRule)->not->toBeNull()
        ->and($createdCollabRule->participant_role)->toBe('collaborator')
        ->and($createdCollabRule->collaborator_commission_enabled)->toBeTrue()
        ->and($createdCollabRule->collaborator_calculation_type)->toBe('fixed')
        ->and((float) $createdCollabRule->collaborator_fixed_amount)->toBe(150.0);

    // Existing rule must NOT be overwritten
    $existingRule->refresh();
    expect(UserCommissionRule::where('user_id', $existingPathologist->id)->count())->toBe(1)
        ->and($existingRule->microscopy_calculation_type)->toBe('fixed')
        ->and((float) $existingRule->microscopy_commission_value)->toBe(250.0);
});
