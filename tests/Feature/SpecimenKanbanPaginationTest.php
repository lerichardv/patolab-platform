<?php

use App\Models\CaiRange;
use App\Models\Customer;
use App\Models\Invoice;
use App\Models\Location;
use App\Models\Permission;
use App\Models\Priority;
use App\Models\PrioritySpecimenOrder;
use App\Models\Referrer;
use App\Models\ReferrerType;
use App\Models\Role;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenGroup;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Inertia;
use Inertia\Testing\AssertableInertia as Assert;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->role = Role::create(['slug' => 'admin', 'name' => 'Administrador']);
    $viewPermission = Permission::create(['slug' => 'specimens.view', 'name' => 'Ver Muestras']);
    $editPermission = Permission::create(['slug' => 'specimens.edit', 'name' => 'Editar Muestras']);
    $this->role->permissions()->attach([$viewPermission->id, $editPermission->id]);

    $this->user = User::factory()->create([
        'name' => 'Test Admin',
        'role_id' => $this->role->id,
        'active' => true,
    ]);

    $this->referrerType = ReferrerType::create(['name' => 'General', 'active' => true]);
    $this->referrer = Referrer::create(['name' => 'Dr. Smith', 'active' => true, 'referrer_type' => $this->referrerType->id]);

    $this->priorityHigh = Priority::create([
        'name' => 'Urgente',
        'color' => '#ef4444',
        'order' => 2,
        'active' => true,
    ]);
    $this->priorityNormal = Priority::create([
        'name' => 'Normal',
        'color' => '#3b82f6',
        'order' => 1,
        'active' => true,
    ]);

    $this->category = SpecimenCategory::create([
        'name' => 'General',
        'quantity' => 1,
        'unit' => 'days',
        'intern_quantity' => 1,
        'intern_unit' => 'days',
        'active' => true,
    ]);

    $this->specimenType = SpecimenType::create([
        'name' => 'Biopsia',
        'code' => 'BIO',
        'active' => true,
    ]);

    $this->examination = SpecimenTypeExamination::create([
        'name' => 'Biopsia Simple',
        'specimen_type' => $this->specimenType->id,
        'active' => true,
    ]);

    $this->customer = Customer::factory()->create([
        'name' => 'Carlos Perez',
        'id_number' => '0801-1990-12345',
    ]);
});

test('kanban page returns page 1 with max 25 specimens per priority and loads subsequent pages incrementally', function () {
    for ($i = 1; $i <= 30; $i++) {
        Specimen::create([
            'sequence_code' => sprintf('BIO-%04d-2026', $i),
            'customer' => $this->customer->id,
            'priority_id' => $this->priorityHigh->id,
            'specimen_type' => $this->specimenType->id,
            'specimen_type_examination' => $this->examination->id,
            'specimen_category' => $this->category->id,
            'referrer' => $this->referrer->id,
            'status' => 'received',
            'active' => true,
            'created_at' => now()->subMinutes($i),
        ]);
    }

    Specimen::create([
        'sequence_code' => 'BIO-9001-2026',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityNormal->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'active' => true,
    ]);

    $initialResponse = $this->actingAs($this->user)
        ->get(route('specimens.index', ['test_defer' => 1]));

    $initialResponse->assertSuccessful();

    $partialResponse = $this->actingAs($this->user)
        ->withHeaders([
            'X-Inertia' => 'true',
            'X-Inertia-Version' => Inertia::getVersion(),
            'X-Inertia-Partial-Component' => 'specimens/index',
            'X-Inertia-Partial-Data' => 'priorities',
        ])
        ->get(route('specimens.index'));

    $partialResponse->assertSuccessful()
        ->assertJsonCount(25, 'props.priorities.0.specimens')
        ->assertJsonPath('props.priorities.0.pagination.total', 30)
        ->assertJsonPath('props.priorities.0.pagination.current_page', 1)
        ->assertJsonPath('props.priorities.0.pagination.has_more', true)
        ->assertJsonPath('props.priorities.0.pagination.next_page', 2)
        ->assertJsonCount(1, 'props.priorities.1.specimens')
        ->assertJsonPath('props.priorities.1.pagination.total', 1)
        ->assertJsonPath('props.priorities.1.pagination.has_more', false);

    $page1Ids = collect($partialResponse->json('props.priorities.0.specimens'))->pluck('id')->all();

    $loadMoreResponse = $this->actingAs($this->user)
        ->getJson(route('specimens.load-more', [
            'priority_id' => $this->priorityHigh->id,
            'page' => 2,
        ]));

    $loadMoreResponse->assertSuccessful()
        ->assertJsonCount(5, 'specimens')
        ->assertJsonPath('priority_id', $this->priorityHigh->id)
        ->assertJsonPath('pagination.total', 30)
        ->assertJsonPath('pagination.current_page', 2)
        ->assertJsonPath('pagination.has_more', false)
        ->assertJsonPath('pagination.next_page', null);

    $page2Ids = collect($loadMoreResponse->json('specimens'))->pluck('id')->all();
    expect(array_intersect($page1Ids, $page2Ids))->toBeEmpty();
});

test('kanban server search enforces 4-character minimum, searches customer/invoice/code, and respects active filters', function () {
    $location = Location::create(['name' => 'Main Lab', 'address' => '123 St', 'active' => true]);
    $caiRange = CaiRange::create([
        'location_id' => $location->id,
        'cai' => 'ABC-123',
        'full_prefix' => '000-001-01-',
        'emission' => '000',
        'establishment' => '001',
        'document_type' => '01',
        'start_number' => 1,
        'end_number' => 1000,
        'last_used_number' => 0,
        'deadline' => '2027-12-31',
        'status' => 'active',
    ]);

    $otherCustomer = Customer::factory()->create([
        'name' => 'Andrea Martinez',
        'id_number' => '0501-1988-54321',
    ]);

    $specCarlos = Specimen::create([
        'sequence_code' => 'BIO-1111-2026',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'active' => true,
    ]);

    $specAndrea = Specimen::create([
        'sequence_code' => 'BIO-2222-2026',
        'customer' => $otherCustomer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'processing',
        'active' => true,
    ]);

    Invoice::create([
        'full_invoice_number' => '000-001-01-00000777',
        'invoice_number' => '00000777',
        'cai_range_id' => $caiRange->id,
        'customer_id' => $otherCustomer->id,
        'specimen_id' => $specAndrea->id,
        'payment_type' => 'cash',
        'quantity' => 1,
        'subtotal' => 100,
        'discount' => 0,
        'total' => 100,
        'total_paid' => 100,
        'invoice_file' => 'invoices/777.pdf',
        'invoice_date' => now(),
        'invoice_type' => 'specimen',
    ]);

    $specFinalized = Specimen::create([
        'sequence_code' => 'BIO-3333-2026',
        'customer' => $otherCustomer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'finalized',
        'active' => true,
    ]);

    // < 4 characters does not filter
    $shortQuery = $this->actingAs($this->user)
        ->get(route('specimens.index', ['search' => 'And']));

    $shortQuery->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 2)
        );

    // >= 4 chars by customer name respects active statuses (excludes finalized specFinalized)
    $byCustomer = $this->actingAs($this->user)
        ->get(route('specimens.index', ['search' => 'Andrea']));

    $byCustomer->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $specAndrea->id)
        );

    // >= 4 chars by hyphen-stripped RTN
    $byRtn = $this->actingAs($this->user)
        ->get(route('specimens.index', ['search' => '0801199012345']));

    $byRtn->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $specCarlos->id)
        );

    // >= 4 chars by invoice number
    $byInvoice = $this->actingAs($this->user)
        ->get(route('specimens.index', ['search' => '00000777']));

    $byInvoice->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $specAndrea->id)
        );

    // Including finalized status in active filters allows finding specFinalized
    $withFinalized = $this->actingAs($this->user)
        ->get(route('specimens.index', [
            'search' => 'BIO-3333',
            'status' => ['received', 'processing', 'finalized'],
        ]));

    $withFinalized->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $specFinalized->id)
        );
});

test('kanban returns availableGroups across all pages and filters by group_id, expired_only, and sort_order', function () {
    $location = Location::create(['name' => 'Lab Group', 'address' => '123 St', 'active' => true]);
    $caiRange = CaiRange::create([
        'location_id' => $location->id,
        'cai' => 'GRP-123',
        'full_prefix' => '000-001-01-',
        'emission' => '000',
        'establishment' => '001',
        'document_type' => '01',
        'start_number' => 1,
        'end_number' => 1000,
        'last_used_number' => 0,
        'deadline' => '2027-12-31',
        'status' => 'active',
    ]);

    $invoiceA = Invoice::create([
        'full_invoice_number' => '000-001-01-00000101',
        'invoice_number' => '00000101',
        'cai_range_id' => $caiRange->id,
        'customer_id' => $this->customer->id,
        'payment_type' => 'cash',
        'quantity' => 1,
        'subtotal' => 100,
        'discount' => 0,
        'total' => 100,
        'total_paid' => 100,
        'invoice_file' => 'invoices/101.pdf',
        'invoice_date' => now(),
        'invoice_type' => 'specimen_group',
        'is_group' => true,
    ]);
    $invoiceB = Invoice::create([
        'full_invoice_number' => '000-001-01-00000102',
        'invoice_number' => '00000102',
        'cai_range_id' => $caiRange->id,
        'customer_id' => $this->customer->id,
        'payment_type' => 'cash',
        'quantity' => 1,
        'subtotal' => 100,
        'discount' => 0,
        'total' => 100,
        'total_paid' => 100,
        'invoice_file' => 'invoices/102.pdf',
        'invoice_date' => now(),
        'invoice_type' => 'specimen_group',
        'is_group' => true,
    ]);

    $groupA = SpecimenGroup::create(['name' => 'Grupo Alpha', 'customer_id' => $this->customer->id, 'invoice_id' => $invoiceA->id]);
    $groupB = SpecimenGroup::create(['name' => 'Grupo Beta', 'customer_id' => $this->customer->id, 'invoice_id' => $invoiceB->id]);

    $olderExpired = Specimen::create([
        'sequence_code' => 'BIO-4001-2026',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'group_id' => $groupA->id,
        'is_group' => true,
        'active' => true,
    ]);
    $olderExpired->forceFill(['created_at' => now()->subDays(5)])->save();

    $newerActive = Specimen::create([
        'sequence_code' => 'BIO-4002-2026',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'group_id' => $groupB->id,
        'is_group' => true,
        'active' => true,
        'created_at' => now(),
    ]);

    $response = $this->actingAs($this->user)
        ->get(route('specimens.index', [
            'group_id' => $groupA->id,
            'expired_only' => 1,
            'sort_order' => 'asc',
        ]));

    $response->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->has('availableGroups', 2)
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $olderExpired->id)
        );

    $ascResponse = $this->actingAs($this->user)
        ->get(route('specimens.index', ['sort_order' => 'asc']));

    $ascResponse->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.specimens.0.id', $olderExpired->id)
            ->where('priorities.0.specimens.1.id', $newerActive->id)
        );
});

test('updateOrder preserves unloaded items after loaded items without order collisions', function () {
    $spec1 = Specimen::create([
        'sequence_code' => 'BIO-5001-2026',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'active' => true,
    ]);
    $spec2 = Specimen::create([
        'sequence_code' => 'BIO-5002-2026',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'active' => true,
    ]);
    $unloadedSpec = Specimen::create([
        'sequence_code' => 'BIO-5003-2026',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'active' => true,
    ]);

    PrioritySpecimenOrder::create(['priority_id' => $this->priorityHigh->id, 'specimen_id' => $unloadedSpec->id, 'order' => 2]);

    $response = $this->actingAs($this->user)
        ->post(route('specimens.update-order'), [
            'items' => [
                ['id' => $spec2->id, 'priority_id' => $this->priorityHigh->id, 'order' => 1],
                ['id' => $spec1->id, 'priority_id' => $this->priorityHigh->id, 'order' => 2],
            ],
        ]);

    $response->assertRedirect();

    $unloadedOrder = PrioritySpecimenOrder::where('priority_id', $this->priorityHigh->id)
        ->where('specimen_id', $unloadedSpec->id)
        ->value('order');

    expect($unloadedOrder)->toBeGreaterThan(2);
});

test('kanban search returns exact sequence_code match regardless of date range, status, or attribute filters', function () {
    $otherType = SpecimenType::create([
        'name' => 'Citología',
        'code' => 'CIT',
        'active' => true,
    ]);
    $otherExam = SpecimenTypeExamination::create([
        'name' => 'Papanicolaou',
        'specimen_type' => $otherType->id,
        'active' => true,
    ]);

    // Older delivered specimen outside default status & date filters
    $oldDeliveredSpecimen = Specimen::create([
        'sequence_code' => 'CIT-6001-2025',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $otherType->id,
        'specimen_type_examination' => $otherExam->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'delivered',
        'active' => true,
    ]);
    $oldDeliveredSpecimen->forceFill(['created_at' => now()->subMonths(6)])->save();

    // Recent active specimen matching active filters
    $currentSpecimen = Specimen::create([
        'sequence_code' => 'BIO-6002-2026',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityNormal->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'active' => true,
        'created_at' => now(),
    ]);

    // Inactive specimen must never appear even on exact sequence_code search
    $inactiveSpecimen = Specimen::create([
        'sequence_code' => 'CIT-9999-2025',
        'customer' => $this->customer->id,
        'priority_id' => $this->priorityHigh->id,
        'specimen_type' => $otherType->id,
        'specimen_type_examination' => $otherExam->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'status' => 'received',
        'active' => false,
    ]);

    // 1. Exact code match bypasses date range, status, specimen type, examination, and expired_only filters
    $exactBypassedResponse = $this->actingAs($this->user)
        ->get(route('specimens.index', [
            'search' => 'CIT-6001-2025',
            'date_from' => now()->subDays(7)->toDateString(),
            'date_to' => now()->toDateString(),
            'status' => ['received'],
            'specimen_type_id' => [$this->specimenType->id],
            'examination_id' => [$this->examination->id],
            'expired_only' => 1,
        ]));

    $exactBypassedResponse->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $oldDeliveredSpecimen->id)
            ->where('priorities.0.specimens.0.is_exact_search_match', true)
            ->where('priorities.0.specimens.0.exact_match_bypassed_filters', true)
        );

    // 2. Case-insensitive exact match also bypasses restrictive filters
    $caseInsensitiveResponse = $this->actingAs($this->user)
        ->get(route('specimens.index', [
            'search' => 'cit-6001-2025',
            'date_from' => now()->subDays(7)->toDateString(),
            'date_to' => now()->toDateString(),
            'status' => ['received'],
        ]));

    $caseInsensitiveResponse->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $oldDeliveredSpecimen->id)
            ->where('priorities.0.specimens.0.is_exact_search_match', true)
            ->where('priorities.0.specimens.0.exact_match_bypassed_filters', true)
        );

    // 3. Partial sequence_code search still respects filters (does not bypass)
    $partialResponse = $this->actingAs($this->user)
        ->get(route('specimens.index', [
            'search' => 'CIT-6001',
            'date_from' => now()->subDays(7)->toDateString(),
            'date_to' => now()->toDateString(),
            'status' => ['received'],
        ]));

    $partialResponse->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 0)
        );

    // 4. Exact code match that satisfies active filters marks is_exact_search_match = true and exact_match_bypassed_filters = false
    $exactInFilterResponse = $this->actingAs($this->user)
        ->get(route('specimens.index', [
            'search' => 'BIO-6002-2026',
            'date_from' => now()->subDays(7)->toDateString(),
            'date_to' => now()->toDateString(),
            'status' => ['received'],
        ]));

    $exactInFilterResponse->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.1.pagination.total', 1)
            ->where('priorities.1.specimens.0.id', $currentSpecimen->id)
            ->where('priorities.1.specimens.0.is_exact_search_match', true)
            ->where('priorities.1.specimens.0.exact_match_bypassed_filters', false)
        );

    // 5. Inactive specimen is not returned even on exact code search
    $inactiveResponse = $this->actingAs($this->user)
        ->get(route('specimens.index', [
            'search' => $inactiveSpecimen->sequence_code,
        ]));

    $inactiveResponse->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 0)
            ->where('priorities.1.pagination.total', 0)
        );
});
