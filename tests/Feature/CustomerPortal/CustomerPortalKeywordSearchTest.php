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
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

beforeEach(function () {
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
        'name' => 'Cliente Portal Prueba',
        'active' => true,
        'portal_access' => true,
    ]);

    $this->otherCustomer = Customer::factory()->create([
        'state' => $department->id,
        'city' => $municipality->id,
        'name' => 'Otro Cliente',
        'active' => true,
        'portal_access' => true,
    ]);

    $specimenType = SpecimenType::create(['name' => 'Biopsia']);
    $examination = SpecimenTypeExamination::create([
        'specimen_type' => $specimenType->id,
        'name' => 'Biopsia Gástrica',
        'code' => 'BG',
    ]);
    $category = SpecimenCategory::create(['name' => 'Cat A', 'quantity' => 1]);
    $referrerType = ReferrerType::create(['name' => 'Clínica']);
    $referrer = Referrer::create([
        'name' => 'Dr. Referente',
        'referrer_type' => $referrerType->id,
        'active' => true,
    ]);
    $priority = Priority::create([
        'name' => 'Normal',
        'color' => '#3b82f6',
        'order' => 1,
        'active' => true,
    ]);

    $finalizedReport = SpecimenReport::create([
        'report_date' => now()->toDateString(),
        'diagnosis_html' => '<p>Adenocarcinoma gástrico moderadamente diferenciado</p>',
        'microscopy_html' => '<p>Infiltración glandular atípica</p>',
        'is_positive' => 'positive',
    ]);

    $this->finalizedSpecimen = Specimen::create([
        'sequence_code' => 'BX-1001-12-2026',
        'customer' => $this->customer->id,
        'specimen_type' => $specimenType->id,
        'specimen_type_examination' => $examination->id,
        'specimen_category' => $category->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'status' => 'finalized',
        'report_id' => $finalizedReport->id,
        'active' => true,
    ]);

    $draftReport = SpecimenReport::create([
        'report_date' => now()->toDateString(),
        'diagnosis_html' => '<p>Borrador secreto adenocarcinoma</p>',
    ]);

    $this->draftSpecimen = Specimen::create([
        'sequence_code' => 'BX-1002-12-2026',
        'customer' => $this->customer->id,
        'specimen_type' => $specimenType->id,
        'specimen_type_examination' => $examination->id,
        'specimen_category' => $category->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'status' => 'microscopic_review',
        'report_id' => $draftReport->id,
        'active' => true,
    ]);

    $otherReport = SpecimenReport::create([
        'report_date' => now()->toDateString(),
        'diagnosis_html' => '<p>Adenocarcinoma de otro cliente</p>',
    ]);

    Specimen::create([
        'sequence_code' => 'BX-9999-12-2026',
        'customer' => $this->otherCustomer->id,
        'specimen_type' => $specimenType->id,
        'specimen_type_examination' => $examination->id,
        'specimen_category' => $category->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'status' => 'finalized',
        'report_id' => $otherReport->id,
        'active' => true,
    ]);
});

test('customer portal stream searches finalized report content, returns ndjson snippets, and excludes drafts and other customers', function () {
    $response = $this->actingAs($this->customer, 'customer')
        ->get(route('customer-portal.specimens.stream', ['search' => 'adenocarcinoma']));

    $response->assertOk();
    $content = $response->streamedContent();
    $lines = array_values(array_filter(explode("\n", trim($content))));

    expect($lines)->toHaveCount(2);

    $first = json_decode($lines[0], true);
    $done = json_decode($lines[1], true);

    expect($first['type'])->toBe('result')
        ->and($first['data']['sequence_code'])->toBe('BX-1001-12-2026')
        ->and($first['data']['matched_field'])->toBe('Diagnóstico')
        ->and($first['data']['keyword_context'])->toContain('Adenocarcinoma')
        ->and($first['data']['report']['is_positive'])->toBe('positive')
        ->and($done['type'])->toBe('done')
        ->and($done['total'])->toBe(1);
});

test('customer portal filters specimens by category_id', function () {
    $otherCategory = SpecimenCategory::create(['name' => 'Cat B', 'quantity' => 2]);

    $this->actingAs($this->customer, 'customer')
        ->get(route('customer-portal.specimens.stream', ['category_id' => $otherCategory->id]))
        ->assertOk();

    $emptyContent = $this->actingAs($this->customer, 'customer')
        ->get(route('customer-portal.specimens.stream', ['category_id' => $otherCategory->id]))
        ->streamedContent();
    $emptyLines = array_values(array_filter(explode("\n", trim($emptyContent))));
    expect(json_decode($emptyLines[0], true)['total'])->toBe(0);

    $matchingContent = $this->actingAs($this->customer, 'customer')
        ->get(route('customer-portal.specimens.stream', ['category_id' => $this->finalizedSpecimen->specimen_category]))
        ->streamedContent();
    $matchingLines = array_values(array_filter(explode("\n", trim($matchingContent))));
    expect(end($matchingLines))->toContain('"total":2');
});
