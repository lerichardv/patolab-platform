<?php

namespace App\Http\Controllers;

use App\Models\AttendanceRecord;
use App\Models\Bank;
use App\Models\Customer;
use App\Models\User;
use App\Models\UserCommission;
use App\Models\UserDeduction;
use App\Services\DateFilterService;
use App\Services\PayrollCalculationService;
use App\Services\PayrollExportService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;

class PayrollSummaryController extends Controller
{
    public function __construct(
        protected PayrollCalculationService $payrollService,
        protected PayrollExportService $exportService
    ) {}

    public function index(Request $request)
    {
        Gate::authorize('payroll.view');

        [$dateFrom, $dateTo] = $this->resolveBiweeklyDateRange($request);

        $selectedCustomer = null;
        if ($request->filled('customer_id') && $request->get('customer_id') !== 'all') {
            $selectedCustomer = Customer::query()
                ->where('id', $request->get('customer_id'))
                ->select('id', 'name', 'id_number')
                ->first();
        }

        $filterParams = $request->only([
            'search',
            'user_id',
            'customer_id',
            'overtime_filter',
            'payroll_type',
        ]);

        return Inertia::render('payroll/summary/index', [
            'summary' => app()->runningUnitTests() && ! $request->hasHeader('X-Inertia-Partial-Data')
                ? $this->payrollService->calculateSummary($dateFrom, $dateTo, $filterParams)
                : Inertia::defer(fn () => $this->payrollService->calculateSummary($dateFrom, $dateTo, $filterParams)),
            'filters' => array_merge($filterParams, [
                'date_from' => $dateFrom,
                'date_to' => $dateTo,
            ]),
            'selectedCustomer' => $selectedCustomer,
            'users' => function () {
                $canViewSalaries = Gate::allows('users.view_salaries');

                return User::where('active', true)
                    ->orderBy('name')
                    ->get(['id', 'name', 'email', 'employee_code', 'monthly_salary'])
                    ->each(function (User $u) use ($canViewSalaries) {
                        if ($canViewSalaries) {
                            $u->makeVisible(['monthly_salary']);
                        }
                    });
            },
            'deductions' => function () {
                $canViewSalaries = Gate::allows('users.view_salaries');

                return UserDeduction::with('user:id,name,employee_code,monthly_salary')
                    ->orderByDesc('deduction_date')
                    ->orderByDesc('id')
                    ->limit(150)
                    ->get()
                    ->each(function (UserDeduction $d) use ($canViewSalaries) {
                        if ($canViewSalaries && $d->user) {
                            $d->user->makeVisible(['monthly_salary']);
                        }
                    });
            },
            'banks' => fn () => Bank::orderBy('name')->get(),
        ]);
    }

    public function userDetails(Request $request, User $user)
    {
        Gate::authorize('payroll.view');

        [$dateFrom, $dateTo] = $this->resolveBiweeklyDateRange($request);

        $summary = $this->payrollService->calculateSummary($dateFrom, $dateTo, array_merge(
            $request->only(['customer_id']),
            ['user_id' => $user->id]
        ));

        $attendance = AttendanceRecord::query()
            ->where('user_id', $user->id)
            ->whereDate('work_date', '>=', $dateFrom)
            ->whereDate('work_date', '<=', $dateTo)
            ->orderBy('work_date')
            ->get();

        $commissionsQuery = UserCommission::query()
            ->with([
                'specimen:id,sequence_code,customer,specimen_type,specimen_type_examination',
                'specimen.customerRelation:id,name',
                'specimen.type:id,name',
                'specimen.examination:id,name',
                'approvedBy:id,name',
                'paidBy:id,name',
            ])
            ->where('user_id', $user->id)
            ->where('status', '!=', 'cancelled')
            ->whereDate('created_at', '>=', $dateFrom)
            ->whereDate('created_at', '<=', $dateTo);

        if ($request->filled('customer_id') && $request->get('customer_id') !== 'all') {
            $customerId = (int) $request->get('customer_id');
            $commissionsQuery->whereHas('specimen', fn ($q) => $q->where('customer', $customerId));
        }

        $commissions = $commissionsQuery->orderByDesc('created_at')->get();

        return response()->json([
            'row' => $summary['rows'][0] ?? null,
            'period' => $summary['period'],
            'attendance' => $attendance,
            'commissions' => $commissions,
        ]);
    }

    public function updatePayMode(Request $request, User $user)
    {
        Gate::authorize('payroll.view');

        $validated = $request->validate([
            'pay_full_biweekly' => 'required|boolean',
        ]);

        $user->update([
            'pay_full_biweekly' => $validated['pay_full_biweekly'],
        ]);

        return redirect()->back()->with(
            'success',
            $validated['pay_full_biweekly']
                ? "Configurado pago de quincena completa para {$user->name}."
                : "Configurado pago por horas trabajadas para {$user->name}."
        );
    }

    public function export(Request $request)
    {
        Gate::authorize('payroll.export');

        [$dateFrom, $dateTo] = $this->resolveBiweeklyDateRange($request);
        $filterParams = $request->only([
            'search',
            'user_id',
            'customer_id',
            'overtime_filter',
            'payroll_type',
        ]);

        $summary = $this->payrollService->calculateSummary($dateFrom, $dateTo, $filterParams);
        if ($request->get('format') === 'csv') {
            $csvPath = $this->exportService->generateCsv($summary);
            $fileName = "planilla_{$dateFrom}_al_{$dateTo}.csv";

            return response()->download($csvPath, $fileName, ['Content-Type' => 'text/csv; charset=UTF-8'])->deleteFileAfterSend(true);
        }

        $filePath = $this->exportService->generateExcel($summary, $dateFrom, $dateTo);
        $fileName = "planilla_{$dateFrom}_al_{$dateTo}.xlsx";

        return response()->download($filePath, $fileName)->deleteFileAfterSend(true);
    }

    public function exportPdf(Request $request)
    {
        Gate::authorize('payroll.export');

        [$dateFrom, $dateTo] = $this->resolveBiweeklyDateRange($request);
        $filterParams = $request->only([
            'search',
            'user_id',
            'customer_id',
            'overtime_filter',
            'payroll_type',
        ]);

        $summary = $this->payrollService->calculateSummary($dateFrom, $dateTo, $filterParams);
        $pdfContent = $this->exportService->generateSummaryPdf($summary, $dateFrom, $dateTo);

        return response($pdfContent, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => "inline; filename=\"planilla_{$dateFrom}_al_{$dateTo}.pdf\"",
        ]);
    }

    public function payslipPdf(Request $request, User $user)
    {
        Gate::authorize('payroll.export');

        [$dateFrom, $dateTo] = $this->resolveBiweeklyDateRange($request);
        $summary = $this->payrollService->calculateSummary($dateFrom, $dateTo, [
            'user_id' => $user->id,
            'customer_id' => $request->get('customer_id'),
        ]);

        $row = $summary['rows'][0] ?? null;
        if (! $row) {
            abort(404, 'No hay datos de planilla para este usuario en el período.');
        }

        $pdfContent = $this->exportService->generatePayslipPdf(
            $row,
            $dateFrom,
            $dateTo,
            $summary['deduction_columns'] ?? []
        );

        return response($pdfContent, 200, [
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => "inline; filename=\"boleta_{$user->id}_{$dateFrom}.pdf\"",
        ]);
    }

    /**
     * Resuelve el rango de fechas, usando la quincena actual como predeterminada cuando no hay filtro explícito ni cookie.
     *
     * @return array{0: string, 1: string}
     */
    protected function resolveBiweeklyDateRange(Request $request): array
    {
        $userId = auth()->id();
        $cookieName = "date_filter_payroll_summary_user_{$userId}";

        if ($request->has('date_from') || $request->has('date_to') || $request->cookie($cookieName)) {
            $resolved = DateFilterService::resolveFilter(
                $request->cookie($cookieName),
                $request->get('date_from'),
                $request->get('date_to')
            );

            if ($request->has('date_from') || $request->has('date_to')) {
                cookie()->queue(DateFilterService::getCookieToQueue(
                    $cookieName,
                    $resolved['from'],
                    $resolved['to'],
                    $resolved['range']
                ));
            }

            if (! empty($resolved['from']) && ! empty($resolved['to'])) {
                return [$resolved['from'], $resolved['to']];
            }
        }

        $today = Carbon::today();
        if ($today->day <= 15) {
            return [
                $today->copy()->startOfMonth()->toDateString(),
                $today->copy()->day(15)->toDateString(),
            ];
        }

        return [
            $today->copy()->day(16)->toDateString(),
            $today->copy()->endOfMonth()->toDateString(),
        ];
    }
}
