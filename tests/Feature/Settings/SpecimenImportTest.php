<?php

use App\Models\Customer;
use App\Models\Invoice;
use App\Models\InvoiceSpecimen;
use App\Models\Location;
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
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use PhpOffice\PhpSpreadsheet\Spreadsheet;
use PhpOffice\PhpSpreadsheet\Writer\Xlsx;

uses(RefreshDatabase::class);

beforeEach(function () {
    Storage::fake('local');
    Queue::fake();

    $this->adminRole = Role::create(['slug' => 'admin', 'name' => 'Admin']);
    $this->user = User::factory()->create([
        'role_id' => $this->adminRole->id,
        'active' => true,
    ]);

    $this->location = Location::create([
        'name' => 'Sucursal Central',
        'rtn' => '08019000000000',
        'address' => 'Tegucigalpa',
        'phone' => '2222-2222',
        'email' => 'central@patolab.hn',
        'active' => true,
    ]);

    $this->firstType = SpecimenType::create([
        'name' => 'Biopsia',
        'active' => true,
    ]);
    $this->secondType = SpecimenType::create([
        'name' => 'Citología',
        'active' => true,
    ]);

    $this->firstTypeExam = SpecimenTypeExamination::create([
        'specimen_type' => $this->firstType->id,
        'name' => 'Biopsia General',
        'description' => 'General',
        'active' => true,
    ]);
    $this->secondTypeExam = SpecimenTypeExamination::create([
        'specimen_type' => $this->secondType->id,
        'name' => 'Citología Convencional',
        'description' => 'Citología',
        'active' => true,
    ]);

    $this->urgentCategory = SpecimenCategory::create([
        'name' => 'Urgentes',
        'quantity' => 4,
        'unit' => 'days',
        'active' => true,
    ]);
    $this->otrosCategory = SpecimenCategory::create([
        'name' => 'Otros',
        'quantity' => 12,
        'unit' => 'days',
        'active' => true,
    ]);

    $referrerType = ReferrerType::create(['name' => 'Otro', 'active' => true]);
    $this->referrer = Referrer::create([
        'name' => 'Remitente General',
        'referrer_type' => $referrerType->id,
        'active' => true,
    ]);

    $this->priority = Priority::create([
        'name' => 'Baja',
        'color' => '#22c55e',
        'order' => 4,
    ]);
});

test('unauthenticated users cannot access specimen import endpoints', function () {
    $this->get(route('settings.system.specimens-import.index'))->assertRedirect(route('login'));
    $this->post(route('settings.system.specimens-import.upload'))->assertRedirect(route('login'));
    $this->post(route('settings.system.specimens-import.chunk'))->assertRedirect(route('login'));
});

test('unauthorized users receive 403 on specimen import page', function () {
    $limitedRole = Role::create(['slug' => 'viewer', 'name' => 'Viewer']);
    $perm = Permission::create(['name' => 'Ver Muestras', 'slug' => 'specimens.view']);
    $limitedRole->permissions()->attach($perm->id);

    $limitedUser = User::factory()->create([
        'role_id' => $limitedRole->id,
        'active' => true,
    ]);

    $this->actingAs($limitedUser)
        ->get(route('settings.system.specimens-import.index'))
        ->assertForbidden();
});

test('authorized user sees connected defaults with first specimen type, first examination, and otros category', function () {
    $this->actingAs($this->user)
        ->get(route('settings.system.specimens-import.index'))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('system-settings/specimens-import')
            ->has('specimenTypes', 2)
            ->has('examinations', 2)
            ->has('categories', 2)
            ->where('defaults.specimen_type_id', (string) $this->firstType->id)
            ->where('defaults.examination_id', (string) $this->firstTypeExam->id)
            ->where('defaults.specimen_category_id', (string) $this->otrosCategory->id)
        );
});

test('selects legacy records by default when legacy options exist', function () {
    $legacyType = SpecimenType::create([
        'name' => 'Legacy',
        'active' => true,
    ]);
    $legacyExam = SpecimenTypeExamination::create([
        'specimen_type' => $legacyType->id,
        'name' => 'Legacy',
        'description' => 'Legacy exam',
        'active' => true,
    ]);
    $legacyCategory = SpecimenCategory::create([
        'name' => 'Legacy',
        'quantity' => 30,
        'unit' => 'days',
        'active' => true,
    ]);
    $referrerType = ReferrerType::first();
    $legacyReferrer = Referrer::create([
        'name' => 'Legacy',
        'referrer_type' => $referrerType->id,
        'active' => true,
    ]);

    $this->actingAs($this->user)
        ->get(route('settings.system.specimens-import.index'))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('system-settings/specimens-import')
            ->where('defaults.specimen_type_id', (string) $legacyType->id)
            ->where('defaults.examination_id', (string) $legacyExam->id)
            ->where('defaults.specimen_category_id', (string) $legacyCategory->id)
            ->where('defaults.referrer_id', (string) $legacyReferrer->id)
        );
});

test('can upload xlsx, match or create customers, create specimens without invoices, and search on kanban', function () {
    $existingByRtn = Customer::create([
        'name' => 'Nombre Anterior en DB',
        'id_number' => '85166582',
        'type' => 'cliente',
        'active' => true,
    ]);

    $existingByName = Customer::create([
        'name' => 'Adalinda Rivera Paz',
        'id_number' => '00000000',
        'type' => 'cliente',
        'active' => true,
    ]);

    $spreadsheet = new Spreadsheet;
    $sheet = $spreadsheet->getActiveSheet();
    $sheet->fromArray([
        ['No', 'Tipo Cliente', 'Empresa', 'Paciente', 'RTN', 'Numero Muestra', 'Fecha', 'Referencia', 'Estado'],
        ['1', 'Empresa', 'Alejandra Viera Zelaya', 'Adela Elizabeth Martinez', '85166582', 'CX-2859-05-2025', '05/13/25', '', 'Activo'],
        ['2', 'Empresa', 'Alejandra Viera Zelaya', '  ADALINDA RIVERA PAZ ', '99999999', 'CX-2917-09-2022', '09/09/22', '', 'Activo'],
        ['3', 'Particular', 'PARTICULAR', 'Nuevo Paciente Prueba', '0801199012345', 'CX-745-01-2026', '01/27/26', '', 'Activo'],
        ['4', 'Particular', 'PARTICULAR', 'Nuevo Paciente Prueba', '0801199012345', 'CX-745-01-2026', '01/27/26', '', 'Activo'], // duplicate in file
        ['5', 'Particular', 'PARTICULAR', '', '55059211', '', '01/01/26', '', 'Inactivo'], // missing sequence_code
    ]);

    $tempXlsx = tempnam(sys_get_temp_dir(), 'patolab_test_').'.xlsx';
    (new Xlsx($spreadsheet))->save($tempXlsx);
    $uploadedFile = new UploadedFile($tempXlsx, 'CLientes_Patolab.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', null, true);

    $uploadResponse = $this->actingAs($this->user)
        ->postJson(route('settings.system.specimens-import.upload'), [
            'file' => $uploadedFile,
        ]);

    @unlink($tempXlsx);

    $uploadResponse->assertOk()
        ->assertJsonStructure(['token', 'headers', 'total_rows', 'preview_rows']);

    $token = $uploadResponse->json('token');
    expect($uploadResponse->json('total_rows'))->toBe(5);

    $chunkResponse = $this->actingAs($this->user)
        ->postJson(route('settings.system.specimens-import.chunk'), [
            'token' => $token,
            'offset' => 0,
            'limit' => 500,
            'specimen_type_id' => $this->firstType->id,
            'examination_id' => $this->firstTypeExam->id,
            'specimen_category_id' => $this->otrosCategory->id,
            'referrer_id' => $this->referrer->id,
            'priority_id' => $this->priority->id,
            'status' => 'finalized',
            'skip_duplicates' => true,
            'skip_inactive' => false,
            'use_excel_date_for_created_at' => false,
            'mapping' => [
                'sequence_code' => 5,
                'customer_name' => 3,
                'customer_rtn' => 4,
                'customer_type' => 1,
                'date' => 6,
                'row_status' => 8,
            ],
        ]);

    $chunkResponse->assertOk()
        ->assertJson([
            'processed' => 5,
            'created_customers' => 1,
            'matched_customers' => 2,
            'created_specimens' => 3,
            'skipped_duplicates' => 1,
            'failed_rows' => 1,
        ]);

    // Ensure NO invoices or email jobs were created
    expect(Invoice::count())->toBe(0);
    expect(InvoiceSpecimen::count())->toBe(0);
    Queue::assertNothingPushed();

    // Verify specimen linked to customer matched by RTN
    $s1 = Specimen::where('sequence_code', 'CX-2859-05-2025')->first();
    expect($s1)->not->toBeNull();
    expect($s1->status)->toBe('finalized');
    expect($s1->finalized_at)->not->toBeNull();
    expect($s1->customer)->toBe($existingByRtn->id);
    expect($s1->specimen_type)->toBe($this->firstType->id);
    expect($s1->specimen_type_examination)->toBe($this->firstTypeExam->id);
    expect($s1->specimen_category)->toBe($this->otrosCategory->id);
    expect($s1->examinations()->pluck('specimen_type_examination.id')->all())->toBe([$this->firstTypeExam->id]);
    expect($s1->sample_collection_date->toDateString())->toBe('2025-05-13');

    // Verify specimen linked to customer matched by exact case-insensitive trimmed name
    $s2 = Specimen::where('sequence_code', 'CX-2917-09-2022')->first();
    expect($s2)->not->toBeNull();
    expect($s2->customer)->toBe($existingByName->id);

    // Verify specimen linked to newly created customer
    $newCustomer = Customer::where('id_number', '0801199012345')->first();
    expect($newCustomer)->not->toBeNull();
    expect($newCustomer->name)->toBe('Nuevo Paciente Prueba');
    expect($newCustomer->type)->toBe('cliente');

    $s3 = Specimen::where('sequence_code', 'CX-745-01-2026')->first();
    expect($s3)->not->toBeNull();
    expect($s3->customer)->toBe($newCustomer->id);

    // Verify Kanban board search finds the finalized specimen by code backwards
    $this->actingAs($this->user)
        ->get(route('specimens.index', ['search' => 'CX-745-01-2026', 'status' => ['finalized']]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('priorities.0.specimens.0.sequence_code', 'CX-745-01-2026')
            ->where('priorities.0.specimens.0.status', 'finalized')
            ->where('priorities.0.specimens.0.customer_relation.name', 'Nuevo Paciente Prueba')
        );

    // Verify cleanup removes temporary file
    $this->actingAs($this->user)
        ->deleteJson(route('settings.system.specimens-import.cleanup', $token))
        ->assertOk();

    Storage::disk('local')->assertMissing("imports/specimens/{$token}.jsonl");
});

test('rejects examination that does not belong to selected specimen type', function () {
    $csv = "Numero Muestra,Paciente,RTN\nCX-100-01-2026,Test Patient,123456\n";
    $file = UploadedFile::fake()->createWithContent('test.csv', $csv);

    $upload = $this->actingAs($this->user)
        ->postJson(route('settings.system.specimens-import.upload'), ['file' => $file])
        ->assertOk();

    $this->actingAs($this->user)
        ->postJson(route('settings.system.specimens-import.chunk'), [
            'token' => $upload->json('token'),
            'offset' => 0,
            'limit' => 500,
            'specimen_type_id' => $this->firstType->id,
            'examination_id' => $this->secondTypeExam->id, // belongs to secondType!
            'specimen_category_id' => $this->otrosCategory->id,
            'referrer_id' => $this->referrer->id,
            'priority_id' => $this->priority->id,
            'status' => 'received',
            'mapping' => [
                'sequence_code' => 0,
                'customer_name' => 1,
                'customer_rtn' => 2,
            ],
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['examination_id']);
});

test('updates existing specimen customer on exact sequence code match when duplicate_mode is update', function () {
    $wrongEmpresa = Customer::create([
        'name' => 'Clinica Equivocada SA',
        'id_number' => '0801999900001',
        'type' => 'empresa',
        'age_unit' => 'years',
        'portal_access' => false,
        'active' => true,
    ]);

    $existingPatient = Customer::create([
        'name' => 'Maria Fernanda Lopez',
        'id_number' => '0801198500112',
        'type' => 'cliente',
        'age_unit' => 'years',
        'portal_access' => false,
        'active' => true,
    ]);

    $existingSpecimen1 = Specimen::create([
        'sequence_code' => 'CX-1001-01-2025',
        'customer' => $wrongEmpresa->id,
        'specimen_type' => $this->firstType->id,
        'specimen_type_examination' => $this->firstTypeExam->id,
        'specimen_category' => $this->otrosCategory->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'status' => 'delivered',
        'sample_collection_date' => '2025-01-10',
        'received_at' => '2025-01-10 08:00:00',
        'delivered_at' => '2025-01-12 10:00:00',
        'is_group' => false,
        'active' => true,
    ]);

    $existingSpecimen2 = Specimen::create([
        'sequence_code' => 'CX-1002-01-2025',
        'customer' => $wrongEmpresa->id,
        'specimen_type' => $this->firstType->id,
        'specimen_type_examination' => $this->firstTypeExam->id,
        'specimen_category' => $this->otrosCategory->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'status' => 'finalized',
        'sample_collection_date' => '2025-01-11',
        'received_at' => '2025-01-11 08:00:00',
        'finalized_at' => '2025-01-12 11:00:00',
        'is_group' => false,
        'active' => true,
    ]);

    Queue::fake();

    // Includes:
    // - 2 existing sequence codes to update customer from Clinica Equivocada -> Paciente
    // - 1 brand new sequence code repeated twice in the same chunk (should insert once with latest patient)
    $csv = implode("\n", [
        'Empresa,Paciente,RTN,Numero Muestra,Tipo Cliente',
        'Clinica Equivocada SA,Maria Fernanda Lopez,0801198500112,CX-1001-01-2025,Empresa',
        'Clinica Equivocada SA,Carlos Alberto Ruiz,0801199100223,CX-1002-01-2025,Empresa',
        'Clinica Equivocada SA,Paciente Inicial,0801199200334,CX-1003-01-2025,Particular',
        'Clinica Equivocada SA,Paciente Corregido,0801199200999,CX-1003-01-2025,Particular',
    ])."\n";

    $file = UploadedFile::fake()->createWithContent('reimport.csv', $csv);

    $upload = $this->actingAs($this->user)
        ->postJson(route('settings.system.specimens-import.upload'), ['file' => $file])
        ->assertOk();

    $token = $upload->json('token');

    $chunkResponse = $this->actingAs($this->user)
        ->postJson(route('settings.system.specimens-import.chunk'), [
            'token' => $token,
            'offset' => 0,
            'limit' => 500,
            'specimen_type_id' => $this->firstType->id,
            'examination_id' => $this->firstTypeExam->id,
            'specimen_category_id' => $this->otrosCategory->id,
            'referrer_id' => $this->referrer->id,
            'priority_id' => $this->priority->id,
            'status' => 'finalized',
            'duplicate_mode' => 'update',
            'skip_duplicates' => false,
            'skip_inactive' => false,
            'use_excel_date_for_created_at' => false,
            'mapping' => [
                'sequence_code' => 3,
                'customer_name' => 1,
                'customer_rtn' => 2,
                'customer_type' => 4,
            ],
        ]);

    $chunkResponse->assertOk()
        ->assertJson([
            'processed' => 4,
            'created_specimens' => 1,
            'updated_specimens' => 2,
            'skipped_duplicates' => 0,
            'failed_rows' => 0,
        ]);

    expect(Specimen::count())->toBe(3);
    expect(Invoice::count())->toBe(0);
    expect(InvoiceSpecimen::count())->toBe(0);
    Queue::assertNothingPushed();

    $existingSpecimen1->refresh();
    expect($existingSpecimen1->customer)->toBe($existingPatient->id);
    expect($existingSpecimen1->status)->toBe('delivered');

    $createdPatient = Customer::where('id_number', '0801199100223')->first();
    expect($createdPatient)->not->toBeNull();
    expect($createdPatient->name)->toBe('Carlos Alberto Ruiz');

    $existingSpecimen2->refresh();
    expect($existingSpecimen2->customer)->toBe($createdPatient->id);
    expect($existingSpecimen2->status)->toBe('finalized');

    $newSpecimen = Specimen::where('sequence_code', 'CX-1003-01-2025')->first();
    expect($newSpecimen)->not->toBeNull();
    expect($newSpecimen->customerRelation->name)->toBe('Paciente Corregido');
});
