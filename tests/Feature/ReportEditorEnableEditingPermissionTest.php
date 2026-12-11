<?php

use App\Models\Customer;
use App\Models\Department;
use App\Models\Municipality;
use App\Models\Permission;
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
use Database\Seeders\RolesSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Inertia\Testing\AssertableInertia as Assert;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->permission = Permission::firstOrCreate(
        ['slug' => 'report_editor.enable_editing'],
        ['name' => 'Activar Edición en Reportes Finalizados']
    );

    $this->adminRole = Role::firstOrCreate(
        ['slug' => 'admin'],
        ['name' => 'Administrador']
    );

    $this->roleWithPermission = Role::create([
        'name' => 'Asistente Editor',
        'slug' => 'assistant_editor_'.uniqid(),
    ]);
    $this->roleWithPermission->permissions()->sync([$this->permission->id]);

    $this->roleWithoutPermission = Role::create([
        'name' => 'Patólogo Restringido',
        'slug' => 'restricted_pathologist_'.uniqid(),
    ]);
    $this->roleWithoutPermission->permissions()->sync([]);

    $department = Department::firstOrCreate(['code' => '05'], ['name' => 'Cortés']);
    $municipality = Municipality::firstOrCreate(['code' => '0501'], ['department_id' => $department->id, 'name' => 'San Pedro Sula']);
    $customer = Customer::factory()->create(['state' => $department->id, 'city' => $municipality->id, 'active' => true]);
    $type = SpecimenType::create(['name' => 'Biopsia '.uniqid(), 'active' => true]);
    $exam = SpecimenTypeExamination::create([
        'specimen_type' => $type->id,
        'name' => 'Examen '.uniqid(),
        'code' => 'EX1',
        'active' => true,
    ]);
    $category = SpecimenCategory::create(['name' => 'Cat '.uniqid(), 'quantity' => 1, 'active' => true]);
    $refType = ReferrerType::firstOrCreate(['name' => 'Clínica']);
    $referrer = Referrer::create(['name' => 'Dr. Ref', 'referrer_type' => $refType->id, 'active' => true]);
    $priority = Priority::firstOrCreate(['name' => 'Media'], ['color' => '#f59e0b', 'order' => 1, 'active' => true]);

    $this->specimen = Specimen::create([
        'sequence_code' => 'BIO-'.random_int(1000, 9999).'-2026',
        'customer' => $customer->id,
        'specimen_type' => $type->id,
        'specimen_type_examination' => $exam->id,
        'specimen_category' => $category->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'status' => 'finalized',
        'finalized_at' => now(),
        'access_token' => 'tok-'.uniqid(),
        'delivery_token' => 'del-'.uniqid(),
    ]);

    $this->report = SpecimenReport::create([
        'specimen_id' => $this->specimen->id,
        'report_date' => '2026-12-01',
        'macroscopy_html' => '<p>Macro original</p>',
        'microscopy_html' => '<p>Micro original</p>',
        'diagnosis_html' => '<p>Diagnóstico original</p>',
    ]);

    $this->specimen->update(['report_id' => $this->report->id]);
});

test('migration and seeders register report_editor.enable_editing permission', function () {
    $this->seed(RolesSeeder::class);

    $permission = Permission::where('slug', 'report_editor.enable_editing')->first();
    $pathologistRole = Role::where('slug', 'pathologist')->first();

    expect($permission)->not->toBeNull()
        ->and($permission->name)->toBe('Activar Edición en Reportes Finalizados')
        ->and($pathologistRole)->not->toBeNull()
        ->and($pathologistRole->permissions()->where('slug', 'report_editor.enable_editing')->exists())->toBeTrue();
});

test('report editor show exposes report_editor.enable_editing only when granted by role or admin', function () {
    $assignedPathologistWithoutPerm = User::factory()->create(['role_id' => $this->roleWithoutPermission->id]);
    $this->specimen->users()->attach($assignedPathologistWithoutPerm->id, [
        'macroscopy_access' => true,
        'microscopy_access' => true,
    ]);

    $assistantWithPerm = User::factory()->create(['role_id' => $this->roleWithPermission->id]);
    $admin = User::factory()->create(['role_id' => $this->adminRole->id]);

    $this->actingAs($assignedPathologistWithoutPerm)
        ->get(route('specimens.report-editor', $this->specimen->sequence_code))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('auth.permissions', fn ($perms) => ! collect($perms)->contains('report_editor.enable_editing'))
        );

    $this->actingAs($assistantWithPerm)
        ->get(route('specimens.report-editor', $this->specimen->sequence_code))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('auth.permissions', fn ($perms) => collect($perms)->contains('report_editor.enable_editing'))
        );

    $this->actingAs($admin)
        ->get(route('specimens.report-editor', $this->specimen->sequence_code))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->where('auth.permissions', fn ($perms) => collect($perms)->contains('report_editor.enable_editing'))
        );
});

test('assigned pathologist without report_editor.enable_editing is forbidden from editing finalized or delivered reports', function (string $status) {
    $this->specimen->update(['status' => $status]);

    $assignedPathologist = User::factory()->create(['role_id' => $this->roleWithoutPermission->id]);
    $this->specimen->users()->attach($assignedPathologist->id, [
        'macroscopy_access' => true,
        'microscopy_access' => true,
    ]);

    $this->actingAs($assignedPathologist);

    $this->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
        'diagnosis_html' => '<p>Cambio no autorizado</p>',
    ])->assertForbidden();

    $this->post(route('specimens.report-editor.update-date', $this->specimen->sequence_code), [
        'report_date' => '2026-12-05',
    ])->assertForbidden();

    $this->postJson(route('specimens.report-editor.upload-image', $this->specimen->sequence_code), [
        'image' => UploadedFile::fake()->image('slide.jpg'),
    ])->assertForbidden();

    $this->postJson(route('specimens.report-editor.update-products', $this->specimen->sequence_code), [
        'insumos' => [],
    ])->assertForbidden();

    $this->postJson(route('specimens.report-editor.generate-temp-pdf', $this->specimen->sequence_code))
        ->assertForbidden();

    expect($this->report->fresh()->diagnosis_html)->toBe('<p>Diagnóstico original</p>');
})->with(['finalized', 'delivered']);

test('non-pathologist user with report_editor.enable_editing can edit finalized and delivered reports without assignment', function (string $status) {
    $pdfServiceMock = Mockery::mock(ReportPdfService::class);
    $pdfServiceMock->shouldReceive('generateAndStoreReport')->andReturn('reports/updated.pdf');
    app()->instance(ReportPdfService::class, $pdfServiceMock);

    $this->specimen->update(['status' => $status]);

    $assistantWithPerm = User::factory()->create(['role_id' => $this->roleWithPermission->id]);

    $this->actingAs($assistantWithPerm);

    $this->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
        'macroscopy_html' => '<p>Macro editada</p>',
        'microscopy_html' => '<p>Micro editada</p>',
        'diagnosis_html' => '<p>Diagnóstico editado</p>',
    ])->assertOk()->assertJsonPath('status', 'success');

    $this->post(route('specimens.report-editor.update-date', $this->specimen->sequence_code), [
        'report_date' => '2026-12-09',
    ])->assertRedirect();

    $this->report->refresh();
    $this->specimen->refresh();

    expect($this->report->macroscopy_html)->toBe('<p>Macro editada</p>')
        ->and($this->report->microscopy_html)->toBe('<p>Micro editada</p>')
        ->and($this->report->diagnosis_html)->toBe('<p>Diagnóstico editado</p>')
        ->and($this->report->report_date->toDateString())->toBe('2026-12-09')
        ->and($this->specimen->status)->toBe($status);
})->with(['finalized', 'delivered']);

test('non-finalized reports still follow normal assignment rules regardless of report_editor.enable_editing', function () {
    $this->specimen->update(['status' => 'microscopic_review']);

    $assignedWithoutPerm = User::factory()->create(['role_id' => $this->roleWithoutPermission->id]);
    $this->specimen->users()->attach($assignedWithoutPerm->id, [
        'macroscopy_access' => true,
        'microscopy_access' => true,
    ]);

    $unassignedWithPerm = User::factory()->create(['role_id' => $this->roleWithPermission->id]);

    // Assigned user without enable_editing permission can still edit non-finalized reports
    $this->actingAs($assignedWithoutPerm)
        ->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
            'diagnosis_html' => '<p>Editado en revisión</p>',
        ])
        ->assertOk();

    // Unassigned user WITH enable_editing permission cannot edit non-finalized reports
    $this->actingAs($unassignedWithPerm)
        ->postJson(route('specimens.report-editor.save', $this->specimen->sequence_code), [
            'diagnosis_html' => '<p>No permitido antes de finalizar</p>',
        ])
        ->assertForbidden();

    expect($this->report->fresh()->diagnosis_html)->toBe('<p>Editado en revisión</p>');
});
