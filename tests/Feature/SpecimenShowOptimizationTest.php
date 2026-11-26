<?php

use App\Models\Customer;
use App\Models\Cutting;
use App\Models\CuttingCode;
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
use App\Models\WorkOrder;
use App\Models\WorkOrderTask;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

beforeEach(function () {
    $role = Role::create(['slug' => 'admin', 'name' => 'Admin']);
    $viewPermission = Permission::create(['slug' => 'specimens.view', 'name' => 'Ver Muestras']);
    $role->permissions()->attach($viewPermission);

    $this->user = User::factory()->create([
        'role_id' => $role->id,
        'active' => true,
    ]);

    $this->customer = Customer::factory()->create([
        'name' => 'Paciente Prueba Optimizacion',
    ]);

    $this->specimenType = SpecimenType::create(['name' => 'Biopsia']);
    $this->examination = SpecimenTypeExamination::create([
        'specimen_type' => $this->specimenType->id,
        'name' => 'Biopsia Simple',
        'code' => 'BIO',
        'description' => 'Desc',
    ]);
    $this->category = SpecimenCategory::create(['name' => 'Cat', 'quantity' => 1]);
    $this->referrerType = ReferrerType::create(['name' => 'RefType']);
    $this->referrer = Referrer::create([
        'name' => 'Dr. Referente',
        'referrer_type' => $this->referrerType->id,
        'active' => true,
    ]);
    $this->priority = Priority::create([
        'name' => 'Normal',
        'color' => '#3b82f6',
        'order' => 1,
    ]);

    $this->report = SpecimenReport::create([
        'report_code' => 'REP-TEST-001',
        'report_date' => '2026-11-24',
        'macroscopy_html' => '<p>Huge macro text that should not be in show endpoint</p>',
        'microscopy_html' => '<p>Huge micro text that should not be in show endpoint</p>',
        'yjs_macroscopy_state' => 'base64binarylargevectorstate...',
    ]);

    $this->specimen = Specimen::create([
        'sequence_code' => 'BX-OPT-001',
        'customer' => $this->customer->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'report_id' => $this->report->id,
        'status' => 'received',
        'active' => true,
    ]);
});

test('specimen show endpoint returns optimized payload without huge report html or yjs states', function () {
    $code = CuttingCode::create(['code' => 'A', 'color' => '#ffffff']);
    Cutting::create([
        'specimen_id' => $this->specimen->id,
        'code_id' => $code->id,
        'status' => 'processing',
        'responsible_id' => $this->user->id,
        'number_of_cuttings' => 1,
        'description' => 'Corte A',
        'cuttings_description' => '1x1',
        'is_new_cut' => false,
    ]);

    $task = WorkOrderTask::create([
        'name' => 'Inclusión',
        'description' => 'Inclusión en parafina',
        'duration_unit' => 'hours',
        'duration_value' => 2,
    ]);

    WorkOrder::create([
        'specimen_id' => $this->specimen->id,
        'work_order_task_id' => $task->id,
        'status' => 'pending',
        'priority' => 1,
        'created_by_id' => $this->user->id,
    ]);

    $response = $this->actingAs($this->user)
        ->getJson("/specimens/{$this->specimen->id}");

    $response->assertStatus(200);

    $data = $response->json();
    expect($data['sequence_code'])->toBe('BX-OPT-001')
        ->and($data['customer_relation']['name'])->toBe('Paciente Prueba Optimizacion')
        ->and($data['cuttings'])->toHaveCount(1)
        ->and($data['work_orders'])->toHaveCount(1)
        ->and($data['report'])->not()->toBeNull()
        ->and($data['report']['report_code'])->toBe('REP-TEST-001')
        // Verify heavy columns are excluded
        ->and(array_key_exists('macroscopy_html', $data['report']))->toBeFalse()
        ->and(array_key_exists('yjs_macroscopy_state', $data['report']))->toBeFalse();
});
