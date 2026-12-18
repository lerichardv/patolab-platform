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
use App\Services\ReportPaginator;
use App\Services\ReportPdfService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;

uses(RefreshDatabase::class);

beforeEach(function () {
    Storage::fake('public');

    $pathologistRole = Role::firstOrCreate(
        ['slug' => 'pathologist'],
        ['name' => 'Patólogo']
    );

    $this->user = User::factory()->create([
        'role_id' => $pathologistRole->id,
    ]);

    $department = Department::create([
        'name' => 'Cortés',
        'code' => '05',
    ]);

    $municipality = Municipality::create([
        'department_id' => $department->id,
        'name' => 'San Pedro Sula',
        'code' => '0501',
    ]);

    $this->customer = Customer::factory()->create([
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

    $this->referrer = Referrer::create([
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
        'addendum_html' => '<p>Nota adicional del addendum</p>',
    ]);

    $this->specimen = Specimen::create([
        'sequence_code' => 'BX-9050-12-2026',
        'customer' => $this->customer->id,
        'specimen_type' => $specimenType->id,
        'specimen_type_examination' => $examination->id,
        'specimen_category' => $category->id,
        'referrer' => $this->referrer->id,
        'priority_id' => $priority->id,
        'status' => 'microscopic_review',
        'report_id' => $this->report->id,
    ]);

    $this->specimen->users()->attach($this->user->id, [
        'macroscopy_access' => true,
        'microscopy_access' => true,
    ]);
});

test('report editor save persists english_header_footer and addendum_show_header', function () {
    $response = $this->actingAs($this->user)
        ->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
            'english_header_footer' => true,
            'addendum_show_header' => true,
        ]);

    $response->assertOk();

    $this->report->refresh();
    expect($this->report->english_header_footer)->toBeTrue()
        ->and($this->report->addendum_show_header)->toBeTrue();
});

test('addendum heading toggle controls ADDENDUM section-header in paginator and pdf html', function () {
    $pagesWithHeading = ReportPaginator::paginate(
        $this->specimen,
        $this->report,
        $this->customer,
        $this->referrer,
        true
    );

    expect($pagesWithHeading)->toHaveCount(2);
    expect(collect($pagesWithHeading[1])->pluck('type'))->toContain('section-header')
        ->and(collect($pagesWithHeading[1])->pluck('type'))->not->toContain('patient-card');

    $this->report->update(['headings_toggles' => ['addendum_html' => false]]);
    $this->report->refresh();

    $pagesWithoutHeading = ReportPaginator::paginate(
        $this->specimen,
        $this->report,
        $this->customer,
        $this->referrer,
        true
    );

    expect($pagesWithoutHeading)->toHaveCount(2);
    expect(collect($pagesWithoutHeading[1])->pluck('type'))->not->toContain('section-header')
        ->and(collect($pagesWithoutHeading[1])->pluck('type'))->not->toContain('patient-card');

    $pdfHtml = app(ReportPdfService::class)->buildHtmlContent($this->specimen->fresh());
    expect($pdfHtml)->not->toContain('<div class="section-header-title">ADDENDUM</div>');
});

test('report editor save persists is_positive as positive, negative, non_diagnostic, or null', function () {
    $this->actingAs($this->user)
        ->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
            'is_positive' => 'positive',
        ])
        ->assertOk();

    expect($this->report->fresh()->is_positive)->toBe('positive');

    $this->actingAs($this->user)
        ->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
            'is_positive' => 'negative',
        ])
        ->assertOk();

    expect($this->report->fresh()->is_positive)->toBe('negative');

    $this->actingAs($this->user)
        ->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
            'is_positive' => 'non_diagnostic',
        ])
        ->assertOk();

    expect($this->report->fresh()->is_positive)->toBe('non_diagnostic');

    $this->actingAs($this->user)
        ->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
            'is_positive' => null,
        ])
        ->assertOk();

    expect($this->report->fresh()->is_positive)->toBeNull();
});

test('addendum page includes pathologist signature independently of addendum heading without affecting content before addendum', function () {
    $this->specimen->load('users');

    $pagesBefore = ReportPaginator::paginate(
        $this->specimen,
        $this->report,
        $this->customer,
        $this->referrer,
        true
    );

    expect($pagesBefore)->toHaveCount(2);
    expect(collect($pagesBefore[0])->pluck('type'))->toContain('signature')
        ->and(collect($pagesBefore[1])->pluck('type'))->not->toContain('signature');

    $this->actingAs($this->user)
        ->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
            'addendum_show_signature' => true,
            'headings_toggles' => ['addendum_html' => false],
        ])
        ->assertOk();

    $this->report->refresh();
    expect($this->report->addendum_show_signature)->toBeTrue();

    $pagesWithSig = ReportPaginator::paginate(
        $this->specimen,
        $this->report,
        $this->customer,
        $this->referrer,
        true
    );

    expect($pagesWithSig)->toHaveCount(2);
    expect(collect($pagesWithSig[0])->pluck('type'))->toContain('signature')
        ->and(collect($pagesWithSig[1])->pluck('type'))->not->toContain('section-header')
        ->and(collect($pagesWithSig[1])->pluck('type'))->toContain('signature');

    $pdfHtml = app(ReportPdfService::class)->buildHtmlContent($this->specimen->fresh());
    expect(substr_count($pdfHtml, 'signatures-container'))->toBe(2);
});

test('pdf html renders header, patient metadata, signature date, and footer in english when enabled', function () {
    $service = app(ReportPdfService::class);

    $spanishHtml = $service->buildHtmlContent($this->specimen->fresh());
    expect($spanishHtml)
        ->toContain('INFORME DE ANATOMÍA PATOLÓGICA')
        ->toContain('Calidad diagnóstica a su servicio')
        ->toContain('Este reporte contiene información médica confidencial.')
        ->toContain('Nombre:')
        ->toContain('FECHA:');

    $this->report->update(['english_header_footer' => true]);

    $englishHtml = $service->buildHtmlContent($this->specimen->fresh());
    expect($englishHtml)
        ->toContain('ANATOMIC PATHOLOGY REPORT')
        ->toContain('Diagnostic quality at your service')
        ->toContain('This report contains confidential medical information.')
        ->toContain('Name:')
        ->toContain('DATE:')
        ->toContain('Page 1 of 2');
});
