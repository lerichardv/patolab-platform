<?php

use App\Models\Customer;
use App\Models\Department;
use App\Models\Municipality;
use App\Models\Priority;
use App\Models\Referrer;
use App\Models\ReferrerType;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenReport;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Services\ReportDeduplicationService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->department = Department::create([
        'name' => 'Cortés',
        'code' => '05',
    ]);

    $this->municipality = Municipality::create([
        'department_id' => $this->department->id,
        'name' => 'San Pedro Sula',
        'code' => '0501',
    ]);

    $this->customer = Customer::factory()->create([
        'state' => $this->department->id,
        'city' => $this->municipality->id,
        'name' => 'Jane Doe',
        'active' => true,
    ]);

    $this->specimenType = SpecimenType::create([
        'name' => 'Biopsia',
    ]);

    $this->examination = SpecimenTypeExamination::create([
        'specimen_type' => $this->specimenType->id,
        'name' => 'Examen General',
        'code' => 'EG',
    ]);

    $this->category = SpecimenCategory::create([
        'name' => 'Categoría A',
        'quantity' => 1,
    ]);

    $this->referrerType = ReferrerType::create([
        'name' => 'Clínica',
    ]);

    $this->referrer = Referrer::create([
        'name' => 'Dr. House',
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
        'sequence_code' => 'DEDUP-001-2026',
        'customer' => $this->customer->id,
        'specimen_type' => $this->specimenType->id,
        'specimen_type_examination' => $this->examination->id,
        'specimen_category' => $this->category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $this->priority->id,
        'status' => 'received',
        'access_token' => 'token-dedup',
        'delivery_token' => 'del-dedup',
    ]);
});

test('deduplicates exact 2x repeated HTML content', function () {
    $service = new ReportDeduplicationService;

    $single = '<p>Se recibe espécimen fijado en formol.</p><div data-columns="2" class="image-grid"><img src="/storage/img1.jpg"></div><p>Diagnóstico descriptivo.</p>';
    $duplicated = $single.$single;

    $result = $service->deduplicateHtml($duplicated);
    expect($result)->toBe($single);
});

test('deduplicates consecutive identical image grid blocks', function () {
    $service = new ReportDeduplicationService;

    $grid = '<div data-columns="2" class="image-grid"><img src="/storage/sample1.jpg"><img src="/storage/sample2.jpg"></div>';
    $html = '<p>Introducción.</p>'.$grid.$grid.'<p>Conclusión detallada del informe.</p>';

    $result = $service->deduplicateHtml($html);
    expect($result)->toBe('<p>Introducción.</p>'.$grid.'<p>Conclusión detallada del informe.</p>');
});

test('leaves non-duplicated content unchanged', function () {
    $service = new ReportDeduplicationService;

    $normal = '<p>Párrafo uno.</p><p>Párrafo dos completamente diferente con suficiente longitud.</p>';
    $result = $service->deduplicateHtml($normal);

    expect($result)->toBe($normal);
});

test('deduplicates report model and clears yjs state on fix mode', function () {
    $service = new ReportDeduplicationService;

    $single = '<p>Descripción macroscópica detallada del tejido remitido.</p><div data-columns="2" class="image-grid"><img src="/pic.jpg"></div>';
    $duplicated = $single.$single;

    $report = SpecimenReport::create([
        'specimen_id' => $this->specimen->id,
        'report_date' => '2026-11-30',
        'macroscopy_html' => $duplicated,
        'microscopy_html' => '<p>Normal microscopy text.</p>',
        'diagnosis_html' => '',
        'yjs_macroscopy_state' => 'corrupted-binary-state-12345',
        'yjs_microscopy_state' => 'valid-binary-state',
    ]);

    // Test dry-run: should detect but not modify DB
    $dryRunResult = $service->deduplicateReport($report, dryRun: true);
    expect($dryRunResult['changed'])->toBeTrue();
    expect($report->fresh()->macroscopy_html)->toBe($duplicated);
    expect($report->fresh()->yjs_macroscopy_state)->toBe('corrupted-binary-state-12345');

    // Test live fix: should clean HTML and clear Yjs state
    $fixResult = $service->deduplicateReport($report, dryRun: false);
    expect($fixResult['changed'])->toBeTrue();
    expect($report->fresh()->macroscopy_html)->toBe($single);
    expect($report->fresh()->yjs_macroscopy_state)->toBeNull();
    // microscopy was not duplicated, so state remains untouched
    expect($report->fresh()->yjs_microscopy_state)->toBe('valid-binary-state');
});

test('artisan command editor:deduplicate-reports scans and fixes corrupted reports', function () {
    $single = '<p>Párrafo de biopsia con descripción extensa de patología.</p>';
    $duplicated = $single.$single;

    $report = SpecimenReport::create([
        'specimen_id' => $this->specimen->id,
        'report_date' => '2026-11-30',
        'macroscopy_html' => $duplicated,
        'yjs_macroscopy_state' => 'binary-state-blob',
    ]);

    // Run dry-run via artisan
    $this->artisan('editor:deduplicate-reports', ['--report' => $report->id])
        ->expectsOutputToContain('DRY RUN')
        ->assertSuccessful();

    expect($report->fresh()->macroscopy_html)->toBe($duplicated);

    // Run fix via artisan
    $this->artisan('editor:deduplicate-reports', ['--report' => $report->id, '--fix' => true])
        ->expectsOutputToContain('Successfully deduplicated 1 report(s)')
        ->assertSuccessful();

    expect($report->fresh()->macroscopy_html)->toBe($single);
    expect($report->fresh()->yjs_macroscopy_state)->toBeNull();
});
