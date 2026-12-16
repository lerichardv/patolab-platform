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
use App\Services\StickerPdfService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Collection;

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
        'name' => 'Carlos Herminio Perez Mendoza',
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
        'name' => 'Ref Doctor',
        'referrer_type' => $this->referrerType->id,
        'active' => true,
    ]);
    $this->priority = Priority::create([
        'name' => 'Normal',
        'color' => '#3b82f6',
        'order' => 1,
    ]);

    $this->specimen = Specimen::create([
        'sequence_code' => 'BX-0150-01-12',
        'customer' => $this->customer->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'status' => 'received',
        'active' => true,
    ]);
});

test('short url route redirects to specimens kanban board with search and view sheet trigger', function () {
    $response = $this->get('/s/BX-0150-01-12');

    $response->assertRedirect('/specimens?search=BX-0150-01-12&specimen=BX-0150-01-12&action=view');
});

test('short url route with unknown code redirects to search', function () {
    $response = $this->get('/s/NON-EXISTENT');

    $response->assertRedirect('/specimens?search=NON-EXISTENT');
});

test('sticker pdf service splits patient names into two balanced lines', function () {
    $service = new StickerPdfService;

    [$l1, $l2] = $service->splitPatientName('Carlos Herminio Perez Mendoza');
    expect($l1)->toBe('Carlos Herminio')
        ->and($l2)->toBe('Perez Mendoza');

    [$l1_2, $l2_2] = $service->splitPatientName('Carlos Perez');
    expect($l1_2)->toBe('Carlos')
        ->and($l2_2)->toBe('Perez');

    [$l1_single, $l2_single] = $service->splitPatientName('Carlos');
    expect($l1_single)->toBe('Carlos')
        ->and($l2_single)->toBe('');
});

test('sticker pdf service formats short patient name for cassette sticker', function () {
    $service = new StickerPdfService;

    expect($service->formatShortPatientName('Carlos Herminio Perez Mendoza'))->toBe('Carlos Perez')
        ->and($service->formatShortPatientName('Carlos Perez'))->toBe('Carlos Perez')
        ->and($service->formatShortPatientName('Carlos'))->toBe('Carlos');
});

test('sticker pdf service generates base64 qr code data uri', function () {
    $service = new StickerPdfService;

    $qr = $service->generateQrCode('https://example.com/s/BX-0150-01-12');
    expect($qr)->toStartWith('data:image/png;base64,');
});

test('specimen sticker endpoint generates pdf and returns proper headers', function () {
    $mockService = Mockery::mock(StickerPdfService::class);
    $mockService->shouldReceive('generateSpecimenStickers')
        ->once()
        ->andReturn('%PDF-1.4 mock pdf content');

    $this->app->instance(StickerPdfService::class, $mockService);

    $response = $this->actingAs($this->user)
        ->postJson('/stickers/specimens', [
            'specimen_ids' => [$this->specimen->id],
            'type' => 'muestra',
            'laboratory_name' => 'Laboratorio Patolab',
            'biopsy_number' => 'BX-2026-0045',
            'marker_name' => 'HER2',
            'cutting_code' => 'A',
        ]);

    $response->assertStatus(200);
    $response->assertHeader('Content-Type', 'application/pdf');
    expect($response->getContent())->toBe('%PDF-1.4 mock pdf content');
});

test('cuttings sticker endpoint generates pdf for specimen cuttings', function () {
    $cuttingCode = CuttingCode::create(['code' => 'M', 'color' => '#ffffff']);
    $cutting = Cutting::create([
        'code_id' => $cuttingCode->id,
        'specimen_id' => $this->specimen->id,
        'status' => 'processing',
        'responsible_id' => $this->user->id,
        'number_of_cuttings' => 1,
        'description' => 'Fragmento único',
        'cuttings_description' => '1x1',
        'is_new_cut' => false,
    ]);

    $mockService = Mockery::mock(StickerPdfService::class);
    $mockService->shouldReceive('generateCassetteStickers')
        ->once()
        ->with(Mockery::type(Collection::class), 'Laboratorio Patolab')
        ->andReturn('%PDF-1.4 cassette pdf content');

    $this->app->instance(StickerPdfService::class, $mockService);

    $response = $this->actingAs($this->user)
        ->postJson('/stickers/cuttings', [
            'cutting_ids' => [$cutting->id],
            'laboratory_name' => 'Laboratorio Patolab',
        ]);

    $response->assertStatus(200);
    $response->assertHeader('Content-Type', 'application/pdf');
    expect($response->getContent())->toBe('%PDF-1.4 cassette pdf content');
});

test('cuttings sticker endpoint generates default cassette stickers when specimens have no cuttings yet', function () {
    $mockService = Mockery::mock(StickerPdfService::class);
    $mockService->shouldReceive('generateCassetteStickers')
        ->once()
        ->with(Mockery::on(function ($items) {
            return $items->count() === 1 && $items->first()['cutting_code'] === 'A';
        }), 'Laboratorio Patolab')
        ->andReturn('%PDF-1.4 cassette pdf content');

    $this->app->instance(StickerPdfService::class, $mockService);

    $response = $this->actingAs($this->user)
        ->postJson('/stickers/cuttings', [
            'specimen_ids' => [$this->specimen->id],
            'laboratory_name' => 'Laboratorio Patolab',
        ]);

    $response->assertStatus(200);
    $response->assertHeader('Content-Type', 'application/pdf');
    expect($response->getContent())->toBe('%PDF-1.4 cassette pdf content');
});

test('cassette sticker blade view sets dynamic column width classes based on 1 to 4 characters', function () {
    $codes = ['A', 'AB', 'ABC', 'ABCD'];

    foreach ($codes as $index => $code) {
        $expectedLen = $index + 1;
        $html = view('pdf.stickers.cassette_sticker', [
            'labels' => [
                [
                    'cutting_code' => $code,
                    'specimen_code' => 'CX-3647-11-2026',
                    'patient_name' => 'Ana Carlota',
                    'laboratory_name' => 'Laboratorio Patolab',
                ],
            ],
            'arialNarrowBase64' => '',
        ])->render();

        expect($html)->toContain("cutting-col len-{$expectedLen}")
            ->and($html)->toContain(">{$code}<");
    }
});

test('specimen sticker blade view sets dynamic badge classes based on 1 to 4 characters', function () {
    $codes = ['A', 'AB', 'ABC', 'ABCD'];

    foreach ($codes as $index => $code) {
        $expectedLen = $index + 1;
        $html = view('pdf.stickers.specimen_sticker', [
            'labels' => [
                [
                    'code' => 'CX-3647-11-2026',
                    'laboratory_name' => 'Laboratorio Patolab',
                    'biopsy_number' => 'BX-2026-0045',
                    'marker_name' => 'HER2',
                    'name_line_1' => 'Ana Carlota',
                    'name_line_2' => 'Reyes',
                    'cutting_code' => $code,
                    'qr_data_uri' => 'data:image/png;base64,mock',
                ],
            ],
            'arialNarrowBase64' => '',
        ])->render();

        expect($html)->toContain("cutting-badge len-{$expectedLen}")
            ->and($html)->toContain("has-cutting-{$expectedLen}")
            ->and($html)->toContain(">{$code}<");
    }
});

test('cutting code controller allows creating cutting codes up to 4 characters', function () {
    $managePermission = Permission::create(['slug' => 'cutting_codes.create', 'name' => 'Crear Códigos']);
    $this->user->role->permissions()->attach($managePermission);

    $response = $this->actingAs($this->user)
        ->post('/cutting-codes', [
            'code' => 'ABCD',
            'color' => '#3b82f6',
        ]);

    $response->assertRedirect();
    $this->assertDatabaseHas('cutting_codes', [
        'code' => 'ABCD',
        'color' => '#3b82f6',
    ]);
});

test('specimen sticker endpoint generates pdf for all cuttings when all_cuttings is true', function () {
    $codeA = CuttingCode::create(['code' => 'A', 'color' => '#ffffff']);
    $codeB = CuttingCode::create(['code' => 'B', 'color' => '#ffffff']);

    Cutting::create([
        'code_id' => $codeA->id,
        'specimen_id' => $this->specimen->id,
        'status' => 'processing',
        'responsible_id' => $this->user->id,
        'number_of_cuttings' => 1,
        'description' => 'Corte A',
        'cuttings_description' => '1x1',
        'is_new_cut' => false,
    ]);

    Cutting::create([
        'code_id' => $codeB->id,
        'specimen_id' => $this->specimen->id,
        'status' => 'processing',
        'responsible_id' => $this->user->id,
        'number_of_cuttings' => 1,
        'description' => 'Corte B',
        'cuttings_description' => '1x1',
        'is_new_cut' => false,
    ]);

    $mockService = Mockery::mock(StickerPdfService::class);
    $mockService->shouldReceive('generateSpecimenStickers')
        ->once()
        ->with(
            Mockery::on(function ($items) {
                return $items instanceof Collection
                    && $items->count() === 2
                    && $items[0]['cutting_code'] === 'A'
                    && $items[1]['cutting_code'] === 'B';
            }),
            null,
            true,
            'Laboratorio Patolab',
            null,
            null
        )
        ->andReturn('%PDF-1.4 mock all cuttings pdf');

    $this->app->instance(StickerPdfService::class, $mockService);

    $response = $this->actingAs($this->user)
        ->postJson('/stickers/specimens', [
            'specimen_ids' => [$this->specimen->id],
            'type' => 'muestra',
            'all_cuttings' => true,
            'laboratory_name' => 'Laboratorio Patolab',
        ]);

    $response->assertStatus(200);
    $response->assertHeader('Content-Type', 'application/pdf');
    expect($response->getContent())->toBe('%PDF-1.4 mock all cuttings pdf');
});

test('specimen sticker endpoint generates pdf for specific cutting_ids', function () {
    $codeC = CuttingCode::create(['code' => 'C', 'color' => '#ffffff']);
    $cutting = Cutting::create([
        'code_id' => $codeC->id,
        'specimen_id' => $this->specimen->id,
        'status' => 'processing',
        'responsible_id' => $this->user->id,
        'number_of_cuttings' => 1,
        'description' => 'Corte C',
        'cuttings_description' => '1x1',
        'is_new_cut' => false,
    ]);

    $mockService = Mockery::mock(StickerPdfService::class);
    $mockService->shouldReceive('generateSpecimenStickers')
        ->once()
        ->with(
            Mockery::on(function ($items) {
                return $items instanceof Collection
                    && $items->count() === 1
                    && $items[0]['cutting_code'] === 'C';
            }),
            null,
            true,
            'Laboratorio Patolab',
            null,
            null
        )
        ->andReturn('%PDF-1.4 mock cutting_ids pdf');

    $this->app->instance(StickerPdfService::class, $mockService);

    $response = $this->actingAs($this->user)
        ->postJson('/stickers/specimens', [
            'cutting_ids' => [$cutting->id],
            'type' => 'muestra',
            'laboratory_name' => 'Laboratorio Patolab',
        ]);

    $response->assertStatus(200);
    $response->assertHeader('Content-Type', 'application/pdf');
    expect($response->getContent())->toBe('%PDF-1.4 mock cutting_ids pdf');
});

test('specimen sticker endpoint generates pdf with preview_data containing multiple cuttings', function () {
    $mockService = Mockery::mock(StickerPdfService::class);
    $mockService->shouldReceive('generateSpecimenStickers')
        ->once()
        ->with(
            Mockery::on(function ($data) {
                return is_array($data)
                    && count($data) === 2
                    && $data[0]['cutting_code'] === 'AB'
                    && $data[1]['cutting_code'] === 'CD';
            }),
            null,
            true,
            'Laboratorio Patolab',
            'BX-2026-0045',
            'HER2'
        )
        ->andReturn('%PDF-1.4 mock preview data pdf');

    $this->app->instance(StickerPdfService::class, $mockService);

    $response = $this->actingAs($this->user)
        ->postJson('/stickers/specimens', [
            'preview_data' => [
                [
                    'sequence_code' => 'CX-3647-11-2026',
                    'customer_name' => 'Ana Carlota Reyes',
                    'cutting_code' => 'AB',
                ],
                [
                    'sequence_code' => 'CX-3647-11-2026',
                    'customer_name' => 'Ana Carlota Reyes',
                    'cutting_code' => 'CD',
                ],
            ],
            'type' => 'muestra',
            'laboratory_name' => 'Laboratorio Patolab',
            'biopsy_number' => 'BX-2026-0045',
            'marker_name' => 'HER2',
        ]);

    $response->assertStatus(200);
    $response->assertHeader('Content-Type', 'application/pdf');
    expect($response->getContent())->toBe('%PDF-1.4 mock preview data pdf');
});

test('stickers data endpoint returns specimen info, cuttings, and laboratories', function () {
    $code1 = CuttingCode::create(['code' => 'ABCD', 'color' => '#ffffff']);
    $cutting1 = Cutting::create([
        'specimen_id' => $this->specimen->id,
        'code_id' => $code1->id,
        'status' => 'processing',
        'responsible_id' => $this->user->id,
        'number_of_cuttings' => 1,
        'description' => 'Corte prueba 1',
        'cuttings_description' => '1x1',
        'is_new_cut' => false,
    ]);

    $response = $this->actingAs($this->user)
        ->getJson('/stickers/data?specimen_ids[]='.$this->specimen->id);

    $response->assertStatus(200);
    $response->assertJsonStructure([
        'specimens' => [
            '*' => ['id', 'sequence_code', 'customer_name', 'cuttings'],
        ],
        'cuttings',
        'laboratories',
    ]);

    $specimens = $response->json('specimens');
    expect($specimens)->toHaveCount(1)
        ->and($specimens[0]['sequence_code'])->toBe('BX-0150-01-12')
        ->and($specimens[0]['customer_name'])->toBe('Carlos Herminio Perez Mendoza')
        ->and($specimens[0]['cuttings'])->toHaveCount(1)
        ->and($specimens[0]['cuttings'][0]['code'])->toBe('ABCD');
});

test('stickers data endpoint resolves specimen when only cutting_id is passed', function () {
    $code = CuttingCode::create(['code' => 'X1', 'color' => '#ffffff']);
    $cutting = Cutting::create([
        'specimen_id' => $this->specimen->id,
        'code_id' => $code->id,
        'status' => 'processing',
        'responsible_id' => $this->user->id,
        'number_of_cuttings' => 1,
        'description' => 'Solo corte',
        'cuttings_description' => '1x1',
        'is_new_cut' => false,
    ]);

    $response = $this->actingAs($this->user)
        ->getJson('/stickers/data?cutting_id='.$cutting->id);

    $response->assertStatus(200);
    $cuttings = $response->json('cuttings');
    $specimens = $response->json('specimens');

    expect($cuttings)->toHaveCount(1)
        ->and($cuttings[0]['cutting_code'])->toBe('X1')
        ->and($specimens)->toHaveCount(1)
        ->and($specimens[0]['id'])->toBe($this->specimen->id);
});

test('specimen sticker blade view auto-adjusts line count class and omits empty editable rows', function () {
    $baseLabel = [
        'code' => 'CXL-5773-12-2026',
        'laboratory_name' => 'PATOLAB',
        'name_line_1' => 'Gladis Oneida',
        'name_line_2' => 'Portillo Lara',
        'cutting_code' => null,
        'qr_data_uri' => 'data:image/png;base64,mock',
    ];

    $htmlTwoLines = view('pdf.stickers.specimen_sticker', [
        'labels' => [
            array_merge($baseLabel, ['biopsy_number' => '', 'marker_name' => '   ']),
        ],
        'arialNarrowBase64' => '',
    ])->render();

    expect($htmlTwoLines)->toContain('sticker-page lines-2')
        ->and($htmlTwoLines)->not->toContain('<div class="line-biopsy">')
        ->and($htmlTwoLines)->not->toContain('<div class="line-marker">');

    $htmlThreeLines = view('pdf.stickers.specimen_sticker', [
        'labels' => [
            array_merge($baseLabel, ['biopsy_number' => 'BX-2026-0045', 'marker_name' => '']),
        ],
        'arialNarrowBase64' => '',
    ])->render();

    expect($htmlThreeLines)->toContain('sticker-page lines-3')
        ->and($htmlThreeLines)->toContain('<div class="line-biopsy">BX-2026-0045</div>')
        ->and($htmlThreeLines)->not->toContain('<div class="line-marker">');

    $htmlFourLines = view('pdf.stickers.specimen_sticker', [
        'labels' => [
            array_merge($baseLabel, ['biopsy_number' => 'BX-2026-0045', 'marker_name' => 'HER2']),
        ],
        'arialNarrowBase64' => '',
    ])->render();

    expect($htmlFourLines)->toContain('sticker-page lines-4')
        ->and($htmlFourLines)->toContain('<div class="line-biopsy">BX-2026-0045</div>')
        ->and($htmlFourLines)->toContain('<div class="line-marker">HER2</div>');
});
