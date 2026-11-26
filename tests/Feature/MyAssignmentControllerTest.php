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
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Models\WorkOrderType;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Inertia;
use Inertia\Testing\AssertableInertia as Assert;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->role = Role::create(['slug' => 'pathologist', 'name' => 'Patólogo']);
    $viewPermission = Permission::create(['slug' => 'my_assignments.view', 'name' => 'Ver Mis Asignaciones']);
    $this->role->permissions()->attach($viewPermission);

    $this->user = User::factory()->create([
        'role_id' => $this->role->id,
        'active' => true,
    ]);

    $this->customer = Customer::factory()->create();
    $this->specimenType = SpecimenType::create(['name' => 'Biopsia']);
    $this->examination = SpecimenTypeExamination::create([
        'specimen_type' => $this->specimenType->id,
        'name' => 'Análisis General',
        'code' => 'AG',
        'description' => 'Descripción',
    ]);
    $this->category = SpecimenCategory::create([
        'name' => 'Cat A',
        'quantity' => 1,
        'unit' => 'days',
        'intern_quantity' => 1,
        'intern_unit' => 'days',
    ]);

    $this->referrerType = ReferrerType::create(['name' => 'Clínica']);
    $this->referrer = Referrer::create([
        'name' => 'Hospital Central',
        'referrer_type' => $this->referrerType->id,
        'active' => true,
    ]);

    $this->priority = Priority::create([
        'name' => 'Normal',
        'color' => '#10b981',
        'order' => 1,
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
        'status' => 'processing',
        'active' => true,
    ]);

    // Assign specimen to user
    $this->specimen->users()->attach($this->user->id);

    $this->codeA = CuttingCode::create(['code' => 'A', 'color' => '#ffffff']);
    $this->codeB = CuttingCode::create(['code' => 'B', 'color' => '#ffffff']);
    $this->workOrderType = WorkOrderType::create([
        'name' => 'Rutina',
        'duration_unit' => 'days',
        'duration_value' => 1,
    ]);

    $this->cutting1 = Cutting::create([
        'specimen_id' => $this->specimen->id,
        'code_id' => $this->codeA->id,
        'description' => 'Corte A',
        'number_of_cuttings' => 1,
        'cuttings_description' => 'CR',
        'number_of_slides' => 1,
        'cutting_slide_types' => [$this->workOrderType->id],
        'status' => 'delivered',
        'responsible_id' => $this->user->id,
    ]);

    $this->cutting2 = Cutting::create([
        'specimen_id' => $this->specimen->id,
        'code_id' => $this->codeB->id,
        'description' => 'Corte B',
        'number_of_cuttings' => 1,
        'cuttings_description' => 'CR',
        'number_of_slides' => 1,
        'cutting_slide_types' => [$this->workOrderType->id],
        'status' => 'macroscopy',
        'responsible_id' => $this->user->id,
    ]);
});

test('authenticated user can view my assignments page with specimen cuttings and their statuses', function () {
    $response = $this->actingAs($this->user)->get('/my-assignments');

    $response->assertSuccessful();
    $response->assertInertia(fn (Assert $page) => $page
        ->component('my-assignments/index')
        ->has('priorities', 1)
        ->has('priorities.0.specimens', 1)
        ->where('priorities.0.pagination.total', 1)
        ->where('priorities.0.pagination.has_more', false)
        ->has('priorities.0.specimens.0.cuttings', 2)
        ->where('priorities.0.specimens.0.cuttings.0.status', 'delivered')
        ->where('priorities.0.specimens.0.cuttings.1.status', 'macroscopy')
    );
});

test('my assignments supports deferred loading and per-priority page 1 pagination', function () {
    for ($i = 2; $i <= 25; $i++) {
        $spec = Specimen::create([
            'sequence_code' => sprintf('BIO-%04d-2026', $i),
            'customer' => $this->customer->id,
            'specimen_type' => $this->specimenType->id,
            'specimen_type_examination' => $this->examination->id,
            'specimen_category' => $this->category->id,
            'referrer' => $this->referrer->id,
            'priority_id' => $this->priority->id,
            'anatomic_site' => 'Estómago',
            'status' => 'processing',
            'active' => true,
        ]);
        $spec->users()->attach($this->user->id);
    }

    $initialResponse = $this->actingAs($this->user)
        ->get(route('my-assignments.index', ['test_defer' => 1]));

    $initialResponse->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->component('my-assignments/index')
            ->has('filters')
            ->has('specimenTypes')
            ->has('examinations')
            ->has('workOrderTypes')
            ->has('workOrderTasks')
            ->has('usersList')
        );

    $partialResponse = $this->actingAs($this->user)
        ->withHeaders([
            'X-Inertia' => 'true',
            'X-Inertia-Version' => Inertia::getVersion(),
            'X-Inertia-Partial-Component' => 'my-assignments/index',
            'X-Inertia-Partial-Data' => 'priorities',
        ])
        ->get(route('my-assignments.index'));

    $partialResponse->assertSuccessful()
        ->assertJsonCount(20, 'props.priorities.0.specimens')
        ->assertJsonPath('props.priorities.0.pagination.total', 25)
        ->assertJsonPath('props.priorities.0.pagination.current_page', 1)
        ->assertJsonPath('props.priorities.0.pagination.has_more', true)
        ->assertJsonPath('props.priorities.0.pagination.next_page', 2);

    $page1Ids = collect($partialResponse->json('props.priorities.0.specimens'))->pluck('id')->all();

    $loadMoreResponse = $this->actingAs($this->user)
        ->getJson(route('my-assignments.load-more', [
            'priority_id' => $this->priority->id,
            'page' => 2,
        ]));

    $loadMoreResponse->assertSuccessful()
        ->assertJsonCount(5, 'specimens')
        ->assertJsonPath('pagination.total', 25)
        ->assertJsonPath('pagination.current_page', 2)
        ->assertJsonPath('pagination.has_more', false)
        ->assertJsonPath('pagination.next_page', null);

    $page2Ids = collect($loadMoreResponse->json('specimens'))->pluck('id')->all();
    expect(array_intersect($page1Ids, $page2Ids))->toBeEmpty();
});

test('my assignments enforces 4-character minimum search and filters cuttings and expired server-side', function () {
    $otherCustomer = Customer::factory()->create(['name' => 'Maria Gonzalez']);
    $specMatch = Specimen::create([
        'sequence_code' => 'CIT-9988-2026',
        'customer' => $otherCustomer->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'status' => 'processing',
        'active' => true,
    ]);
    $specMatch->forceFill(['created_at' => now()->subDays(5)])->save();
    $specMatch->users()->attach($this->user->id);

    // Search with < 4 chars is ignored
    $shortSearch = $this->actingAs($this->user)
        ->get(route('my-assignments.index', ['search' => 'CIT']));

    $shortSearch->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 2)
        );

    // Search with >= 4 chars filters accurately
    $validSearch = $this->actingAs($this->user)
        ->get(route('my-assignments.index', ['search' => 'Maria']));

    $validSearch->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $specMatch->id)
        );

    // cuttings_only excludes specimen without cuttings
    $cuttingsOnly = $this->actingAs($this->user)
        ->get(route('my-assignments.index', ['cuttings_only' => 1]));

    $cuttingsOnly->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $this->specimen->id)
        );

    // expired_only filters expired specimens accurately on server
    $expiredOnly = $this->actingAs($this->user)
        ->get(route('my-assignments.index', ['expired_only' => 1]));

    $expiredOnly->assertSuccessful()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.pagination.total', 1)
            ->where('priorities.0.specimens.0.id', $specMatch->id)
        );
});
