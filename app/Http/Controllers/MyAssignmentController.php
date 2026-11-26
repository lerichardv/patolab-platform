<?php

namespace App\Http\Controllers;

use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Models\WorkOrderTask;
use App\Models\WorkOrderType;
use App\Services\DateFilterService;
use App\Services\SpecimenBoardQueryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;

class MyAssignmentController extends Controller
{
    public const PER_PAGE = 20;

    public function index(Request $request, SpecimenBoardQueryService $queryService)
    {
        Gate::authorize('my_assignments.view');

        $filters = $this->resolveFilters($request, queueCookies: true);

        $resolvePriorities = fn () => $queryService->resolveBoardData(
            $filters,
            perPage: self::PER_PAGE,
            priorityOrderDirection: 'asc',
            includeAvailableGroups: false,
            forMyAssignments: true,
        )['priorities'];

        $shouldLoadSync = app()->runningUnitTests()
            && ! $request->hasHeader('X-Inertia-Partial-Data')
            && ! $request->has('test_defer');

        return Inertia::render('my-assignments/index', [
            'priorities' => $shouldLoadSync
                ? $resolvePriorities()
                : Inertia::defer($resolvePriorities),
            'specimenTypes' => SpecimenType::where('active', true)->get(['id', 'name', 'requires_report']),
            'examinations' => SpecimenTypeExamination::where('active', true)->get(['id', 'name', 'specimen_type']),
            'workOrderTypes' => WorkOrderType::orderBy('name')->get(),
            'workOrderTasks' => WorkOrderTask::orderBy('name')->get(),
            'usersList' => User::where('active', true)->orderBy('name')->get(['id', 'name', 'email', 'role_id']),
            'filters' => [
                'status' => $filters['statuses'],
                'specimen_type_id' => SpecimenBoardQueryService::formatIdListFilter($filters['specimen_type_ids']),
                'examination_id' => SpecimenBoardQueryService::formatIdListFilter($filters['examination_ids']),
                'date_from' => $filters['date_from'],
                'date_to' => $filters['date_to'],
                'search' => $filters['raw_search'],
                'cuttings_only' => $filters['cuttings_only'],
                'cuttings_date_from' => $filters['cuttings_date_from'],
                'cuttings_date_to' => $filters['cuttings_date_to'],
                'expired_only' => $filters['expired_only'],
                'sort_order' => $filters['sort_order'],
            ],
        ]);
    }

    public function loadMore(Request $request, SpecimenBoardQueryService $queryService): JsonResponse
    {
        Gate::authorize('my_assignments.view');

        $validated = $request->validate([
            'priority_id' => 'required|integer|exists:priorities,id',
            'page' => 'nullable|integer|min:1',
            'per_page' => 'nullable|integer|min:1|max:50',
        ]);

        $filters = $this->resolveFilters($request, queueCookies: false);

        $result = $queryService->loadMoreForPriority(
            priorityId: (int) $validated['priority_id'],
            page: (int) ($validated['page'] ?? 2),
            perPage: (int) ($validated['per_page'] ?? self::PER_PAGE),
            filters: $filters,
            forMyAssignments: true,
        );

        return response()->json($result);
    }

    /**
     * Resolve and normalize filters for My Assignments from request and user cookies.
     *
     * @return array<string, mixed>
     */
    protected function resolveFilters(Request $request, bool $queueCookies): array
    {
        $userId = (int) auth()->id();

        $statuses = SpecimenBoardQueryService::resolveStatuses(
            $request->get('status'),
            $request->cookie("status_filter_my_assignments_user_{$userId}"),
            $request->has('status'),
        );

        if ($queueCookies && $request->has('status')) {
            cookie()->queue(cookie("status_filter_my_assignments_user_{$userId}", json_encode($statuses), 525600, null, null, null, false));
        }

        $specimenTypeIds = SpecimenBoardQueryService::parseIdListFilter($request->get('specimen_type_id'));
        $examinationIds = SpecimenBoardQueryService::parseIdListFilter($request->get('examination_id'));

        $resolvedDates = DateFilterService::resolveFilter(
            $request->cookie("date_filter_my_assignments_user_{$userId}"),
            $request->get('date_from'),
            $request->get('date_to'),
        );

        if ($queueCookies && ($request->has('date_from') || $request->has('date_to'))) {
            cookie()->queue(DateFilterService::getCookieToQueue(
                "date_filter_my_assignments_user_{$userId}",
                $resolvedDates['from'],
                $resolvedDates['to'],
                $resolvedDates['range'],
            ));
        }

        $rawSearch = trim((string) ($request->get('search') ?? ''));
        $search = mb_strlen($rawSearch) >= SpecimenBoardQueryService::MIN_SEARCH_LENGTH ? $rawSearch : null;

        return [
            'assigned_user_id' => $userId,
            'statuses' => $statuses,
            'specimen_type_ids' => $specimenTypeIds,
            'examination_ids' => $examinationIds,
            'date_from' => $resolvedDates['from'],
            'date_to' => $resolvedDates['to'],
            'search' => $search,
            'raw_search' => $rawSearch,
            'cuttings_only' => $request->boolean('cuttings_only'),
            'cuttings_date_from' => $request->get('cuttings_date_from') ?: null,
            'cuttings_date_to' => $request->get('cuttings_date_to') ?: null,
            'expired_only' => $request->boolean('expired_only'),
            'sort_order' => $request->get('sort_order') === 'asc' ? 'asc' : 'desc',
        ];
    }
}
