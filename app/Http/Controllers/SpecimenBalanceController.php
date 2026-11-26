<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\PathologistExaminationDuration;
use App\Models\Role;
use App\Models\Setting;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Services\SpecimenBalanceQueryService;
use App\Services\WorkloadPressureCalculator;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

class SpecimenBalanceController extends Controller
{
    public function __construct(
        public SpecimenBalanceQueryService $queryService,
    ) {}

    /**
     * Display the specimens balance board matrix.
     */
    public function index(Request $request): Response
    {
        Gate::authorize('specimens_balance.view');

        $filters = $this->queryService->resolveFilters($request);

        $cachedBoard = null;
        $resolveBoard = function () use (&$cachedBoard, $filters): array {
            return $cachedBoard ??= $this->queryService->resolveBoardData(
                $filters,
                perPage: SpecimenBalanceQueryService::CELL_PER_PAGE,
            );
        };

        $shouldLoadSync = app()->runningUnitTests()
            && ! $request->hasHeader('X-Inertia-Partial-Data')
            && ! $request->has('test_defer');

        $syncBoard = $shouldLoadSync ? $resolveBoard() : null;

        $pathologists = $syncBoard !== null
            ? $syncBoard['pathologists']
            : $this->queryService->resolvePathologists();

        $durationsMap = $syncBoard !== null
            ? $syncBoard['durationsMap']
            : WorkloadPressureCalculator::getDurationsMap($pathologists->pluck('id')->all());

        $specimenTypeIds = $filters['specimen_type_ids'];
        $examinationIds = $filters['examination_ids'];

        return Inertia::render('specimens-balance/index', [
            'calendarDays' => $syncBoard !== null
                ? $syncBoard['calendarDays']
                : Inertia::defer(fn () => $resolveBoard()['calendarDays']),
            'today' => Carbon::today()->format('Y-m-d'),
            'unassignedRow' => $syncBoard !== null
                ? $syncBoard['unassignedRow']
                : Inertia::defer(fn () => $resolveBoard()['unassignedRow']),
            'pathologistRows' => $syncBoard !== null
                ? $syncBoard['pathologistRows']
                : Inertia::defer(fn () => $resolveBoard()['pathologistRows']),
            'pathologists' => $pathologists,
            'durationsMap' => $durationsMap,
            'summary' => $syncBoard !== null
                ? $syncBoard['summary']
                : Inertia::defer(fn () => $resolveBoard()['summary']),
            'filterOptions' => $this->queryService->getFilterOptions(),
            'filters' => [
                'specimen_type_id' => $specimenTypeIds === null ? 'all' : (empty($specimenTypeIds) ? 'none' : $specimenTypeIds),
                'examination_id' => $examinationIds === null ? 'all' : (empty($examinationIds) ? 'none' : $examinationIds),
                'category_id' => $request->get('category_id'),
                'pathologist_id' => $request->get('pathologist_id'),
                'search' => $request->get('search'),
            ],
        ]);
    }

    /**
     * Load the next horizontal page of specimens for a specific (user | unassigned, date) cell.
     */
    public function loadMore(Request $request): JsonResponse
    {
        Gate::authorize('specimens_balance.view');

        $validated = $request->validate([
            'user_id' => 'required|string',
            'date' => 'required|date_format:Y-m-d',
            'page' => 'nullable|integer|min:1',
            'per_page' => 'nullable|integer|min:1|max:50',
        ]);

        $rawUserId = $validated['user_id'];
        if ($rawUserId !== 'unassigned' && ! ctype_digit($rawUserId)) {
            return response()->json([
                'message' => 'El identificador de usuario no es válido.',
            ], 422);
        }

        $filters = $this->queryService->resolveFilters($request);

        $result = $this->queryService->loadMoreForCell(
            userId: $rawUserId === 'unassigned' ? 'unassigned' : (int) $rawUserId,
            date: (string) $validated['date'],
            page: (int) ($validated['page'] ?? 2),
            perPage: (int) ($validated['per_page'] ?? SpecimenBalanceQueryService::CELL_PER_PAGE),
            filters: $filters,
        );

        return response()->json($result);
    }

    /**
     * Get full list of unassigned specimens for the slide-over sheet.
     */
    public function unassignedList(Request $request): JsonResponse
    {
        Gate::authorize('specimens_balance.view');

        $query = Specimen::query()
            ->where('specimen.active', true)
            ->whereNotIn('specimen.status', ['finalized', 'delivered', 'cancelled'])
            ->doesntHave('users')
            ->with([
                'customerRelation:id,name,id_number',
                'type:id,name',
                'examination:id,name,color,specimen_type',
                'examinations:id,name,color,specimen_type',
                'category:id,name,unit,quantity,intern_unit,intern_quantity',
                'priority:id,name,color',
            ]);

        if ($request->filled('search')) {
            $search = trim((string) $request->get('search'));
            $query->where(function ($q) use ($search) {
                $q->where('specimen.sequence_code', 'like', "%{$search}%")
                    ->orWhereHas('customerRelation', fn ($cq) => $cq->where('name', 'like', "%{$search}%"));
            });
        }

        $specimens = $query->orderBy('created_at', 'desc')->get();
        $today = Carbon::today()->startOfDay();

        $items = $specimens->map(function ($specimen) use ($today) {
            $internalDate = $specimen->expected_internal_finalization_date?->format('Y-m-d')
                ?? $specimen->expected_finalization_date?->format('Y-m-d')
                ?? ($specimen->received_at ? Carbon::parse($specimen->received_at)->format('Y-m-d') : null)
                ?? Carbon::parse($specimen->created_at)->format('Y-m-d');
            $clientDate = $specimen->expected_finalization_date?->format('Y-m-d')
                ?? $internalDate;

            $color = '#3b82f6';
            if ($specimen->examinations->isNotEmpty() && $specimen->examinations->first()->color) {
                $color = $specimen->examinations->first()->color;
            } elseif ($specimen->examination && $specimen->examination->color) {
                $color = $specimen->examination->color;
            }

            $isExpired = $internalDate < $today->format('Y-m-d');
            $daysOverdue = $isExpired ? Carbon::parse($internalDate)->startOfDay()->diffInDays($today, false) : 0;
            $overdueLabel = $isExpired
                ? ($daysOverdue === 1 ? 'Venció ayer' : "Venció hace {$daysOverdue} d")
                : 'En tiempo';

            $durationMinutes = 30;
            if ($specimen->examinations->isNotEmpty()) {
                $durationMinutes = $specimen->examinations->count() * 30;
            }
            $points = max(1, (int) round($durationMinutes / 15));

            return [
                'id' => $specimen->id,
                'sequence_code' => $specimen->sequence_code,
                'customer_name' => $specimen->customerRelation?->name ?? 'N/A',
                'type_id' => $specimen->specimen_type_id ?? $specimen->type?->id,
                'type_name' => $specimen->type?->name ?? 'N/A',
                'examination_ids' => $specimen->examinations->isNotEmpty()
                    ? $specimen->examinations->pluck('id')->toArray()
                    : ($specimen->specimen_type_examination_id ? [$specimen->specimen_type_examination_id] : []),
                'examination_name' => $specimen->examinations->isNotEmpty()
                    ? $specimen->examinations->pluck('name')->join(', ')
                    : ($specimen->examination?->name ?? 'N/A'),
                'examination_color' => $color,
                'category_id' => $specimen->specimen_category_id ?? $specimen->category?->id,
                'category_name' => $specimen->category?->name,
                'priority_id' => $specimen->priority_id ?? $specimen->priority?->id,
                'priority_name' => $specimen->priority?->name ?? 'Normal',
                'priority_color' => $specimen->priority?->color ?? '#3b82f6',
                'duration_minutes' => $durationMinutes,
                'points' => $points,
                'internal_date' => $internalDate,
                'client_date' => $clientDate,
                'is_expired' => $isExpired,
                'overdue_label' => $overdueLabel,
                'days_overdue' => $daysOverdue,
                'status' => $specimen->status,
                'status_label' => $specimen->status_label,
                'status_color' => $specimen->status_color,
                'created_at' => $specimen->created_at?->format('d/m/Y H:i'),
            ];
        });

        $sortField = $request->get('sort_field');
        $sortDirection = $request->get('sort_direction', 'asc');
        if (! in_array(strtolower((string) $sortDirection), ['asc', 'desc'])) {
            $sortDirection = 'asc';
        }

        if ($sortField) {
            $isDesc = strtolower((string) $sortDirection) === 'desc';
            $items = $items->sortBy(function ($item) use ($sortField) {
                return match ($sortField) {
                    'sequence_code' => $item['sequence_code'],
                    'customer_name' => mb_strtolower($item['customer_name'] ?? ''),
                    'examination_name' => mb_strtolower($item['examination_name'] ?? ''),
                    'category_name' => mb_strtolower($item['category_name'] ?? ''),
                    'priority_name' => mb_strtolower($item['priority_name'] ?? ''),
                    'internal_date' => $item['internal_date'],
                    default => $item['created_at'],
                };
            }, SORT_REGULAR, $isDesc)->values();
        }

        return response()->json([
            'specimens' => $items,
            'total' => $items->count(),
        ]);
    }

    /**
     * Get full list of expired specimens for the slide-over sheet.
     */
    public function expiredList(Request $request): JsonResponse
    {
        Gate::authorize('specimens_balance.view');

        $todayStr = Carbon::today()->format('Y-m-d');
        $today = Carbon::today()->startOfDay();

        $query = Specimen::query()
            ->where('specimen.active', true)
            ->whereNotIn('specimen.status', ['finalized', 'delivered', 'cancelled'])
            ->with([
                'customerRelation:id,name,id_number',
                'type:id,name',
                'examination:id,name,color,specimen_type',
                'examinations:id,name,color,specimen_type',
                'category:id,name,unit,quantity,intern_unit,intern_quantity',
                'priority:id,name,color',
                'users:users.id,name,email',
            ]);

        if ($request->filled('search')) {
            $search = trim((string) $request->get('search'));
            $query->where(function ($q) use ($search) {
                $q->where('specimen.sequence_code', 'like', "%{$search}%")
                    ->orWhereHas('customerRelation', fn ($cq) => $cq->where('name', 'like', "%{$search}%"));
            });
        }

        if ($request->filled('pathologist_id') && $request->get('pathologist_id') !== 'all') {
            $pathologistId = $request->get('pathologist_id');
            if ($pathologistId === 'unassigned') {
                $query->doesntHave('users');
            } else {
                $query->whereHas('users', fn ($uq) => $uq->where('users.id', $pathologistId));
            }
        }

        $allSpecimens = $query->get();

        $expiredSpecimens = $allSpecimens->filter(function ($specimen) use ($todayStr) {
            $internalDate = $specimen->expected_internal_finalization_date?->format('Y-m-d')
                ?? $specimen->expected_finalization_date?->format('Y-m-d');

            return $internalDate && $internalDate < $todayStr;
        })->values();

        $items = $expiredSpecimens->map(function ($specimen) use ($today) {
            $internalDate = $specimen->expected_internal_finalization_date?->format('Y-m-d')
                ?? $specimen->expected_finalization_date?->format('Y-m-d')
                ?? ($specimen->received_at ? Carbon::parse($specimen->received_at)->format('Y-m-d') : null)
                ?? Carbon::parse($specimen->created_at)->format('Y-m-d');
            $clientDate = $specimen->expected_finalization_date?->format('Y-m-d')
                ?? $internalDate;

            $color = '#3b82f6';
            if ($specimen->examinations->isNotEmpty() && $specimen->examinations->first()->color) {
                $color = $specimen->examinations->first()->color;
            } elseif ($specimen->examination && $specimen->examination->color) {
                $color = $specimen->examination->color;
            }

            $daysOverdue = Carbon::parse($internalDate)->startOfDay()->diffInDays($today, false);
            $overdueLabel = $daysOverdue === 1 ? 'Venció ayer' : "Venció hace {$daysOverdue} d";

            $durationMinutes = 30;
            if ($specimen->examinations->isNotEmpty()) {
                $durationMinutes = $specimen->examinations->count() * 30;
            }
            $points = max(1, (int) round($durationMinutes / 15));

            return [
                'id' => $specimen->id,
                'sequence_code' => $specimen->sequence_code,
                'customer_name' => $specimen->customerRelation?->name ?? 'N/A',
                'type_id' => $specimen->specimen_type_id ?? $specimen->type?->id,
                'type_name' => $specimen->type?->name ?? 'N/A',
                'examination_ids' => $specimen->examinations->isNotEmpty()
                    ? $specimen->examinations->pluck('id')->toArray()
                    : ($specimen->specimen_type_examination_id ? [$specimen->specimen_type_examination_id] : []),
                'examination_name' => $specimen->examinations->isNotEmpty()
                    ? $specimen->examinations->pluck('name')->join(', ')
                    : ($specimen->examination?->name ?? 'N/A'),
                'examination_color' => $color,
                'category_id' => $specimen->specimen_category_id ?? $specimen->category?->id,
                'category_name' => $specimen->category?->name,
                'priority_id' => $specimen->priority_id ?? $specimen->priority?->id,
                'priority_name' => $specimen->priority?->name ?? 'Normal',
                'priority_color' => $specimen->priority?->color ?? '#3b82f6',
                'duration_minutes' => $durationMinutes,
                'points' => $points,
                'internal_date' => $internalDate,
                'client_date' => $clientDate,
                'is_expired' => true,
                'overdue_label' => $overdueLabel,
                'days_overdue' => (int) $daysOverdue,
                'assigned_users' => $specimen->users->map(fn ($u) => ['id' => $u->id, 'name' => $u->name])->toArray(),
                'status' => $specimen->status,
                'status_label' => $specimen->status_label,
                'status_color' => $specimen->status_color,
                'created_at' => $specimen->created_at?->format('d/m/Y H:i'),
            ];
        });

        $sortField = $request->get('sort_field');
        $sortDirection = $request->get('sort_direction', 'asc');
        if (! in_array(strtolower((string) $sortDirection), ['asc', 'desc'])) {
            $sortDirection = 'asc';
        }

        if ($sortField) {
            $isDesc = strtolower((string) $sortDirection) === 'desc';
            $items = $items->sortBy(function ($item) use ($sortField) {
                return match ($sortField) {
                    'sequence_code' => $item['sequence_code'],
                    'customer_name' => mb_strtolower($item['customer_name'] ?? ''),
                    'examination_name' => mb_strtolower($item['examination_name'] ?? ''),
                    'category_name' => mb_strtolower($item['category_name'] ?? ''),
                    'priority_name' => mb_strtolower($item['priority_name'] ?? ''),
                    'internal_date' => $item['internal_date'],
                    'assigned_to' => mb_strtolower($item['assigned_users'][0]['name'] ?? ''),
                    default => $item['days_overdue'],
                };
            }, SORT_REGULAR, $isDesc)->values();
        } else {
            $items = $items->sortByDesc('days_overdue')->values();
        }

        return response()->json([
            'specimens' => $items,
            'total' => $items->count(),
        ]);
    }

    /**
     * Reschedule a specimen to a new date and/or reassign to a pathologist.
     */
    public function reschedule(Request $request, Specimen $specimen): JsonResponse|RedirectResponse
    {
        Gate::authorize('specimens_balance.manage');

        $validated = $request->validate([
            'target_date' => 'nullable|date',
            'target_user_id' => 'nullable', // integer, 'unassigned', or null
            'reason' => 'required|string|max:1000',
        ]);

        try {
            AuditLog::$currentOrigin = 'specimens-balance-move';

            DB::transaction(function () use ($specimen, $validated) {
                // 1. Pathologist Reassignment (Vertical Drag)
                // Reassignment is only allowed when specimen has at most 1 assigned pathologist.
                // When assigned to more than one pathologist, moving to another pathologist is disabled.
                if (array_key_exists('target_user_id', $validated)) {
                    $targetUserId = $validated['target_user_id'];

                    if ($specimen->users()->count() <= 1) {
                        if ($targetUserId === 'unassigned' || empty($targetUserId)) {
                            $specimen->users()->detach();
                        } else {
                            $specimen->users()->sync([
                                (int) $targetUserId => [
                                    'assigned_by' => auth()->id(),
                                    'macroscopy_access' => true,
                                    'microscopy_access' => true,
                                ],
                            ]);
                        }
                    }
                }

                // 2. Date Rescheduling (Horizontal Drag) + Move Reason and Timestamp
                $updateData = [
                    'move_reason' => $validated['reason'],
                    'moved_at' => now(),
                ];

                if (! empty($validated['target_date'])) {
                    $targetDate = $validated['target_date'];
                    $baseDate = $specimen->created_at ?? $specimen->received_at;

                    $currentInternalDate = $specimen->expected_internal_finalization_date?->format('Y-m-d')
                        ?? Carbon::parse($baseDate)->format('Y-m-d');
                    $currentClientDate = $specimen->expected_finalization_date?->format('Y-m-d')
                        ?? Carbon::parse($baseDate)->format('Y-m-d');

                    $internWeekdays = WorkloadPressureCalculator::calculateWeekdays($baseDate, $targetDate);

                    // Calculate calendar day difference between current internal date and target date
                    $targetCarbon = Carbon::parse($targetDate)->startOfDay();
                    $currentInternalCarbon = Carbon::parse($currentInternalDate)->startOfDay();
                    $calendarDaysDiff = $currentInternalCarbon->diffInDays($targetCarbon, false);

                    // Shift customer date by the exact same number of calendar days
                    $newClientDate = Carbon::parse($currentClientDate)->addDays($calendarDaysDiff);
                    $clientWeekdays = WorkloadPressureCalculator::calculateWeekdays($baseDate, $newClientDate);

                    $updateData['is_manual_delivery_date_intern_enabled'] = true;
                    $updateData['delivery_date_intern_unit'] = 'days';
                    $updateData['delivery_date_intern_quantity'] = $internWeekdays;
                    $updateData['is_manual_delivery_date_enabled'] = true;
                    $updateData['delivery_date_unit'] = 'days';
                    $updateData['delivery_date_quantity'] = $clientWeekdays;
                }

                $specimen->update($updateData);
            });
        } finally {
            AuditLog::$currentOrigin = 'system';
        }

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Muestra reprogramada exitosamente.',
                'specimen_id' => $specimen->id,
            ]);
        }

        return redirect()->back()->with('success', 'Muestra reprogramada exitosamente.');
    }

    /**
     * Bulk reschedule multiple specimens to a target date and/or reassign to a pathologist.
     */
    public function bulkReschedule(Request $request): JsonResponse|RedirectResponse
    {
        Gate::authorize('specimens_balance.manage');

        $validated = $request->validate([
            'ids' => 'required|array|min:1',
            'ids.*' => 'integer|exists:specimen,id',
            'action' => 'required|string|in:move_date,assign_pathologist,both',
            'target_date' => 'nullable|required_if:action,move_date,both|date',
            'target_user_id' => 'nullable', // integer, 'unassigned', or null
            'reason' => 'required|string|max:1000',
        ]);

        $ids = $validated['ids'];
        $action = $validated['action'];
        $targetDate = $validated['target_date'] ?? null;
        $targetUserId = $validated['target_user_id'] ?? null;
        $reason = $validated['reason'];

        try {
            AuditLog::$currentOrigin = 'specimens-balance-bulk-move';

            DB::transaction(function () use ($ids, $action, $targetDate, $targetUserId, $reason) {
                $specimens = Specimen::with('category:id,name,unit,quantity,intern_unit,intern_quantity')
                    ->whereIn('id', $ids)
                    ->get();

                foreach ($specimens as $specimen) {
                    // 1. Pathologist Reassignment (if action is assign_pathologist or both)
                    if (in_array($action, ['assign_pathologist', 'both'], true)) {
                        // Reassignment is only allowed when specimen has at most 1 assigned pathologist
                        if ($specimen->users()->count() <= 1) {
                            if ($targetUserId === 'unassigned' || empty($targetUserId)) {
                                $specimen->users()->detach();
                            } else {
                                $specimen->users()->sync([
                                    (int) $targetUserId => [
                                        'assigned_by' => auth()->id(),
                                        'macroscopy_access' => true,
                                        'microscopy_access' => true,
                                    ],
                                ]);
                            }
                        }
                    }

                    // 2. Date Rescheduling + Move Reason and Timestamp
                    $updateData = [
                        'move_reason' => $reason,
                        'moved_at' => now(),
                    ];

                    if (in_array($action, ['move_date', 'both'], true) && ! empty($targetDate)) {
                        $baseDate = $specimen->created_at ?? $specimen->received_at;

                        $currentInternalDate = $specimen->expected_internal_finalization_date?->format('Y-m-d')
                            ?? Carbon::parse($baseDate)->format('Y-m-d');
                        $currentClientDate = $specimen->expected_finalization_date?->format('Y-m-d')
                            ?? Carbon::parse($baseDate)->format('Y-m-d');

                        $internWeekdays = WorkloadPressureCalculator::calculateWeekdays($baseDate, $targetDate);

                        // Calculate calendar day difference between current internal date and target date
                        $targetCarbon = Carbon::parse($targetDate)->startOfDay();
                        $currentInternalCarbon = Carbon::parse($currentInternalDate)->startOfDay();
                        $calendarDaysDiff = $currentInternalCarbon->diffInDays($targetCarbon, false);

                        // Shift customer date by the exact same number of calendar days
                        $newClientDate = Carbon::parse($currentClientDate)->addDays($calendarDaysDiff);
                        $clientWeekdays = WorkloadPressureCalculator::calculateWeekdays($baseDate, $newClientDate);

                        $updateData['is_manual_delivery_date_intern_enabled'] = true;
                        $updateData['delivery_date_intern_unit'] = 'days';
                        $updateData['delivery_date_intern_quantity'] = $internWeekdays;
                        $updateData['is_manual_delivery_date_enabled'] = true;
                        $updateData['delivery_date_unit'] = 'days';
                        $updateData['delivery_date_quantity'] = $clientWeekdays;
                    }

                    $specimen->update($updateData);
                }
            });
        } finally {
            AuditLog::$currentOrigin = 'system';
        }

        $count = count($ids);
        $message = "Se han actualizado {$count} muestras exitosamente.";

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => $message,
                'count' => $count,
            ]);
        }

        return redirect()->back()->with('success', $message);
    }

    /**
     * Get fresh duration settings data from the database for the duration settings sheet.
     */
    public function durationsData(Request $request): JsonResponse
    {
        Gate::authorize('specimens_balance.view');

        $user = $request->user();
        $canManage = Gate::allows('specimens_balance.manage');

        // Resolve Pathologists
        $pathologistRoleId = Setting::where('setting_key', 'pathologist_role_id')->value('setting_value');
        if ($pathologistRoleId) {
            $assistantRole = Role::where('slug', 'assistant_pathologist')->first();
            $pathologistRoleIds = array_filter([(int) $pathologistRoleId, $assistantRole?->id]);
        } else {
            $pathologistRoleIds = Role::whereIn('slug', ['pathologist', 'assistant_pathologist'])->pluck('id')->toArray();
        }

        $pathologists = User::where('active', true)
            ->when(! empty($pathologistRoleIds), fn ($q) => $q->whereIn('role_id', $pathologistRoleIds))
            ->orderBy('name', 'asc')
            ->get(['id', 'name', 'email']);

        $allUserIds = $pathologists->pluck('id')->toArray();
        if (! in_array($user->id, $allUserIds)) {
            $allUserIds[] = $user->id;
        }

        // Durations map directly from database
        $durationsMap = WorkloadPressureCalculator::getDurationsMap($allUserIds);

        // Filter options
        $specimenTypes = SpecimenType::where('active', true)->orderBy('name')->get(['id', 'name']);

        $categoryExams = DB::table('specimen')
            ->whereNotNull('specimen.specimen_category')
            ->leftJoin('specimen_examinations', 'specimen_examinations.specimen_id', '=', 'specimen.id')
            ->select([
                'specimen.specimen_category as category_id',
                DB::raw('COALESCE(specimen_examinations.examination_id, specimen.specimen_type_examination) as examination_id'),
            ])
            ->whereNotNull(DB::raw('COALESCE(specimen_examinations.examination_id, specimen.specimen_type_examination)'))
            ->distinct()
            ->get()
            ->groupBy('examination_id')
            ->map(fn ($rows) => $rows->pluck('category_id')->unique()->values()->all());

        $examinations = SpecimenTypeExamination::where('active', true)
            ->with('type:id,name')
            ->orderBy('specimen_type')
            ->orderBy('name')
            ->get(['id', 'name', 'color', 'specimen_type'])
            ->map(function ($exam) use ($categoryExams) {
                $exam->category_ids = $categoryExams->get($exam->id, []);

                return $exam;
            });

        $categories = SpecimenCategory::where('active', true)->orderBy('name')->get(['id', 'name']);

        return response()->json([
            'pathologists' => $pathologists,
            'durationsMap' => $durationsMap,
            'filterOptions' => [
                'specimenTypes' => $specimenTypes,
                'examinations' => $examinations,
                'categories' => $categories,
            ],
            'currentUserId' => $user->id,
            'canManage' => $canManage,
        ]);
    }

    /**
     * Save estimated examination durations and colors for a pathologist.
     */
    public function saveDurations(Request $request): RedirectResponse
    {
        Gate::authorize('specimens_balance.manage');

        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'durations' => 'required|array',
            'durations.*.specimen_type_examination_id' => 'required|exists:specimen_type_examination,id',
            'durations.*.duration_minutes' => 'required|integer|min:1|max:43200',
            'durations.*.color' => 'nullable|string|max:7',
        ]);

        DB::transaction(function () use ($validated) {
            $userId = (int) $validated['user_id'];

            foreach ($validated['durations'] as $item) {
                PathologistExaminationDuration::updateOrCreate(
                    [
                        'user_id' => $userId,
                        'specimen_type_examination_id' => $item['specimen_type_examination_id'],
                    ],
                    [
                        'duration_minutes' => (int) $item['duration_minutes'],
                    ]
                );

                if (! empty($item['color'])) {
                    SpecimenTypeExamination::where('id', $item['specimen_type_examination_id'])
                        ->update(['color' => $item['color']]);
                }
            }
        });

        return redirect()->back()->with('success', 'Configuración de tiempos actualizada correctamente.');
    }
}
