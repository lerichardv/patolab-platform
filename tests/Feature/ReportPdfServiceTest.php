<?php

use App\Models\Customer;
use App\Models\Department;
use App\Models\Municipality;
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
use App\Services\ReportPdfService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;

uses(RefreshDatabase::class);

beforeEach(function () {
    Storage::fake('public');

    $this->pathologistRole = Role::firstOrCreate(
        ['slug' => 'pathologist'],
        ['name' => 'Patólogo']
    );

    $department = Department::create([
        'name' => 'Cortés',
        'code' => '05',
    ]);

    $municipality = Municipality::create([
        'department_id' => $department->id,
        'name' => 'San Pedro Sula',
        'code' => '0501',
    ]);

    $customer = Customer::factory()->create([
        'state' => $department->id,
        'city' => $municipality->id,
        'name' => 'Paciente Prueba',
        'active' => true,
    ]);

    $specimenType = SpecimenType::create([
        'name' => 'Biopsia',
    ]);

    $examination = SpecimenTypeExamination::create([
        'specimen_type' => $specimenType->id,
        'name' => 'Biopsia Gástrica',
        'code' => 'BG',
    ]);

    $category = SpecimenCategory::create([
        'name' => 'Categoría A',
        'quantity' => 1,
    ]);

    $referrerType = ReferrerType::create([
        'name' => 'Clínica',
    ]);

    $referrer = Referrer::create([
        'name' => 'Dra. Remitente',
        'referrer_type' => $referrerType->id,
        'active' => true,
    ]);

    $priority = Priority::create([
        'name' => 'Media',
        'color' => '#f59e0b',
        'order' => 1,
        'active' => true,
    ]);

    $this->report = SpecimenReport::create([
        'report_date' => now()->toDateString(),
        'finalization_date' => now()->toDateString(),
        'diagnosis_html' => '<p>Diagnóstico de prueba</p>',
        'macroscopy_html' => '<p>Macroscopía de prueba</p>',
        'microscopy_html' => '<p>Microscopía de prueba</p>',
    ]);

    $this->specimen = Specimen::create([
        'sequence_code' => 'BX-9001-12-2026',
        'customer' => $customer->id,
        'specimen_type' => $specimenType->id,
        'specimen_type_examination' => $examination->id,
        'specimen_category' => $category->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'report_id' => $this->report->id,
        'status' => 'microscopic_review',
        'access_token' => 'test-access-token',
        'delivery_token' => 'test-delivery-token',
    ]);
});

test('missing pathologist signature does not emit local http img url or stall pdf html rendering', function () {
    config()->set('app.url', 'http://localhost:8000');

    $pathologist = User::factory()->create([
        'role_id' => $this->pathologistRole->id,
        'user_signature' => 'signatures/non-existent-signature.png',
    ]);

    $this->specimen->users()->attach($pathologist->id, [
        'macroscopy_access' => true,
        'microscopy_access' => true,
    ]);

    $startedAt = microtime(true);
    $pages = [];
    $html = app(ReportPdfService::class)->buildHtmlContent($this->specimen, $pages);
    $elapsedSeconds = microtime(true) - $startedAt;

    expect($elapsedSeconds)->toBeLessThan(3.0)
        ->and($pages)->not->toBeEmpty()
        ->and($html)->not->toContain('non-existent-signature.png')
        ->and($html)->not->toContain('http://localhost:8000/storage/signatures/')
        ->and($html)->toContain($pathologist->name);
});

test('existing pathologist signature is inlined as base64 data uri in pdf html', function () {
    $tinyPng = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=');
    Storage::disk('public')->put('signatures/valid-signature.png', $tinyPng);

    $pathologist = User::factory()->create([
        'role_id' => $this->pathologistRole->id,
        'user_signature' => 'signatures/valid-signature.png',
    ]);

    $this->specimen->users()->attach($pathologist->id, [
        'macroscopy_access' => true,
        'microscopy_access' => true,
    ]);

    $pages = [];
    $html = app(ReportPdfService::class)->buildHtmlContent($this->specimen, $pages);

    expect($html)->toContain('data:image/png;base64,'.base64_encode($tinyPng))
        ->and($html)->not->toContain('/storage/signatures/valid-signature.png');
});

test('unresolved local images in report html are stripped while existing local images are inlined', function () {
    config()->set('app.url', 'http://localhost:8000');

    $tinyPng = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=');
    Storage::disk('public')->put('report-images/existing.png', $tinyPng);

    $this->report->update([
        'microscopy_html' => '<p>Antes</p>'
            .'<img src="http://localhost:8000/storage/report-images/missing.png" alt="missing" />'
            .'<img src="/storage/report-images/also-missing.png" alt="also missing">'
            .'<img src="http://localhost:8000/storage/report-images/existing.png" alt="existing" />'
            .'<p>Después</p>',
    ]);

    $startedAt = microtime(true);
    $pages = [];
    $html = app(ReportPdfService::class)->buildHtmlContent($this->specimen->fresh(), $pages);
    $elapsedSeconds = microtime(true) - $startedAt;

    expect($elapsedSeconds)->toBeLessThan(3.0)
        ->and($html)->not->toContain('missing.png')
        ->and($html)->not->toContain('also-missing.png')
        ->and($html)->toContain('data:image/png;base64,'.base64_encode($tinyPng))
        ->and($html)->toContain('Antes')
        ->and($html)->toContain('Después');
});
