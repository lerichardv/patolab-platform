<?php

use App\Models\AttendanceRecord;
use App\Models\AuditLog;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;

uses(RefreshDatabase::class);

function makeUserActivityTestUser(string $roleSlug, array $permissionSlugs): User
{
    $role = Role::create([
        'name' => ucfirst($roleSlug),
        'slug' => $roleSlug.'_'.uniqid(),
    ]);

    $permIds = [];
    foreach ($permissionSlugs as $slug) {
        $perm = Permission::firstOrCreate(
            ['slug' => $slug],
            ['name' => $slug]
        );
        $permIds[] = $perm->id;
    }

    $role->permissions()->sync($permIds);

    return User::factory()->create([
        'role_id' => $role->id,
        'active' => true,
    ]);
}

function createAuditEntry(array $attributes, string $createdAt): AuditLog
{
    $log = AuditLog::create(array_merge([
        'audit_session_code' => 'sess_'.uniqid(),
        'action' => 'update',
        'table' => 'specimen',
        'row_id' => 101,
        'column' => 'status',
        'old_value' => 'in_progress',
        'new_value' => 'finished',
        'origin' => 'system',
    ], $attributes));

    $log->forceFill([
        'created_at' => $createdAt,
        'updated_at' => $createdAt,
    ])->saveQuietly();

    return $log;
}

test('user without reports.user_activity.view receives 403 on index and export', function () {
    $user = makeUserActivityTestUser('no_activity_report', ['reports.view']);

    $this->actingAs($user)
        ->get(route('reports.user-activity.index'))
        ->assertForbidden();

    $this->actingAs($user)
        ->get(route('reports.user-activity.export'))
        ->assertForbidden();
});

test('user activity report groups audit rows by session and filters accurately by user and date-time range', function () {
    $viewer = makeUserActivityTestUser('activity_viewer', ['reports.user_activity.view']);
    $targetUser = User::factory()->create(['name' => 'Carlos Overtime', 'employee_code' => '0051', 'active' => true]);
    $otherUser = User::factory()->create(['name' => 'Elena Otro', 'employee_code' => '0052', 'active' => true]);

    // 2 column updates in the SAME session inside overtime window (18:15) -> should group into 1 event
    createAuditEntry([
        'audit_session_code' => 'overtime_sess_1',
        'user' => $targetUser->id,
        'table' => 'specimen',
        'row_id' => 500,
        'column' => 'status',
        'old_value' => 'in_progress',
        'new_value' => 'finished',
    ], '2026-12-10 18:15:00');

    createAuditEntry([
        'audit_session_code' => 'overtime_sess_1',
        'user' => $targetUser->id,
        'table' => 'specimen',
        'row_id' => 500,
        'column' => 'diagnosis',
        'old_value' => 'Pendiente',
        'new_value' => 'Benigno',
    ], '2026-12-10 18:15:00');

    // Second event inside overtime window (19:40)
    createAuditEntry([
        'audit_session_code' => 'overtime_sess_2',
        'user' => $targetUser->id,
        'action' => 'create',
        'table' => 'specimen_reports',
        'row_id' => 77,
        'column' => 'microscopy_html',
        'old_value' => null,
        'new_value' => '<p>Cortes histológicos sin alteraciones.</p>',
    ], '2026-12-10 19:40:00');

    // Event BEFORE the time window (10:30) -> must be excluded
    createAuditEntry([
        'audit_session_code' => 'morning_sess',
        'user' => $targetUser->id,
        'table' => 'specimen',
        'row_id' => 501,
    ], '2026-12-10 10:30:00');

    // Event by OTHER user inside window -> must be excluded when filtering by targetUser
    createAuditEntry([
        'audit_session_code' => 'other_user_sess',
        'user' => $otherUser->id,
        'table' => 'specimen',
        'row_id' => 502,
    ], '2026-12-10 18:30:00');

    // Attendance record for targetUser on the same day with 3.00h overtime
    AttendanceRecord::create([
        'user_id' => $targetUser->id,
        'work_date' => '2026-12-10',
        'entry_type' => 'work',
        'clock_in_at' => '2026-12-10 08:00:00',
        'clock_out_at' => '2026-12-10 20:00:00',
        'regular_hours' => 8.00,
        'overtime_25_hours' => 2.00,
        'overtime_50_hours' => 1.00,
    ]);

    $this->actingAs($viewer)
        ->get(route('reports.user-activity.index', [
            'user_id' => $targetUser->id,
            'date_from' => '2026-12-10',
            'date_to' => '2026-12-10',
            'time_from' => '17:00',
            'time_to' => '20:30',
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->component('reports/user-activity/index')
            ->loadDeferredProps(fn (Assert $reload) => $reload
                ->where('report.kpis.total_events', 2)
                ->where('report.kpis.creates_count', 1)
                ->where('report.kpis.updates_count', 1)
                ->where('report.kpis.total_overtime_hours', 3)
                ->where('report.kpis.active_span_minutes', 85)
                ->has('report.events.data', 2)
                ->where('report.events.data.0.audit_session_code', 'overtime_sess_2')
                ->where('report.events.data.1.audit_session_code', 'overtime_sess_1')
                ->where('report.events.data.1.fields_count', 2)
                ->has('report.attendance_records', 1)
            )
        );
});

test('daily_time_window filters after-hours events across multiple dates while excluding daytime work', function () {
    $viewer = makeUserActivityTestUser('daily_window_viewer', ['reports.user_activity.view']);
    $employee = User::factory()->create(['active' => true]);

    // Dec 8 at 18:30 (included)
    createAuditEntry([
        'audit_session_code' => 'dec8_after_hours',
        'user' => $employee->id,
    ], '2026-12-08 18:30:00');

    // Dec 9 at 11:00 (excluded — daytime)
    createAuditEntry([
        'audit_session_code' => 'dec9_daytime',
        'user' => $employee->id,
    ], '2026-12-09 11:00:00');

    // Dec 10 at 19:15 (included)
    createAuditEntry([
        'audit_session_code' => 'dec10_after_hours',
        'user' => $employee->id,
    ], '2026-12-10 19:15:00');

    $this->actingAs($viewer)
        ->get(route('reports.user-activity.index', [
            'user_id' => $employee->id,
            'date_from' => '2026-12-08',
            'date_to' => '2026-12-10',
            'time_from' => '17:00',
            'time_to' => '22:00',
            'daily_time_window' => '1',
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->loadDeferredProps(fn (Assert $reload) => $reload
                ->where('report.kpis.total_events', 2)
                ->has('report.events.data', 2)
                ->where('report.events.data.0.audit_session_code', 'dec10_after_hours')
                ->where('report.events.data.1.audit_session_code', 'dec8_after_hours')
            )
        );
});

test('user activity report redacts salary fields without users.view_salaries and exposes them with permission', function () {
    $viewerNoSalary = makeUserActivityTestUser('act_no_sal', ['reports.user_activity.view']);
    $viewerWithSalary = makeUserActivityTestUser('act_with_sal', ['reports.user_activity.view', 'users.view_salaries']);

    createAuditEntry([
        'audit_session_code' => 'salary_change_sess',
        'user' => $viewerWithSalary->id,
        'table' => 'users',
        'row_id' => $viewerNoSalary->id,
        'column' => 'monthly_salary',
        'old_value' => '20000.00',
        'new_value' => '25000.00',
    ], '2026-12-10 18:00:00');

    $params = [
        'user_id' => $viewerWithSalary->id,
        'date_from' => '2026-12-10',
        'date_to' => '2026-12-10',
        'time_from' => '17:00',
        'time_to' => '19:00',
    ];

    $this->actingAs($viewerNoSalary)
        ->get(route('reports.user-activity.index', $params))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->loadDeferredProps(fn (Assert $reload) => $reload
                ->where('report.events.data.0.changes.0.old_value', '••••••')
                ->where('report.events.data.0.changes.0.new_value', '••••••')
            )
        );

    $this->actingAs($viewerWithSalary)
        ->get(route('reports.user-activity.index', $params))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->loadDeferredProps(fn (Assert $reload) => $reload
                ->where('report.events.data.0.changes.0.old_value', '20000.00')
                ->where('report.events.data.0.changes.0.new_value', '25000.00')
            )
        );
});

test('authorized user can export user activity report to excel', function () {
    $viewer = makeUserActivityTestUser('act_exporter', ['reports.user_activity.view']);

    createAuditEntry([
        'audit_session_code' => 'export_sess_1',
        'user' => $viewer->id,
        'table' => 'specimen',
        'row_id' => 10,
    ], '2026-12-10 18:45:00');

    $response = $this->actingAs($viewer)
        ->get(route('reports.user-activity.export', [
            'user_id' => $viewer->id,
            'date_from' => '2026-12-10',
            'date_to' => '2026-12-10',
            'time_from' => '17:00',
            'time_to' => '21:00',
        ]))
        ->assertOk();

    expect($response->headers->get('content-type'))
        ->toContain('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});

test('json fields like sections_order, headings_toggles, and quoted iso dates are translated into plain medical Spanish', function () {
    $viewer = makeUserActivityTestUser('act_spanish', ['reports.user_activity.view']);

    createAuditEntry([
        'audit_session_code' => 'json_report_sess',
        'user' => $viewer->id,
        'table' => 'specimen_reports',
        'row_id' => 999,
        'column' => 'sections_order',
        'old_value' => json_encode([
            ['key' => 'clinical_details_html', 'order' => 1, 'active' => true],
            ['key' => 'diagnosis_html', 'order' => 2, 'active' => true],
            ['key' => 'addendum_html', 'order' => 3, 'active' => false],
        ]),
        'new_value' => json_encode([
            ['key' => 'clinical_details_html', 'order' => 1, 'active' => true],
            ['key' => 'diagnosis_html', 'order' => 2, 'active' => true],
            ['key' => 'addendum_html', 'order' => 3, 'active' => true],
        ]),
    ], '2026-12-10 18:10:00');

    createAuditEntry([
        'audit_session_code' => 'json_report_sess',
        'user' => $viewer->id,
        'table' => 'specimen_reports',
        'row_id' => 999,
        'column' => 'headings_toggles',
        'old_value' => json_encode(['legend_html' => true, 'diagnosis_html' => true]),
        'new_value' => json_encode(['legend_html' => false, 'diagnosis_html' => true]),
    ], '2026-12-10 18:10:00');

    createAuditEntry([
        'audit_session_code' => 'iso_date_sess',
        'user' => $viewer->id,
        'table' => 'specimen_reports',
        'row_id' => 999,
        'column' => 'finalization_date',
        'old_value' => '"2026-11-23T06:00:00.000000Z"',
        'new_value' => '"2026-12-10T06:00:00.000000Z"',
    ], '2026-12-10 18:20:00');

    $this->actingAs($viewer)
        ->get(route('reports.user-activity.index', [
            'user_id' => $viewer->id,
            'date_from' => '2026-12-10',
            'date_to' => '2026-12-10',
            'time_from' => '18:00',
            'time_to' => '19:00',
        ]))
        ->assertOk()
        ->assertInertia(fn (Assert $page) => $page
            ->loadDeferredProps(function (Assert $reload) {
                $events = $reload->toArray()['props']['report']['events']['data'];

                // Latest event: finalization_date without quotes or Z
                $dateEvent = $events[0];
                expect($dateEvent['changes'][0]['column_label'])->toBe('Fecha de Finalización')
                    ->and($dateEvent['changes'][0]['old_value'])->not->toContain('T06:00:00')
                    ->and($dateEvent['changes'][0]['old_value'])->not->toContain('"')
                    ->and($dateEvent['changes'][0]['new_value'])->toContain('10/12/2026');

                // Earlier event: sections_order & headings_toggles in natural Spanish
                $jsonEvent = $events[1];
                $sectionsChange = collect($jsonEvent['changes'])->firstWhere('column', 'sections_order');
                $headingsChange = collect($jsonEvent['changes'])->firstWhere('column', 'headings_toggles');

                expect($sectionsChange['column_label'])->toBe('Orden de Secciones del Informe')
                    ->and($sectionsChange['change_description'])->toBe('Activó Addendum')
                    ->and($sectionsChange['new_value'])->toContain('Datos Clínicos')
                    ->and($sectionsChange['new_value'])->toContain('Diagnóstico')
                    ->and($sectionsChange['new_value'])->not->toContain('{"key"')
                    ->and($headingsChange['column_label'])->toBe('Títulos Visibles del Informe')
                    ->and($headingsChange['change_description'])->toBe('Ocultó título de Leyenda')
                    ->and($headingsChange['new_value'])->toContain('Títulos ocultos: Leyenda')
                    ->and($headingsChange['new_value'])->not->toContain('legend_html')
                    ->and($jsonEvent['summary'])->not->toContain('{"key"');
            })
        );
});
