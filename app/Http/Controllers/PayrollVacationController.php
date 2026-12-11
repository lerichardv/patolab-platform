<?php

namespace App\Http\Controllers;

use App\Models\AttendanceRecord;
use App\Models\User;
use App\Services\DateFilterService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;

class PayrollVacationController extends Controller
{
    public function index(Request $request)
    {
        Gate::authorize('vacations.view');

        $userId = auth()->id();
        $resolvedDates = DateFilterService::resolveFilter(
            $request->cookie("date_filter_vacations_user_{$userId}"),
            $request->get('date_from'),
            $request->get('date_to'),
            'all'
        );
        $dateFrom = $resolvedDates['from'];
        $dateTo = $resolvedDates['to'];

        if ($request->has('date_from') || $request->has('date_to')) {
            cookie()->queue(DateFilterService::getCookieToQueue(
                "date_filter_vacations_user_{$userId}",
                $dateFrom,
                $dateTo,
                $resolvedDates['range']
            ));
        }

        $perPage = $request->integer('per_page', 15);
        if (! in_array($perPage, [10, 15, 25, 50, 100], true)) {
            $perPage = 15;
        }

        $search = trim((string) $request->get('search', ''));
        $userIdFilter = $request->get('user_id');
        $approvalFilter = $request->get('vacation_approved', 'all');

        $baseQuery = AttendanceRecord::query()
            ->where('entry_type', 'vacation')
            ->when($search !== '', function ($q) use ($search) {
                $q->where(function ($sub) use ($search) {
                    $sub->where('notes', 'like', "%{$search}%")
                        ->orWhereHas('user', function ($uq) use ($search) {
                            $uq->where('name', 'like', "%{$search}%")
                                ->orWhere('email', 'like', "%{$search}%")
                                ->orWhere('employee_code', 'like', "%{$search}%");
                        });
                });
            })
            ->when(! empty($userIdFilter) && $userIdFilter !== 'all', function ($q) use ($userIdFilter) {
                $q->where('user_id', (int) $userIdFilter);
            })
            ->when($approvalFilter === 'paid', fn ($q) => $q->where('vacation_approved', true))
            ->when($approvalFilter === 'unpaid', fn ($q) => $q->where('vacation_approved', false))
            ->when(! empty($dateFrom), fn ($q) => $q->whereDate('work_date', '>=', $dateFrom))
            ->when(! empty($dateTo), fn ($q) => $q->whereDate('work_date', '<=', $dateTo));

        $allMatching = (clone $baseQuery)
            ->with(['user:id,name,email,employee_code'])
            ->get(['id', 'user_id', 'work_date', 'vacation_hours', 'vacation_approved']);

        $paidRecords = $allMatching->where('vacation_approved', true);
        $unpaidRecords = $allMatching->where('vacation_approved', false);

        $summaryTotals = [
            'total_records' => $allMatching->count(),
            'total_hours' => round((float) $allMatching->sum('vacation_hours'), 2),
            'paid_count' => $paidRecords->count(),
            'paid_hours' => round((float) $paidRecords->sum('vacation_hours'), 2),
            'unpaid_count' => $unpaidRecords->count(),
            'unpaid_hours' => round((float) $unpaidRecords->sum('vacation_hours'), 2),
            'unique_users_count' => $allMatching->pluck('user_id')->unique()->count(),
        ];

        $userSummaries = $allMatching
            ->groupBy('user_id')
            ->map(function ($group) {
                $first = $group->first();
                $user = $first?->user;
                $paid = $group->where('vacation_approved', true);
                $unpaid = $group->where('vacation_approved', false);
                $latestDate = $group->max(fn (AttendanceRecord $r) => $r->work_date?->toDateString());

                return [
                    'user_id' => (int) ($first?->user_id ?? 0),
                    'name' => $user?->name ?? 'Usuario',
                    'email' => $user?->email ?? '',
                    'employee_code' => $user?->employee_code,
                    'total_days' => $group->count(),
                    'total_hours' => round((float) $group->sum('vacation_hours'), 2),
                    'paid_days' => $paid->count(),
                    'paid_hours' => round((float) $paid->sum('vacation_hours'), 2),
                    'unpaid_days' => $unpaid->count(),
                    'unpaid_hours' => round((float) $unpaid->sum('vacation_hours'), 2),
                    'last_vacation_date' => $latestDate,
                ];
            })
            ->sortByDesc('total_hours')
            ->values()
            ->all();

        $records = (clone $baseQuery)
            ->with([
                'user:id,name,email,employee_code',
                'vacationApprovedBy:id,name',
                'createdBy:id,name',
            ])
            ->orderByDesc('work_date')
            ->orderByDesc('id')
            ->paginate($perPage)
            ->withQueryString();

        $users = User::query()
            ->where('active', true)
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'employee_code', 'receives_payroll']);

        return Inertia::render('payroll/vacations/index', [
            'records' => $records,
            'summaryTotals' => $summaryTotals,
            'userSummaries' => $userSummaries,
            'users' => $users,
            'filters' => [
                'search' => $search !== '' ? $search : null,
                'user_id' => ! empty($userIdFilter) && $userIdFilter !== 'all' ? (string) $userIdFilter : null,
                'vacation_approved' => $approvalFilter ?: 'all',
                'date_from' => $dateFrom,
                'date_to' => $dateTo,
                'per_page' => $perPage,
            ],
        ]);
    }
}
