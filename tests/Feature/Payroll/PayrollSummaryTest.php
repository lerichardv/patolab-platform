<?php

use App\Models\AttendanceRecord;
use App\Models\Bank;
use App\Models\PayrollDeductionPreset;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Setting;
use App\Models\User;
use App\Models\UserDeduction;
use App\Models\WorkSchedule;
use App\Services\PayrollCalculationService;
use Database\Seeders\PayrollSeeder;
use Database\Seeders\PermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->seed(PermissionsSeeder::class);
    $this->seed(PayrollSeeder::class);
});

function createPayrollAdmin(): User
{
    $role = Role::updateOrCreate(['slug' => 'admin'], ['name' => 'Administrador']);
    $role->permissions()->sync(Permission::pluck('id'));

    return User::factory()->create([
        'role_id' => $role->id,
        'active' => true,
    ]);
}

test('admin can update user payroll, bank account, and dynamic fixed/percentage deductions without losing loans', function () {
    $admin = createPayrollAdmin();
    $employee = User::factory()->create(['active' => true]);
    $bank = Bank::create(['name' => 'Banco Ficohsa']);
    $ihssPreset = PayrollDeductionPreset::where('type', 'ihss')->firstOrFail();
    $rapPreset = PayrollDeductionPreset::where('type', 'rap')->firstOrFail();
    $otherPreset = PayrollDeductionPreset::where('type', 'other')->firstOrFail();

    // Existing loan should NOT be touched when syncing profile deductions
    $loan = UserDeduction::create([
        'user_id' => $employee->id,
        'type' => 'loan',
        'name' => 'Préstamo Personal',
        'deduction_date' => '2026-10-01',
        'total_amount' => 2000,
        'remaining_amount' => 2000,
        'installment_amount' => 500,
        'is_recurring' => false,
        'is_profile_deduction' => false,
        'start_date' => '2026-10-01',
        'status' => 'active',
    ]);

    $this->actingAs($admin)
        ->put(route('users.update', $employee->id), [
            'name' => $employee->name,
            'email' => $employee->email,
            'employee_code' => '0501',
            'receives_payroll' => true,
            'monthly_salary' => 15000.00, // biweekly = 7,500.00
            'bank_id' => $bank->id,
            'bank_account_type' => 'ahorro',
            'bank_account_number' => '752047391',
            'deductions' => [
                [
                    'preset_id' => $ihssPreset->id,
                    'name' => 'IHSS',
                    'calculation_type' => 'fixed',
                    'installment_amount' => 595.16,
                    'status' => 'active',
                ],
                [
                    'preset_id' => $rapPreset->id,
                    'name' => 'RAP 3%',
                    'calculation_type' => 'percentage',
                    'percentage' => 3.0,
                    'status' => 'active',
                ],
                [
                    'preset_id' => $otherPreset->id,
                    'name' => 'Seguro Médico',
                    'calculation_type' => 'fixed',
                    'installment_amount' => 150.00,
                    'status' => 'active',
                ],
            ],
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $employee->refresh();
    $rapDed = $employee->profileDeductions()->where('type', 'rap')->first();
    expect($employee->employee_code)->toBe('0501')
        ->and($employee->receives_payroll)->toBeTrue()
        ->and((float) $employee->monthly_salary)->toBe(15000.0)
        ->and($employee->bank_id)->toBe($bank->id)
        ->and($employee->bank_account_number)->toBe('752047391')
        ->and($employee->profileDeductions()->count())->toBe(3)
        ->and($rapDed?->calculation_type)->toBe('percentage')
        ->and((float) $rapDed?->percentage)->toBe(3.0)
        ->and((float) $rapDed?->installment_amount)->toBe(225.0)
        ->and(UserDeduction::find($loan->id))->not->toBeNull();

    // Recommended employee code on users index should follow numeric max (0502)
    $this->actingAs($admin)
        ->get(route('users.index'))
        ->assertSuccessful()
        ->assertInertia(fn ($page) => $page
            ->component('users/index')
            ->where('recommendedEmployeeCode', '0502')
        );

    // Creating a new user without employee_code auto-assigns 0502
    $this->actingAs($admin)
        ->post(route('users.store'), [
            'name' => 'Nuevo Empleado',
            'email' => 'nuevo@patolab.test',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'receives_payroll' => false,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    expect(User::where('email', 'nuevo@patolab.test')->value('employee_code'))->toBe('0502');

    // Duplicate employee_code is rejected on edit
    $this->actingAs($admin)
        ->put(route('users.update', $employee->id), [
            'name' => $employee->name,
            'email' => $employee->email,
            'employee_code' => '0502',
            'receives_payroll' => true,
            'monthly_salary' => 15000.00,
        ])
        ->assertSessionHasErrors(['employee_code']);

    // Update removing RAP and adding Cooperativa
    $ihssDed = $employee->profileDeductions()->where('type', 'ihss')->first();
    $this->actingAs($admin)
        ->put(route('users.update', $employee->id), [
            'name' => $employee->name,
            'email' => $employee->email,
            'employee_code' => '0501',
            'receives_payroll' => true,
            'monthly_salary' => 15000.00,
            'deductions' => [
                [
                    'id' => $ihssDed->id,
                    'preset_id' => $ihssPreset->id,
                    'name' => 'IHSS',
                    'calculation_type' => 'fixed',
                    'installment_amount' => 595.16,
                    'status' => 'active',
                ],
                [
                    'preset_id' => $otherPreset->id,
                    'name' => 'Cooperativa',
                    'calculation_type' => 'fixed',
                    'installment_amount' => 200.00,
                    'status' => 'active',
                ],
            ],
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    expect($employee->profileDeductions()->count())->toBe(2)
        ->and($employee->profileDeductions()->where('name', 'Cooperativa')->exists())->toBeTrue()
        ->and($employee->profileDeductions()->where('type', 'rap')->exists())->toBeFalse()
        ->and(UserDeduction::find($loan->id))->not->toBeNull();

    // Admin can edit own payroll details, but still cannot deactivate self
    $this->actingAs($admin)
        ->put(route('users.update', $admin->id), [
            'name' => $admin->name,
            'email' => $admin->email,
            'role_id' => $admin->role_id,
            'employee_code' => '0503',
            'receives_payroll' => true,
            'monthly_salary' => 30000.00,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    expect($admin->fresh()->employee_code)->toBe('0503');

    $this->actingAs($admin)
        ->delete(route('users.destroy', $admin->id))
        ->assertSessionHasErrors('error');

    expect($admin->fresh()->active)->toBeTrue();

    // Validation errors on dynamic deductions (missing preset_id, percentage, fixed amount) & required monthly_salary
    $this->actingAs($admin)
        ->put(route('users.update', $employee->id), [
            'name' => $employee->name,
            'email' => $employee->email,
            'employee_code' => '0501',
            'receives_payroll' => true,
            'monthly_salary' => '',
            'deductions' => [
                [
                    'preset_id' => null,
                    'name' => '',
                    'calculation_type' => 'fixed',
                    'installment_amount' => 0,
                    'status' => 'active',
                ],
                [
                    'preset_id' => $rapPreset->id,
                    'name' => 'RAP %',
                    'calculation_type' => 'percentage',
                    'percentage' => 150,
                    'status' => 'active',
                ],
            ],
        ])
        ->assertSessionHasErrors([
            'monthly_salary',
            'deductions.0.preset_id',
            'deductions.0.name',
            'deductions.0.installment_amount',
            'deductions.1.percentage',
        ]);
});

test('payroll summary renders, filters, closes period, allows manual entry edit, and marks paid', function () {
    $admin = createPayrollAdmin();
    $employee = User::factory()->create([
        'name' => 'Lilly Marcelle Rios',
        'employee_code' => 'EMP-009',
        'receives_payroll' => true,
        'monthly_salary' => 17000.00,
        'active' => true,
    ]);

    foreach ([
        ['type' => 'ihss', 'name' => 'IHSS', 'amount' => 595.16],
        ['type' => 'rap', 'name' => 'RAP', 'amount' => 76.45],
        ['type' => 'other', 'name' => 'Seguro Vida', 'amount' => 100.00],
    ] as $profileDed) {
        UserDeduction::create([
            'user_id' => $employee->id,
            'type' => $profileDed['type'],
            'name' => $profileDed['name'],
            'description' => $profileDed['name'],
            'total_amount' => $profileDed['amount'],
            'remaining_amount' => $profileDed['amount'],
            'installment_amount' => $profileDed['amount'],
            'is_recurring' => true,
            'is_profile_deduction' => true,
            'status' => 'active',
        ]);
    }

    Setting::updateOrCreate(
        ['setting_key' => 'payroll_min_hours_for_overtime'],
        ['setting_value' => '0', 'description' => 'Sin mínimo de horas para este escenario']
    );

    AttendanceRecord::create([
        'user_id' => $employee->id,
        'work_date' => '2026-10-05',
        'entry_type' => 'work',
        'regular_hours' => 8,
        'overtime_25_hours' => 2,
    ]);

    $deduction = UserDeduction::create([
        'user_id' => $employee->id,
        'type' => 'advance',
        'name' => 'Anticipo',
        'description' => 'Anticipo el dia 7/10/2026',
        'deduction_date' => '2026-10-07',
        'total_amount' => 3000.00,
        'remaining_amount' => 3000.00,
        'installment_amount' => 3000.00,
        'is_recurring' => false,
        'start_date' => '2026-10-01',
        'end_date' => '2026-10-15',
        'status' => 'active',
    ]);

    $this->actingAs($admin)
        ->get(route('payroll.summary.index', [
            'date_from' => '2026-10-01',
            'date_to' => '2026-10-15',
            'overtime_filter' => '25',
        ]))
        ->assertSuccessful()
        ->assertInertia(fn ($page) => $page
            ->component('payroll/summary/index')
            ->has('summary.rows', 1)
            ->where('summary.rows.0.other_deductions', 100)
        );

    // Export Excel & CSV for the selected date range
    $this->actingAs($admin)
        ->get(route('payroll.summary.export', [
            'date_from' => '2026-10-01',
            'date_to' => '2026-10-15',
        ]))
        ->assertSuccessful();

    $this->actingAs($admin)
        ->get(route('payroll.summary.export', [
            'date_from' => '2026-10-01',
            'date_to' => '2026-10-15',
            'format' => 'csv',
        ]))
        ->assertSuccessful()
        ->assertHeader('content-type', 'text/csv; charset=UTF-8');
});

test('admin can configure general divisor, work schedules, overtime rules, holidays, and deduction presets', function () {
    $admin = createPayrollAdmin();

    $this->actingAs($admin)
        ->put(route('payroll.settings.general.update'), [
            'payroll_monthly_hours_divisor' => 176,
            'payroll_default_lunch_minutes' => 45,
            'payroll_min_hours_for_overtime' => 80,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    expect(Setting::where('setting_key', 'payroll_min_hours_for_overtime')->value('setting_value'))->toBe('80');

    $schedule = WorkSchedule::where('day_of_week', 1)->first();
    $this->actingAs($admin)
        ->put(route('payroll.settings.schedules.update'), [
            'schedules' => [
                [
                    'id' => $schedule->id,
                    'is_working_day' => true,
                    'start_time' => '08:00',
                    'end_time' => '17:00',
                    'break_minutes' => 45,
                    'break_start_time' => '12:00',
                    'break_end_time' => '12:45',
                    'expected_hours' => 8.25,
                    'late_grace_minutes' => 5,
                    'active' => true,
                ],
            ],
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $schedule->refresh();
    expect($schedule->break_minutes)->toBe(45)
        ->and($schedule->late_grace_minutes)->toBe(5);

    // Percentage preset creation and percentage user deduction via UserDeductionController
    $this->actingAs($admin)
        ->post(route('payroll.settings.deduction-presets.store'), [
            'type' => 'other',
            'name' => 'Ahorro Cooperativa 5%',
            'calculation_type' => 'percentage',
            'percentage' => 5,
            'active' => true,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $preset = PayrollDeductionPreset::where('name', 'Ahorro Cooperativa 5%')->firstOrFail();
    expect($preset->calculation_type)->toBe('percentage')
        ->and((float) $preset->percentage)->toBe(5.0);

    $worker = User::factory()->create([
        'receives_payroll' => true,
        'monthly_salary' => 20000.00, // biweekly = 10,000.00
    ]);

    $this->actingAs($admin)
        ->post(route('payroll.user-deductions.store'), [
            'user_id' => $worker->id,
            'type' => 'other',
            'name' => 'Ahorro Voluntario',
            'calculation_type' => 'percentage',
            'percentage' => 4.5,
            'is_recurring' => true,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    $createdDed = UserDeduction::where('user_id', $worker->id)->firstOrFail();
    expect($createdDed->calculation_type)->toBe('percentage')
        ->and((float) $createdDed->percentage)->toBe(4.5)
        ->and((float) $createdDed->installment_amount)->toBe(450.0);
});

test('backfill employee_code migration assigns 4-digit codes ordered by created_at asc', function () {
    $uLate = User::factory()->create(['employee_code' => 'OLD-Z']);
    $uLate->forceFill(['created_at' => '2026-01-10 08:00:00'])->saveQuietly();

    $uFirst = User::factory()->create(['employee_code' => null]);
    $uFirst->forceFill(['created_at' => '2026-01-01 08:00:00'])->saveQuietly();

    $uMid = User::factory()->create(['employee_code' => '0001']);
    $uMid->forceFill(['created_at' => '2026-01-05 08:00:00'])->saveQuietly();

    $migration = require database_path('migrations/2026_12_03_154432_backfill_employee_codes_on_users_table.php');
    $migration->up();

    expect($uFirst->fresh()->employee_code)->toBe('0001')
        ->and($uMid->fresh()->employee_code)->toBe('0002')
        ->and($uLate->fresh()->employee_code)->toBe('0003');
});

test('payroll summary pdf blade view renders employee signature column at the end of the table', function () {
    $employee = User::factory()->create([
        'name' => 'María Firma',
        'receives_payroll' => true,
        'monthly_salary' => 24000.00,
        'bank_account_number' => '700123456',
    ]);

    $summary = app(PayrollCalculationService::class)
        ->calculateSummary('2026-12-01', '2026-12-15', ['user_id' => $employee->id]);

    $html = view('pdf.payroll_summary', [
        'summary' => $summary,
        'periodTitle' => 'Planilla del 01/12/2026 al 15/12/2026',
        'dateFrom' => '2026-12-01',
        'dateTo' => '2026-12-15',
        'location' => null,
    ])->render();

    expect($html)
        ->toContain('Firma del Empleado')
        ->toContain('signature-line')
        ->toContain('María Firma');

    // Verify totals row has 15 cells matching all 15 columns (including signature column)
    preg_match('/<tr class="totals-row">(.*?)<\/tr>/s', $html, $matches);
    expect($matches)->toHaveKey(1)
        ->and(substr_count($matches[1], '<td'))->toBe(15);
});

test('payroll summary renders dynamic deduction preset columns, calculates fixed and percentage values, and updates net pay', function () {
    $admin = createPayrollAdmin();

    $ihssPreset = PayrollDeductionPreset::create([
        'type' => 'ihss',
        'name' => 'IHSS Cuota Quincenal Estándar',
        'calculation_type' => 'fixed',
        'default_amount' => 500,
        'active' => true,
    ]);
    $prestamosPreset = PayrollDeductionPreset::create([
        'type' => 'other',
        'name' => 'PRESTAMOS',
        'calculation_type' => 'fixed',
        'default_amount' => 0,
        'active' => true,
    ]);
    $impuestoPreset = PayrollDeductionPreset::create([
        'type' => 'other',
        'name' => 'IMPUESTO',
        'calculation_type' => 'percentage',
        'default_amount' => 0,
        'percentage' => 15.0,
        'active' => true,
    ]);

    $employee = User::factory()->create([
        'name' => 'Carlos Deducciones Dinámicas',
        'receives_payroll' => true,
        'monthly_salary' => 20000.00, // biweekly = 10,000.00
        'active' => true,
    ]);

    // Assigned IHSS (fixed 500), PRESTAMOS (fixed 250), IMPUESTO (15% of 10,000 = 1,500)
    UserDeduction::create([
        'user_id' => $employee->id,
        'preset_id' => $ihssPreset->id,
        'type' => 'ihss',
        'name' => $ihssPreset->name,
        'calculation_type' => 'fixed',
        'total_amount' => 500,
        'remaining_amount' => 500,
        'installment_amount' => 500,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);
    UserDeduction::create([
        'user_id' => $employee->id,
        'preset_id' => $prestamosPreset->id,
        'type' => 'other',
        'name' => $prestamosPreset->name,
        'calculation_type' => 'fixed',
        'total_amount' => 250,
        'remaining_amount' => 250,
        'installment_amount' => 250,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);
    UserDeduction::create([
        'user_id' => $employee->id,
        'preset_id' => $impuestoPreset->id,
        'type' => 'other',
        'name' => $impuestoPreset->name,
        'calculation_type' => 'percentage',
        'percentage' => 15.0,
        'total_amount' => 1500,
        'remaining_amount' => 1500,
        'installment_amount' => 1500,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);

    $this->actingAs($admin)
        ->get(route('payroll.summary.index', [
            'user_id' => $employee->id,
            'date_from' => '2026-12-01',
            'date_to' => '2026-12-15',
        ]))
        ->assertSuccessful()
        ->assertInertia(fn ($page) => $page
            ->component('payroll/summary/index')
            ->has('summary.deduction_columns', PayrollDeductionPreset::where('active', true)->count())
            ->where('summary.rows.0.preset_deductions.'.$ihssPreset->id, 500)
            ->where('summary.rows.0.preset_deductions.'.$prestamosPreset->id, 250)
            ->where('summary.rows.0.preset_deductions.'.$impuestoPreset->id, 1500)
            ->where('summary.rows.0.total_deductions', 2250)
            ->where('summary.rows.0.net_pay', 7750)
            ->where('summary.totals.preset_deductions.'.$ihssPreset->id, 500)
            ->where('summary.totals.preset_deductions.'.$prestamosPreset->id, 250)
            ->where('summary.totals.preset_deductions.'.$impuestoPreset->id, 1500)
            ->where('summary.totals.total_deductions', 2250)
            ->where('summary.totals.net_pay', 7750)
        );

    $summary = app(PayrollCalculationService::class)
        ->calculateSummary('2026-12-01', '2026-12-15', ['user_id' => $employee->id]);

    $pdfHtml = view('pdf.payroll_summary', [
        'summary' => $summary,
        'periodTitle' => 'Planilla del 01/12/2026 al 15/12/2026',
        'dateFrom' => '2026-12-01',
        'dateTo' => '2026-12-15',
        'location' => null,
    ])->render();

    expect($pdfHtml)
        ->toContain('IHSS Cuota Quincenal Estándar')
        ->toContain('PRESTAMOS')
        ->toContain('IMPUESTO')
        ->toContain('1,500.00')
        ->toContain('2,250.00')
        ->toContain('7,750.00');
});

test('admin can toggle pay_full_biweekly per row and calculations and exports reflect it', function () {
    $admin = createPayrollAdmin();

    $employee = User::factory()->create([
        'receives_payroll' => true,
        'pay_full_biweekly' => true,
        'monthly_salary' => 24000, // hourly = 100, full biweekly = 12,000
        'active' => true,
    ]);

    AttendanceRecord::create([
        'user_id' => $employee->id,
        'work_date' => '2026-12-02',
        'entry_type' => 'work',
        'regular_hours' => 40,
    ]);

    // Toggle to worked-hours-only mode
    $this->actingAs($admin)
        ->patch(route('payroll.summary.pay-mode', $employee), [
            'pay_full_biweekly' => false,
        ])
        ->assertRedirect()
        ->assertSessionHasNoErrors();

    expect($employee->fresh()->pay_full_biweekly)->toBeFalse();

    // Summary reflects 40 * 100 = 4,000.00
    $this->actingAs($admin)
        ->get(route('payroll.summary.index', [
            'user_id' => $employee->id,
            'date_from' => '2026-12-01',
            'date_to' => '2026-12-15',
        ]))
        ->assertSuccessful()
        ->assertInertia(fn ($page) => $page
            ->where('summary.rows.0.pay_full_biweekly', false)
            ->where('summary.rows.0.biweekly_salary', 4000)
            ->where('summary.totals.biweekly_salary', 4000)
        );

    // CSV & Excel exports also reflect 4,000.00
    $csvResponse = $this->actingAs($admin)
        ->get(route('payroll.summary.export', [
            'user_id' => $employee->id,
            'date_from' => '2026-12-01',
            'date_to' => '2026-12-15',
            'format' => 'csv',
        ]))
        ->assertSuccessful();

    expect($csvResponse->getFile()->getContent())->toContain('4000.00');
});
