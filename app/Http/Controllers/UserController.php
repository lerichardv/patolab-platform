<?php

namespace App\Http\Controllers;

use App\Models\Bank;
use App\Models\PayrollDeductionPreset;
use App\Models\Role;
use App\Models\Setting;
use App\Models\User;
use App\Models\UserDeduction;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class UserController extends Controller
{
    public function index(Request $request)
    {
        Gate::authorize('users.view');
        $canViewSalaries = Gate::allows('users.view_salaries');

        $relations = $canViewSalaries ? ['role', 'bank', 'profileDeductions'] : ['role', 'bank'];

        $query = User::query()
            ->where('active', true)
            ->with($relations);

        if ($request->filled('search')) {
            $search = $request->get('search');
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('employee_code', 'like', "%{$search}%");
            });
        }

        $users = $query->latest()->paginate(10)->withQueryString();
        $users->getCollection()->transform(function (User $u) use ($canViewSalaries) {
            if ($canViewSalaries) {
                $u->makeVisible(['monthly_salary', 'hourly_rate']);
            } else {
                $u->makeHidden(['receives_payroll', 'monthly_salary', 'hourly_rate']);
            }

            return $u;
        });

        $roles = Role::orderBy('name')->get();
        $banks = Bank::orderBy('name')->get();
        $deductionPresets = $canViewSalaries
            ? PayrollDeductionPreset::where('active', true)->orderBy('type')->orderBy('name')->get()
            : collect();
        $monthlyHoursDivisor = (float) (Setting::where('setting_key', 'payroll_monthly_hours_divisor')->value('setting_value') ?? 240);

        return Inertia::render('users/index', [
            'users' => $users,
            'roles' => $roles,
            'banks' => $banks,
            'deductionPresets' => $deductionPresets,
            'recommendedEmployeeCode' => $this->getRecommendedEmployeeCode(),
            'monthlyHoursDivisor' => $monthlyHoursDivisor > 0 ? $monthlyHoursDivisor : 240,
            'canViewSalaries' => $canViewSalaries,
            'filters' => $request->only(['search']),
        ]);
    }

    public function store(Request $request)
    {
        Gate::authorize('users.create');
        $canViewSalaries = Gate::allows('users.view_salaries');
        $validated = $this->validateUserPayload($request, null, $canViewSalaries);

        DB::transaction(function () use ($validated, $canViewSalaries) {
            $employeeCode = ! empty($validated['employee_code'])
                ? trim((string) $validated['employee_code'])
                : $this->getRecommendedEmployeeCode();

            $payload = [
                'name' => $validated['name'],
                'email' => $validated['email'],
                'employee_code' => $employeeCode,
                'password' => Hash::make($validated['password']),
                'role_id' => $validated['role_id'] ?? null,
                'signature_subtext' => $validated['signature_subtext'] ?? null,
                'commission_exempt' => (bool) ($validated['commission_exempt'] ?? false),
                'bank_id' => $validated['bank_id'] ?? null,
                'bank_account_number' => $validated['bank_account_number'] ?? null,
                'bank_account_type' => $validated['bank_account_type'] ?? null,
                'active' => true,
            ];

            if ($canViewSalaries) {
                $payload['receives_payroll'] = (bool) ($validated['receives_payroll'] ?? false);
                $payload['monthly_salary'] = $validated['monthly_salary'] ?? null;
                $payload['hourly_rate'] = $validated['hourly_rate'] ?? null;
            }

            $user = User::create($payload);

            if ($canViewSalaries) {
                $this->syncProfileDeductions($user, $validated['deductions'] ?? []);
            }
        });

        return redirect()->back();
    }

    public function update(Request $request, User $user)
    {
        Gate::authorize('users.edit');
        $canViewSalaries = Gate::allows('users.view_salaries');
        $validated = $this->validateUserPayload($request, $user, $canViewSalaries);

        DB::transaction(function () use ($user, $validated, $canViewSalaries) {
            $data = [
                'name' => $validated['name'],
                'email' => $validated['email'],
                'employee_code' => ! empty($validated['employee_code']) ? trim($validated['employee_code']) : null,
                'role_id' => $validated['role_id'] ?? null,
                'signature_subtext' => $validated['signature_subtext'] ?? null,
                'commission_exempt' => (bool) ($validated['commission_exempt'] ?? false),
                'bank_id' => $validated['bank_id'] ?? null,
                'bank_account_number' => $validated['bank_account_number'] ?? null,
                'bank_account_type' => $validated['bank_account_type'] ?? null,
            ];

            if ($canViewSalaries) {
                $data['receives_payroll'] = (bool) ($validated['receives_payroll'] ?? false);
                $data['monthly_salary'] = $validated['monthly_salary'] ?? null;
                $data['hourly_rate'] = $validated['hourly_rate'] ?? null;
            }

            if (! empty($validated['password'])) {
                $data['password'] = Hash::make($validated['password']);
            }

            $user->update($data);

            if ($canViewSalaries && array_key_exists('deductions', $validated)) {
                $this->syncProfileDeductions($user, $validated['deductions'] ?? []);
            }
        });

        return redirect()->back();
    }

    public function destroy(User $user)
    {
        Gate::authorize('users.delete');
        if ($user->id === auth()->id()) {
            return redirect()->back()->withErrors(['error' => 'No puedes desactivar tu propio usuario.']);
        }

        $user->update(['active' => false]);

        return redirect()->back();
    }

    /**
     * @return array<string, mixed>
     */
    protected function validateUserPayload(Request $request, ?User $user = null, bool $includeSalaryFields = true): array
    {
        $isUpdate = $user !== null;

        $rules = [
            'name' => 'required|string|max:255',
            'email' => ['required', 'string', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user?->id)],
            'employee_code' => ['nullable', 'string', 'max:32', Rule::unique('users', 'employee_code')->ignore($user?->id)],
            'password' => $isUpdate ? 'nullable|string|min:8|confirmed' : 'required|string|min:8|confirmed',
            'role_id' => 'nullable|exists:roles,id',
            'signature_subtext' => 'nullable|string|max:1000',
            'commission_exempt' => 'boolean',
            'bank_id' => 'nullable|exists:banks,id',
            'bank_account_number' => 'nullable|string|max:64',
            'bank_account_type' => 'nullable|string|in:ahorro,cheques',
        ];

        if ($includeSalaryFields) {
            $rules = array_merge($rules, [
                'receives_payroll' => 'boolean',
                'monthly_salary' => 'required_if:receives_payroll,true|nullable|numeric|min:0.01',
                'hourly_rate' => 'nullable|numeric|min:0.01',
                'deductions' => 'nullable|array',
                'deductions.*.id' => 'nullable|integer',
                'deductions.*.preset_id' => 'required|integer|exists:payroll_deduction_presets,id',
                'deductions.*.name' => 'required|string|max:255',
                'deductions.*.calculation_type' => 'required|in:fixed,percentage',
                'deductions.*.installment_amount' => 'exclude_unless:deductions.*.calculation_type,fixed|required|numeric|min:0.01',
                'deductions.*.percentage' => 'exclude_unless:deductions.*.calculation_type,percentage|required|numeric|min:0.01|max:100',
                'deductions.*.status' => 'nullable|in:active,paused',
            ]);
        }

        return $request->validate($rules, [
            'employee_code.unique' => 'Este código de empleado ya está asignado a otro colaborador.',
            'monthly_salary.required_if' => 'El salario mensual es obligatorio cuando el usuario aplica a planilla.',
            'monthly_salary.min' => 'El salario mensual debe ser mayor a 0.',
            'deductions.*.preset_id.required' => 'Seleccione un tipo de deducción.',
            'deductions.*.preset_id.exists' => 'El tipo de deducción seleccionado no es válido.',
            'deductions.*.name.required' => 'El nombre o concepto de la deducción es obligatorio.',
            'deductions.*.calculation_type.required' => 'Seleccione el modo de cálculo.',
            'deductions.*.installment_amount.required' => 'El monto quincenal de la deducción es obligatorio.',
            'deductions.*.installment_amount.numeric' => 'El monto quincenal debe ser un valor numérico válido.',
            'deductions.*.installment_amount.min' => 'El monto quincenal debe ser mayor a 0.',
            'deductions.*.percentage.required' => 'El porcentaje de la deducción es obligatorio.',
            'deductions.*.percentage.numeric' => 'El porcentaje debe ser un valor numérico válido.',
            'deductions.*.percentage.min' => 'El porcentaje debe ser mayor a 0.',
            'deductions.*.percentage.max' => 'El porcentaje no puede superar el 100%.',
        ], [
            'name' => 'nombre completo',
            'email' => 'correo electrónico',
            'employee_code' => 'código de empleado',
            'monthly_salary' => 'salario mensual',
            'hourly_rate' => 'tarifa por hora',
            'bank_id' => 'banco',
            'bank_account_number' => 'número de cuenta',
            'bank_account_type' => 'tipo de cuenta',
            'deductions.*.preset_id' => 'tipo de deducción',
            'deductions.*.name' => 'nombre de la deducción',
            'deductions.*.calculation_type' => 'modo de cálculo',
            'deductions.*.installment_amount' => 'monto quincenal',
            'deductions.*.percentage' => 'porcentaje quincenal',
        ]);
    }

    /**
     * Calcula el siguiente código correlativo de 4 dígitos disponible.
     */
    protected function getRecommendedEmployeeCode(): string
    {
        $codes = User::query()
            ->whereNotNull('employee_code')
            ->pluck('employee_code');

        $maxNumber = 0;
        $existingMap = [];

        foreach ($codes as $code) {
            $trimmed = trim((string) $code);
            $existingMap[$trimmed] = true;

            if (preg_match('/^\d+$/', $trimmed)) {
                $num = (int) $trimmed;
                if ($num > $maxNumber) {
                    $maxNumber = $num;
                }
            }
        }

        $next = $maxNumber + 1;
        do {
            $candidate = str_pad((string) $next, 4, '0', STR_PAD_LEFT);
            $next++;
        } while (isset($existingMap[$candidate]));

        return $candidate;
    }

    /**
     * Sincroniza la lista dinámica de deducciones fijas/porcentuales del perfil sin afectar préstamos o anticipos.
     *
     * @param  array<int, array<string, mixed>>  $items
     */
    protected function syncProfileDeductions(User $user, array $items): void
    {
        $keptIds = [];
        $presetIds = collect($items)->pluck('preset_id')->filter()->unique()->values()->all();
        $presets = PayrollDeductionPreset::whereIn('id', $presetIds)->get()->keyBy('id');
        $biweeklySalary = $user->monthly_salary ? ((float) $user->monthly_salary / 2) : 0.0;

        foreach ($items as $item) {
            $preset = $presets->get((int) ($item['preset_id'] ?? 0));
            if (! $preset) {
                continue;
            }

            $calcType = ($item['calculation_type'] ?? 'fixed') === 'percentage' ? 'percentage' : 'fixed';
            $percentage = $calcType === 'percentage' ? round((float) ($item['percentage'] ?? 0), 4) : null;
            $amount = $calcType === 'percentage'
                ? round($biweeklySalary * (((float) $percentage) / 100), 2)
                : round((float) ($item['installment_amount'] ?? 0), 2);

            $name = trim((string) ($item['name'] ?? ''));
            $status = ($item['status'] ?? 'active') === 'paused' ? 'paused' : 'active';

            if ($name === '') {
                continue;
            }

            $existingId = ! empty($item['id']) ? (int) $item['id'] : null;
            $existing = $existingId
                ? UserDeduction::where('id', $existingId)
                    ->where('user_id', $user->id)
                    ->where('is_profile_deduction', true)
                    ->first()
                : null;

            $payload = [
                'preset_id' => $preset->id,
                'type' => $preset->type,
                'name' => $name,
                'calculation_type' => $calcType,
                'percentage' => $percentage,
                'description' => $name,
                'total_amount' => $amount,
                'remaining_amount' => $amount,
                'installment_amount' => $amount,
                'is_recurring' => true,
                'is_profile_deduction' => true,
                'status' => $status,
            ];

            if ($existing) {
                $existing->update($payload);
                $keptIds[] = $existing->id;
            } else {
                $created = UserDeduction::create([
                    ...$payload,
                    'user_id' => $user->id,
                    'created_by' => auth()->id(),
                ]);
                $keptIds[] = $created->id;
            }
        }

        UserDeduction::where('user_id', $user->id)
            ->where('is_profile_deduction', true)
            ->when(count($keptIds) > 0, fn ($q) => $q->whereNotIn('id', $keptIds))
            ->delete();
    }
}
