<?php

use App\Models\AttendanceRecord;
use App\Models\Bank;
use App\Models\Customer;
use App\Models\Priority;
use App\Models\Referrer;
use App\Models\ReferrerType;
use App\Models\Setting;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Models\UserCommission;
use App\Models\UserCommissionRule;
use App\Models\UserDeduction;
use App\Services\PayrollCalculationService;
use Database\Seeders\PayrollSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->seed(PayrollSeeder::class);
    $this->service = app(PayrollCalculationService::class);
});

test('calculates fixed biweekly salary, configurable hourly divisor, admin deductions, loans, and late penalties', function () {
    Setting::updateOrCreate(
        ['setting_key' => 'payroll_monthly_hours_divisor'],
        [
            'setting_value' => '240',
            'description' => 'Divisor mensual de horas',
        ]
    );

    $bank = Bank::create(['name' => 'BAC Credomatic']);

    $user = User::factory()->create([
        'name' => 'Ana Maria Salgado',
        'employee_code' => 'EMP-010',
        'receives_payroll' => true,
        'monthly_salary' => 24000.00, // Biweekly = 12,000.00, hourly = 24000 / 240 = 100.00
        'bank_id' => $bank->id,
        'bank_account_type' => 'ahorro',
        'bank_account_number' => '200017601198',
        'active' => true,
    ]);

    foreach ([
        ['type' => 'ihss', 'name' => 'IHSS', 'amount' => 595.16],
        ['type' => 'isr', 'name' => 'I.S.R. (SAR)', 'amount' => 156.34],
        ['type' => 'rap', 'name' => 'RAP', 'amount' => 196.45],
        ['type' => 'other', 'name' => 'Seguro Médico', 'amount' => 100.00],
    ] as $profileDed) {
        UserDeduction::create([
            'user_id' => $user->id,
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

    // 2h @ +25% (2 * 100 * 1.25 = 250) + 1h @ +50% (1 * 100 * 1.50 = 150) => 400.00
    // + 30 min late penalized (0.5h * 100 = 50.00)
    AttendanceRecord::create([
        'user_id' => $user->id,
        'work_date' => '2026-10-05',
        'entry_type' => 'work',
        'clock_in_method' => 'self_topbar',
        'regular_hours' => 8.0,
        'overtime_25_hours' => 2.0,
        'overtime_50_hours' => 1.0,
        'is_late' => true,
        'late_minutes' => 30,
        'late_status' => 'penalized',
        'late_reason' => 'Llegada tarde sin aviso',
    ]);

    // Approved vacation: 4h * 100 = 400.00
    AttendanceRecord::create([
        'user_id' => $user->id,
        'work_date' => '2026-10-06',
        'entry_type' => 'vacation',
        'clock_in_method' => 'admin_manual',
        'vacation_hours' => 4.0,
        'vacation_approved' => true,
    ]);

    // Unapproved vacation: should not add pay
    AttendanceRecord::create([
        'user_id' => $user->id,
        'work_date' => '2026-10-07',
        'entry_type' => 'vacation',
        'clock_in_method' => 'admin_manual',
        'vacation_hours' => 8.0,
        'vacation_approved' => false,
    ]);

    // Active advance of 500.00
    UserDeduction::create([
        'user_id' => $user->id,
        'type' => 'advance',
        'name' => 'Anticipo',
        'description' => 'Anticipo del 23/9/2026',
        'deduction_date' => '2026-09-23',
        'total_amount' => 500.00,
        'remaining_amount' => 500.00,
        'installment_amount' => 500.00,
        'is_recurring' => false,
        'start_date' => '2026-10-01',
        'end_date' => '2026-10-15',
        'status' => 'active',
    ]);

    $summary = $this->service->calculateSummary('2026-10-01', '2026-10-15');
    expect($summary['rows'])->toHaveCount(1);

    $row = $summary['rows'][0];
    // Subtotal = 12,000 + 400 (OT) + 400 (Vac) = 12,800.00
    // Deductions = 595.16 + 156.34 + 196.45 + 500.00 + 100.00 (other) + 50.00 (late) = 1,597.95
    // Net = 12,800.00 - 1,597.95 = 11,202.05
    expect($row['biweekly_salary'])->toBe(12000.0)
        ->and($row['hourly_rate'])->toBe(100.0)
        ->and($row['overtime_amount'])->toBe(400.0)
        ->and($row['vacation_amount'])->toBe(400.0)
        ->and($row['subtotal'])->toBe(12800.0)
        ->and($row['ihss_deduction'])->toBe(595.16)
        ->and($row['isr_deduction'])->toBe(156.34)
        ->and($row['rap_deduction'])->toBe(196.45)
        ->and($row['loan_advance_deduction'])->toBe(500.0)
        ->and($row['other_deductions'])->toBe(100.0)
        ->and($row['late_deduction'])->toBe(50.0)
        ->and($row['total_deductions'])->toBe(1597.95)
        ->and($row['net_pay'])->toBe(11202.05)
        ->and($summary['footnotes']['deduction_items'])->toHaveCount(2);
});

test('filters commissions in payroll summary by customer', function () {
    $doctor = User::factory()->create([
        'receives_payroll' => true,
        'monthly_salary' => 20000.00,
    ]);

    $customerA = Customer::create([
        'name' => 'Clínica A',
        'email' => 'a@example.com',
        'type' => 'juridico',
        'id_number' => '08019999000011',
    ]);
    $customerB = Customer::create([
        'name' => 'Clínica B',
        'email' => 'b@example.com',
        'type' => 'juridico',
        'id_number' => '08019999000022',
    ]);

    $category = SpecimenCategory::create(['name' => 'General', 'quantity' => 10, 'unit' => 'days']);
    $specimenType = SpecimenType::create(['name' => 'Biopsia']);
    $examination = SpecimenTypeExamination::create([
        'specimen_type' => $specimenType->id,
        'name' => 'Estándar',
        'code' => 'EST',
        'description' => 'Desc',
    ]);
    $referrerType = ReferrerType::create(['name' => 'Médico']);
    $referrer = Referrer::create([
        'name' => 'Dr. Referente',
        'referrer_type' => $referrerType->id,
        'active' => true,
    ]);
    $priority = Priority::create(['name' => 'Normal', 'color' => '#3b82f6', 'order' => 1]);

    $specA = Specimen::create([
        'sequence_code' => 'BX-0001-10-2026',
        'customer' => $customerA->id,
        'specimen_category' => $category->id,
        'specimen_type' => $specimenType->id,
        'specimen_type_examination' => $examination->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'status' => 'received',
    ]);
    $specB = Specimen::create([
        'sequence_code' => 'BX-0002-10-2026',
        'customer' => $customerB->id,
        'specimen_category' => $category->id,
        'specimen_type' => $specimenType->id,
        'specimen_type_examination' => $examination->id,
        'referrer' => $referrer->id,
        'priority_id' => $priority->id,
        'status' => 'received',
    ]);

    $rule = UserCommissionRule::create([
        'user_id' => $doctor->id,
        'specimen_type_id' => $specimenType->id,
        'specimen_type_examination_id' => $examination->id,
        'macroscopy_commission_enabled' => false,
        'macroscopy_commission_value' => 0,
        'microscopy_commission_enabled' => true,
        'microscopy_calculation_type' => 'fixed',
        'microscopy_commission_value' => 250,
    ]);

    $c1 = UserCommission::create([
        'user_id' => $doctor->id,
        'specimen_id' => $specA->id,
        'user_commission_rule_id' => $rule->id,
        'phase' => 'microscopy',
        'specimen_base_amount' => 1000,
        'calculated_comission_amount' => 250,
        'user_commission_rule_applied' => ['type' => 'fixed', 'value' => 250],
        'status' => UserCommission::STATUS_APPROVED,
    ]);
    $c1->forceFill(['created_at' => '2026-10-05 10:00:00'])->saveQuietly();

    $c2 = UserCommission::create([
        'user_id' => $doctor->id,
        'specimen_id' => $specB->id,
        'user_commission_rule_id' => $rule->id,
        'phase' => 'microscopy',
        'specimen_base_amount' => 1000,
        'calculated_comission_amount' => 300,
        'user_commission_rule_applied' => ['type' => 'fixed', 'value' => 300],
        'status' => UserCommission::STATUS_APPROVED,
    ]);
    $c2->forceFill(['created_at' => '2026-10-06 10:00:00'])->saveQuietly();

    $filtered = $this->service->calculateSummary('2026-10-01', '2026-10-15', [
        'customer_id' => (string) $customerA->id,
    ]);

    expect($filtered['rows'])->toHaveCount(1)
        ->and($filtered['rows'][0]['commissions_amount'])->toBe(250.0)
        ->and($filtered['rows'][0]['commissions_count'])->toBe(1);
});

test('calculates percentage deductions dynamically from biweekly salary and updates when salary changes', function () {
    $user = User::factory()->create([
        'name' => 'Colaborador Porcentual',
        'employee_code' => '0099',
        'receives_payroll' => true,
        'monthly_salary' => 20000.00, // Biweekly = 10,000.00
        'active' => true,
    ]);

    UserDeduction::create([
        'user_id' => $user->id,
        'type' => 'rap',
        'name' => 'RAP',
        'calculation_type' => 'percentage',
        'percentage' => 3.0, // 3% of 10,000 = 300.00
        'description' => 'RAP',
        'total_amount' => 300.00,
        'remaining_amount' => 300.00,
        'installment_amount' => 300.00,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);

    UserDeduction::create([
        'user_id' => $user->id,
        'type' => 'ihss',
        'name' => 'IHSS',
        'calculation_type' => 'fixed',
        'percentage' => null,
        'description' => 'IHSS',
        'total_amount' => 595.16,
        'remaining_amount' => 595.16,
        'installment_amount' => 595.16,
        'is_recurring' => true,
        'is_profile_deduction' => true,
        'status' => 'active',
    ]);

    $summary = $this->service->calculateSummary('2026-10-01', '2026-10-15');
    $row = collect($summary['rows'])->firstWhere('user_id', $user->id);

    expect($row['biweekly_salary'])->toBe(10000.0)
        ->and($row['rap_deduction'])->toBe(300.0)
        ->and($row['ihss_deduction'])->toBe(595.16)
        ->and($row['total_deductions'])->toBe(895.16)
        ->and($row['net_pay'])->toBe(9104.84)
        ->and($row['deduction_items'][0]['calculation_type'])->toBe('percentage')
        ->and($row['deduction_items'][0]['description'])->toBe('RAP (3%)');

    // Increase monthly salary -> biweekly becomes 15,000 -> 3% becomes 450.00 automatically
    $user->update(['monthly_salary' => 30000.00]);

    $updated = $this->service->calculateSummary('2026-10-01', '2026-10-15');
    $updatedRow = collect($updated['rows'])->firstWhere('user_id', $user->id);

    expect($updatedRow['biweekly_salary'])->toBe(15000.0)
        ->and($updatedRow['rap_deduction'])->toBe(450.0)
        ->and($updatedRow['net_pay'])->toBe(13954.84);
});
