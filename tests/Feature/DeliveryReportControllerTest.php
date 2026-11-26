<?php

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
use App\Models\SpecimenExamination;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;

uses(RefreshDatabase::class);

beforeEach(function () {
    $role = Role::create(['slug' => 'pathologist', 'name' => 'Patólogo']);
    $viewPermission = Permission::create(['slug' => 'reports.delivery.view', 'name' => 'Ver Reporte de Entrega']);
    $role->permissions()->attach($viewPermission);

    $this->user = User::factory()->create([
        'name' => 'Dr. Jane Doe',
        'role_id' => $role->id,
        'active' => true,
    ]);

    $this->customer = Customer::factory()->create();
    $this->specimenType = SpecimenType::create(['name' => 'Biopsia']);
    $this->examination = SpecimenTypeExamination::create([
        'specimen_type' => $this->specimenType->id,
        'name' => 'Análisis',
        'code' => 'AN',
        'description' => 'Desc',
        'active' => true,
    ]);
    $this->category = SpecimenCategory::create(['name' => 'Cat', 'quantity' => 1]);

    $this->referrerType = ReferrerType::create(['name' => 'RefType']);
    $this->referrer = Referrer::create([
        'name' => 'Ref',
        'referrer_type' => $this->referrerType->id,
        'active' => true,
    ]);

    $this->priority = Priority::create([
        'name' => 'Baja',
        'color' => '#10b981',
        'order' => 3,
        'active' => true,
    ]);

    $this->specimen = Specimen::create([
        'sequence_code' => 'BIO-0001-2026',
        'customer' => $this->customer->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'anatomic_site' => 'Estómago',
        'diagnosis' => 'Gastritis',
        'status' => 'received',
    ]);

    $this->specimen->users()->attach($this->user->id, [
        'macroscopy_access' => true,
        'microscopy_access' => true,
    ]);
});

test('authenticated user with permission can view delivery report and assigned pathologists are loaded', function () {
    $response = $this->actingAs($this->user)->get('/reports/delivery');

    $response->assertStatus(200);
    $response->assertInertia(fn (Assert $page) => $page
        ->component('reports/delivery/index')
        ->has('specimens.data', 1)
        ->has('pathologists', 1)
        ->where('specimens.data.0.id', $this->specimen->id)
        ->where('specimens.data.0.users.0.id', $this->user->id)
        ->where('specimens.data.0.users.0.name', 'Dr. Jane Doe')
    );
});

test('delivery report can filter specimens by assigned pathologist', function () {
    $otherPathologist = User::factory()->create([
        'name' => 'Dr. John Smith',
        'role_id' => $this->user->role_id,
        'active' => true,
    ]);

    $otherSpecimen = Specimen::create([
        'sequence_code' => 'BIO-0002-2026',
        'customer' => $this->customer->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'anatomic_site' => 'Piel',
        'diagnosis' => 'Nevus',
        'status' => 'received',
    ]);
    $otherSpecimen->users()->attach($otherPathologist->id);

    // Filter by $this->user only
    $response = $this->actingAs($this->user)->get(route('reports.delivery.index', [
        'pathologist_id' => [$this->user->id],
    ]));

    $response->assertStatus(200);
    $response->assertInertia(fn (Assert $page) => $page
        ->component('reports/delivery/index')
        ->has('specimens.data', 1)
        ->where('specimens.data.0.id', $this->specimen->id)
    );

    // Filter by $otherPathologist only
    $responseOther = $this->actingAs($this->user)->get(route('reports.delivery.index', [
        'pathologist_id' => [$otherPathologist->id],
    ]));

    $responseOther->assertStatus(200);
    $responseOther->assertInertia(fn (Assert $page) => $page
        ->component('reports/delivery/index')
        ->has('specimens.data', 1)
        ->where('specimens.data.0.id', $otherSpecimen->id)
    );
});

test('authenticated user can export delivery report with pathologists column to excel', function () {
    $response = $this->actingAs($this->user)->get(route('reports.delivery.export', [
        'pathologist_id' => [$this->user->id],
    ]));

    $response->assertStatus(200);
    $contentDisposition = $response->headers->get('Content-Disposition');
    expect($contentDisposition)->toStartWith('attachment; filename=');
    expect($contentDisposition)->toContain('hoja_de_entrega_muestras_');
    expect($contentDisposition)->toEndWith('.xlsx');
});

test('delivery report returns examination_items with quantities and names', function () {
    $exam2 = SpecimenTypeExamination::create([
        'specimen_type' => $this->specimenType->id,
        'name' => 'Inmunohistoquímica',
        'code' => 'IHQ',
        'active' => true,
    ]);

    SpecimenExamination::create([
        'specimen_id' => $this->specimen->id,
        'examination_id' => $this->examination->id,
    ]);
    SpecimenExamination::create([
        'specimen_id' => $this->specimen->id,
        'examination_id' => $exam2->id,
    ]);

    $invoice = Invoice::create([
        'customer_id' => $this->customer->id,
        'specimen_id' => $this->specimen->id,
        'invoice_number' => '00001001',
        'invoice_prefix' => '000-001-01-',
        'full_invoice_number' => '000-001-01-00001001',
        'cai' => 'CAI-TEST',
        'invoice_type' => 'active',
        'payment_type' => 'cash',
        'is_group' => false,
        'total' => 1500,
        'total_paid' => 1500,
        'isv_15' => 0,
        'discount' => 0,
        'invoice_file' => '',
        'created_by_id' => $this->user->id,
    ]);

    InvoiceSpecimen::create([
        'invoice_id' => $invoice->id,
        'specimen_id' => $this->specimen->id,
        'examination_id' => $this->examination->id,
        'quantity' => 1,
    ]);
    InvoiceSpecimen::create([
        'invoice_id' => $invoice->id,
        'specimen_id' => $this->specimen->id,
        'examination_id' => $exam2->id,
        'quantity' => 3,
    ]);

    $response = $this->actingAs($this->user)->get('/reports/delivery');

    $response->assertStatus(200);
    $response->assertInertia(fn (Assert $page) => $page
        ->component('reports/delivery/index')
        ->has('specimens.data', 1)
        ->where('specimens.data.0.examination_items.0.name', 'Análisis')
        ->where('specimens.data.0.examination_items.0.quantity', 1)
        ->where('specimens.data.0.examination_items.1.name', 'Inmunohistoquímica')
        ->where('specimens.data.0.examination_items.1.quantity', 3)
    );
});

test('delivery report filters specimens using SpecimenExamination relationship', function () {
    $exam2 = SpecimenTypeExamination::create([
        'specimen_type' => $this->specimenType->id,
        'name' => 'Citología Especial',
        'code' => 'CE',
        'active' => true,
    ]);

    $specimenWithoutLegacyCol = Specimen::create([
        'sequence_code' => 'BIO-9999-2026',
        'customer' => $this->customer->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => null,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'anatomic_site' => 'Cuello',
        'diagnosis' => 'Normal',
        'status' => 'received',
    ]);

    SpecimenExamination::create([
        'specimen_id' => $specimenWithoutLegacyCol->id,
        'examination_id' => $exam2->id,
    ]);

    // Filter by $exam2 only
    $response = $this->actingAs($this->user)->get(route('reports.delivery.index', [
        'examination_id' => [$exam2->id],
    ]));

    $response->assertStatus(200);
    $response->assertInertia(fn (Assert $page) => $page
        ->component('reports/delivery/index')
        ->has('specimens.data', 1)
        ->where('specimens.data.0.id', $specimenWithoutLegacyCol->id)
    );
});

test('delivery report shows matching expected dates when specimen is rescheduled in specimen balance', function () {
    Carbon::setTestNow('2026-09-09 15:18:00');

    $balancePermission = Permission::firstOrCreate(
        ['slug' => 'specimens_balance.manage'],
        ['name' => 'Gestionar Balance']
    );
    $this->user->role->permissions()->syncWithoutDetaching([$balancePermission->id]);

    $specimen = Specimen::create([
        'sequence_code' => 'BX-5105-09-2026',
        'customer' => $this->customer->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'status' => 'received',
        'received_at' => '2026-09-08 15:18:00',
        'created_at' => '2026-09-09 15:18:00',
    ]);

    // Reschedule to 2026-10-30 in balance
    $this->actingAs($this->user)
        ->postJson(route('specimens-balance.reschedule', $specimen), [
            'target_date' => '2026-10-30',
            'reason' => 'Ajuste de carga de trabajo',
        ])
        ->assertSuccessful();

    $specimen->refresh();

    // Specimen expected dates must match the rescheduled internal target date
    expect($specimen->expected_internal_finalization_date->format('Y-m-d'))->toBe('2026-10-30');

    // Delivery report must return the exact expected dates when filtering by internal date or delivery date
    $response = $this->actingAs($this->user)->get('/reports/delivery?internal_date_from=2026-10-30&internal_date_to=2026-10-30');
    $response->assertStatus(200);
    $response->assertInertia(fn (Assert $page) => $page
        ->component('reports/delivery/index')
        ->has('specimens.data', 1)
        ->where('specimens.data.0.sequence_code', 'BX-5105-09-2026')
        ->where('specimens.data.0.expected_internal_finalization_date', fn ($date) => str_starts_with((string) $date, '2026-10-30'))
    );

    Carbon::setTestNow();
});

test('delivery report paginates across multiple pages while keeping full summary totals', function () {
    $createdSpecimens = [];
    for ($i = 1; $i <= 20; $i++) {
        $createdSpecimens[] = Specimen::create([
            'sequence_code' => sprintf('BIO-PAGE-%04d-2026', $i),
            'customer' => $this->customer->id,
            'specimen_type' => $this->specimenType->id,
            'specimen_type_examination' => $this->examination->id,
            'specimen_category' => $this->category->id,
            'referrer' => $this->referrer->id,
            'priority_id' => $this->priority->id,
            'status' => 'received',
        ]);
    }

    // 1 existing specimen in beforeEach + 20 created = 21 total
    $page1 = $this->actingAs($this->user)->get(route('reports.delivery.index', [
        'per_page' => 15,
        'page' => 1,
    ]));

    $page1->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('reports/delivery/index')
            ->has('specimens.data', 15)
            ->where('specimens.total', 21)
            ->where('specimens.per_page', 15)
            ->where('specimens.current_page', 1)
            ->where('summary.0.total', 21)
        );

    $page2 = $this->actingAs($this->user)->get(route('reports.delivery.index', [
        'per_page' => 15,
        'page' => 2,
    ]));

    $page2->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('reports/delivery/index')
            ->has('specimens.data', 6)
            ->where('specimens.total', 21)
            ->where('specimens.current_page', 2)
            ->where('summary.0.total', 21)
        );
});

test('delivery report defers specimens and summary on initial request when test_defer is set', function () {
    $response = $this->actingAs($this->user)->get(route('reports.delivery.index', [
        'test_defer' => 1,
    ]));

    $response->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('reports/delivery/index')
            ->missing('specimens')
            ->missing('summary')
        );
});

test('authenticated user can stream delivery report as csv', function () {
    $response = $this->actingAs($this->user)->get(route('reports.delivery.export', [
        'format' => 'csv',
    ]));

    $response->assertOk();
    expect($response->headers->get('Content-Disposition'))->toContain('.csv');

    $csv = $response->streamedContent();
    expect($csv)->toContain('BIO-0001-2026');
    expect($csv)->toContain('Dr. Jane Doe');
});
