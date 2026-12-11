<?php

use App\Models\CaiRange;
use App\Models\Credit;
use App\Models\Customer;
use App\Models\Invoice;
use App\Models\InvoiceSpecimen;
use App\Models\Location;
use App\Models\Permission;
use App\Models\Priority;
use App\Models\Referrer;
use App\Models\ReferrerType;
use App\Models\Role;
use App\Models\Sequence;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenGroup;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Services\InvoicePdfService;
use App\Services\SpecimenSequenceService;
use Database\Seeders\PermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Validation\ValidationException;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->seed(PermissionsSeeder::class);
    Queue::fake();
});

function createSequenceTestFixture(): array
{
    $role = Role::create([
        'name' => 'Admin Sequence Test '.uniqid(),
        'slug' => 'admin_seq_'.uniqid(),
    ]);
    $role->permissions()->sync(Permission::pluck('id'));

    $user = User::factory()->create([
        'role_id' => $role->id,
        'active' => true,
    ]);

    $location = Location::create([
        'name' => 'Sucursal Principal '.uniqid(),
        'active' => true,
    ]);

    $caiRange = CaiRange::create([
        'location_id' => $location->id,
        'cai' => 'CAI-'.uniqid(),
        'full_prefix' => '000-001-01-',
        'emission' => '000',
        'establishment' => '001',
        'document_type' => '01',
        'start_number' => 1,
        'end_number' => 1000,
        'last_used_number' => 10,
        'deadline' => now()->addYear(),
        'status' => 'active',
    ]);

    $type = SpecimenType::create([
        'name' => 'Citología '.uniqid(),
        'active' => true,
        'requires_report' => false,
    ]);

    $exam = SpecimenTypeExamination::create([
        'specimen_type' => $type->id,
        'name' => 'Citología Líquida '.uniqid(),
        'price' => 500,
        'active' => true,
    ]);

    $sequence = Sequence::create([
        'location_id' => $location->id,
        'specimen_type' => $type->id,
        'prefix' => 'CXL',
        'separator' => '-',
        'fill' => 4,
        'month' => (int) now()->format('m'),
        'year' => (int) now()->format('Y'),
        'current_sequence' => 5682,
        'active' => true,
    ]);

    $category = SpecimenCategory::create([
        'name' => 'Control '.uniqid(),
        'quantity' => 1,
        'active' => true,
    ]);

    $priority = Priority::create([
        'name' => 'Normal '.uniqid(),
        'order' => 1,
        'color' => '#222222',
    ]);

    $referrerType = ReferrerType::create([
        'name' => 'Médico '.uniqid(),
        'active' => true,
    ]);

    $referrer = Referrer::create([
        'name' => 'Dr. Prueba '.uniqid(),
        'referrer_type' => $referrerType->id,
        'active' => true,
    ]);

    $customer = Customer::factory()->create();

    return compact(
        'user',
        'location',
        'caiRange',
        'type',
        'exam',
        'sequence',
        'category',
        'priority',
        'referrer',
        'customer'
    );
}

test('regenerate-code endpoint returns a fresh available sequence code skipping previous, excluded, and existing DB codes', function () {
    $fx = createSequenceTestFixture();
    $monthYear = now()->format('m').'-'.now()->format('Y');

    // Reserve first code (5682)
    $first = $this->actingAs($fx['user'])
        ->postJson(route('specimens.reserve-code'), [
            'specimen_type_id' => $fx['type']->id,
            'location_id' => $fx['location']->id,
        ])
        ->assertOk()
        ->json('code');

    expect($first)->toBe("CXL-5682-{$monthYear}");

    // Simulate 5683 already existing in DB and 5684 currently held in another unsaved row
    Specimen::create([
        'sequence_code' => "CXL-5683-{$monthYear}",
        'customer' => $fx['customer']->id,
        'specimen_type' => $fx['type']->id,
        'specimen_type_examination' => $fx['exam']->id,
        'specimen_category' => $fx['category']->id,
        'referrer' => $fx['referrer']->id,
        'status' => 'received',
        'priority_id' => $fx['priority']->id,
    ]);

    $regenerated = $this->actingAs($fx['user'])
        ->postJson(route('specimens.regenerate-code'), [
            'specimen_type_id' => $fx['type']->id,
            'location_id' => $fx['location']->id,
            'previous_code' => $first,
            'exclude_codes' => ["CXL-5684-{$monthYear}"],
        ])
        ->assertOk()
        ->assertJsonPath('previous_code', $first)
        ->json('code');

    expect($regenerated)->toBe("CXL-5685-{$monthYear}");
});

test('storing an individual specimen with an already-taken reserved_code returns a friendly validation error instead of 500', function () {
    $fx = createSequenceTestFixture();
    $conflictingCode = 'CXL-5682-'.now()->format('m-Y');

    Specimen::create([
        'sequence_code' => $conflictingCode,
        'customer' => $fx['customer']->id,
        'specimen_type' => $fx['type']->id,
        'specimen_type_examination' => $fx['exam']->id,
        'specimen_category' => $fx['category']->id,
        'referrer' => $fx['referrer']->id,
        'status' => 'received',
        'priority_id' => $fx['priority']->id,
    ]);

    $response = $this->actingAs($fx['user'])
        ->postJson(route('specimens.store'), [
            'customer' => $fx['customer']->id,
            'specimen_type' => $fx['type']->id,
            'reserved_code' => $conflictingCode,
            'specimen_type_examination' => $fx['exam']->id,
            'specimen_category' => $fx['category']->id,
            'referrer' => $fx['referrer']->id,
            'status' => 'received',
            'priority_id' => $fx['priority']->id,
            'quantity' => 1,
            'amount' => 500,
            'payment_type' => 'cash',
        ]);

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['reserved_code']);

    expect($response->json('errors.reserved_code.0'))
        ->toContain($conflictingCode)
        ->toContain('Regenerar código');
});

test('adding specimens to an existing group blocks duplicate reserved codes gracefully and succeeds after regenerating', function () {
    $pdfMock = Mockery::mock(InvoicePdfService::class);
    $pdfMock->shouldReceive('generateAndStoreInvoice')->andReturn('invoices/mock.pdf');
    app()->instance(InvoicePdfService::class, $pdfMock);

    $fx = createSequenceTestFixture();
    $monthYear = now()->format('m').'-'.now()->format('Y');

    // Create existing credit group with 1 specimen
    $existingInvoice = Invoice::create([
        'customer_id' => $fx['customer']->id,
        'cai_range_id' => $fx['caiRange']->id,
        'payment_type' => 'credit',
        'invoice_type' => 'invoice',
        'total' => 500,
        'total_paid' => 0,
        'invoice_file' => 'invoices/initial.pdf',
    ]);

    $group = SpecimenGroup::create([
        'name' => 'Grupo Inicial',
        'customer_id' => $fx['customer']->id,
        'invoice_id' => $existingInvoice->id,
    ]);

    $credit = Credit::create([
        'customer_id' => $fx['customer']->id,
        'group_id' => $group->id,
        'credit_amount' => 500,
        'amount_paid' => 0,
        'amount_remaining' => 500,
        'status' => 'pending',
    ]);

    $existingInvoice->update([
        'specimen_group_id' => $group->id,
        'credit_payment_id' => $credit->id,
    ]);

    $existingSpecimen = Specimen::create([
        'sequence_code' => "CXL-5680-{$monthYear}",
        'customer' => $fx['customer']->id,
        'specimen_type' => $fx['type']->id,
        'specimen_type_examination' => $fx['exam']->id,
        'specimen_category' => $fx['category']->id,
        'referrer' => $fx['referrer']->id,
        'status' => 'received',
        'priority_id' => $fx['priority']->id,
        'is_group' => true,
        'group_id' => $group->id,
        'invoice' => $existingInvoice->id,
    ]);

    InvoiceSpecimen::create([
        'invoice_id' => $existingInvoice->id,
        'specimen_id' => $existingSpecimen->id,
        'examination_id' => $fx['exam']->id,
        'group_id' => $group->id,
        'is_group' => true,
        'credit_id' => $credit->id,
        'amount' => 500,
        'discount' => 0,
        'quantity' => 1,
        'subtotal' => 500,
        'exempt_amount' => 500,
        'taxable_amount_15' => 0,
        'taxable_amount_18' => 0,
        'isv_15' => 0,
        'isv_18' => 0,
        'total' => 500,
        'is_paid' => false,
        'quantity_paid' => 0,
    ]);

    // Pre-existing conflicting code in DB (just like CXL-5682-12-2026 in production report)
    $conflictingCode = "CXL-5682-{$monthYear}";
    Specimen::create([
        'sequence_code' => $conflictingCode,
        'customer' => $fx['customer']->id,
        'specimen_type' => $fx['type']->id,
        'specimen_type_examination' => $fx['exam']->id,
        'specimen_category' => $fx['category']->id,
        'referrer' => $fx['referrer']->id,
        'status' => 'received',
        'priority_id' => $fx['priority']->id,
    ]);

    $buildPayload = fn (string $newCodeA, string $newCodeB) => [
        'payment_type' => 'credit',
        'has_initial_payment' => false,
        'specimens' => [
            [
                'id' => $existingSpecimen->id,
                'customer' => $fx['customer']->id,
                'specimen_type' => $fx['type']->id,
                'reserved_code' => null,
                'specimen_type_examination' => (string) $fx['exam']->id,
                'specimen_category' => $fx['category']->id,
                'referrer' => $fx['referrer']->id,
                'status' => 'received',
                'priority_id' => $fx['priority']->id,
                'selected_price' => '500',
                'quantity' => 1,
            ],
            [
                'customer' => $fx['customer']->id,
                'specimen_type' => $fx['type']->id,
                'reserved_code' => $newCodeA,
                'specimen_type_examination' => (string) $fx['exam']->id,
                'specimen_category' => $fx['category']->id,
                'referrer' => $fx['referrer']->id,
                'status' => 'received',
                'priority_id' => $fx['priority']->id,
                'selected_price' => '500',
                'quantity' => 1,
            ],
            [
                'customer' => $fx['customer']->id,
                'specimen_type' => $fx['type']->id,
                'reserved_code' => $newCodeB,
                'specimen_type_examination' => (string) $fx['exam']->id,
                'specimen_category' => $fx['category']->id,
                'referrer' => $fx['referrer']->id,
                'status' => 'received',
                'priority_id' => $fx['priority']->id,
                'selected_price' => '500',
                'quantity' => 1,
            ],
        ],
    ];

    // 1. Two new specimens sharing the exact same reserved_code must return 422 (distinct), never 500
    $dupBatchResp = $this->actingAs($fx['user'])
        ->postJson(
            route('specimen-groups.add-specimens', $group->id),
            $buildPayload("CXL-5690-{$monthYear}", "CXL-5690-{$monthYear}")
        );

    $dupBatchResp->assertStatus(422)
        ->assertJsonValidationErrors(['specimens.1.reserved_code', 'specimens.2.reserved_code']);

    // 2. Submitting the conflicting DB code returns 422 with clear guidance mentioning Regenerar código
    $dbConflictResp = $this->actingAs($fx['user'])
        ->postJson(
            route('specimen-groups.add-specimens', $group->id),
            $buildPayload($conflictingCode, "CXL-5691-{$monthYear}")
        );

    $dbConflictResp->assertStatus(422)
        ->assertJsonValidationErrors(['specimens.1.reserved_code']);

    expect($dbConflictResp->json('errors')['specimens.1.reserved_code'][0])
        ->toContain($conflictingCode)
        ->toContain('Regenerar código');

    // 3. User regenerates fresh code from backend excluding the other pending code and saves successfully
    $freshCode = $this->actingAs($fx['user'])
        ->postJson(route('specimens.regenerate-code'), [
            'specimen_type_id' => $fx['type']->id,
            'location_id' => $fx['location']->id,
            'previous_code' => $conflictingCode,
            'exclude_codes' => ["CXL-5691-{$monthYear}"],
        ])
        ->assertOk()
        ->json('code');

    expect($freshCode)->not->toBe($conflictingCode)
        ->and($freshCode)->not->toBe("CXL-5691-{$monthYear}");

    $successResp = $this->actingAs($fx['user'])
        ->post(
            route('specimen-groups.add-specimens', $group->id),
            $buildPayload($freshCode, "CXL-5691-{$monthYear}")
        );

    $successResp->assertRedirect()
        ->assertSessionHasNoErrors();

    expect(Specimen::where('group_id', $group->id)->count())->toBe(3)
        ->and(Specimen::where('sequence_code', $freshCode)->exists())->toBeTrue()
        ->and(Specimen::where('sequence_code', "CXL-5691-{$monthYear}")->exists())->toBeTrue();
});

test('in-transaction assertCodeAvailableOrFail rejects both batch duplicates and DB collisions cleanly', function () {
    $fx = createSequenceTestFixture();
    $taken = 'CXL-9999-'.now()->format('m-Y');

    Specimen::create([
        'sequence_code' => $taken,
        'customer' => $fx['customer']->id,
        'specimen_type' => $fx['type']->id,
        'specimen_type_examination' => $fx['exam']->id,
        'specimen_category' => $fx['category']->id,
        'referrer' => $fx['referrer']->id,
        'status' => 'received',
        'priority_id' => $fx['priority']->id,
    ]);

    $batch = [];
    expect(fn () => SpecimenSequenceService::assertCodeAvailableOrFail($taken, $batch, 'specimens.0.reserved_code'))
        ->toThrow(ValidationException::class, 'Regenerar código');

    $fresh = 'CXL-9998-'.now()->format('m-Y');
    SpecimenSequenceService::assertCodeAvailableOrFail($fresh, $batch, 'specimens.0.reserved_code');
    expect($batch)->toContain($fresh);

    expect(fn () => SpecimenSequenceService::assertCodeAvailableOrFail($fresh, $batch, 'specimens.1.reserved_code'))
        ->toThrow(ValidationException::class, 'Regenerar código');
});
