<?php

namespace App\Services;

use App\Models\Role;
use App\Models\Setting;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class SpecimenBalanceQueryService
{
    public const CELL_PER_PAGE = 15;

    private const SCAN_CHUNK_SIZE = 2000;

    private const PALETTE = [
        '#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ec4899',
        '#06b6d4', '#84cc16', '#6366f1', '#14b8a6', '#f97316',
    ];

    /**
     * Resolve and normalize board filter parameters from the request.
     *
     * @return array{
     *     specimen_type_ids: ?array<int, string>,
     *     examination_ids: ?array<int, string>,
     *     category_id: ?string,
     *     pathologist_id: ?string,
     *     search: ?string,
     * }
     */
    public function resolveFilters(Request $request): array
    {
        return [
            'specimen_type_ids' => $this->parseIdListFilter($request->get('specimen_type_id')),
            'examination_ids' => $this->parseIdListFilter($request->get('examination_id')),
            'category_id' => ($request->filled('category_id') && $request->get('category_id') !== 'all')
                ? (string) $request->get('category_id')
                : null,
            'pathologist_id' => ($request->filled('pathologist_id') && $request->get('pathologist_id') !== 'all')
                ? (string) $request->get('pathologist_id')
                : null,
            'search' => $request->filled('search') ? trim((string) $request->get('search')) : null,
        ];
    }

    /**
     * Build the full specimens balance board payload using two-phase chunked scanning
     * and page-1-only Eloquent hydration per (row, date) cell.
     *
     * @param  array<string, mixed>  $filters
     * @return array<string, mixed>
     */
    public function resolveBoardData(array $filters, int $perPage = self::CELL_PER_PAGE): array
    {
        $pathologists = $this->resolvePathologists();
        $allUserIds = $pathologists->pluck('id')->all();
        $durationsMap = WorkloadPressureCalculator::getDurationsMap($allUserIds);
        $categoriesById = SpecimenCategory::query()
            ->get(['id', 'name', 'unit', 'quantity', 'intern_unit', 'intern_quantity'])
            ->keyBy('id');

        $todayCarbon = Carbon::today()->startOfDay();
        $todayStr = $todayCarbon->format('Y-m-d');
        $defaultMaxFutureStr = Carbon::today()->addDays(7)->format('Y-m-d');
        $maxFutureDateStr = $defaultMaxFutureStr;

        $unassignedIdsByDate = [];
        $pathologistIdsByDate = [];
        $pathologistTotalSpecimens = [];
        $pathologistMinutesByDate = [];
        $pathologistCountByDate = [];
        $activeSpecimenDates = [];

        $totalSpecimensCount = 0;
        $unassignedCount = 0;
        $assignedCount = 0;
        $expiredCount = 0;
        $unassignedPreviewIds = [];
        $expiredPreviewEntries = [];

        $baseQuery = $this->buildFilteredBaseQuery($filters);
        $selectColumns = [
            'specimen.id',
            'specimen.specimen_type',
            'specimen.specimen_type_examination',
            'specimen.specimen_category',
            'specimen.created_at',
            'specimen.received_at',
            'specimen.is_manual_delivery_date_enabled',
            'specimen.delivery_date_unit',
            'specimen.delivery_date_quantity',
            'specimen.is_manual_delivery_date_intern_enabled',
            'specimen.delivery_date_intern_unit',
            'specimen.delivery_date_intern_quantity',
        ];

        $baseQuery->select($selectColumns)
            ->toBase()
            ->chunkById(self::SCAN_CHUNK_SIZE, function (Collection $rows) use (
                $categoriesById,
                $durationsMap,
                $todayStr,
                &$maxFutureDateStr,
                &$unassignedIdsByDate,
                &$pathologistIdsByDate,
                &$pathologistTotalSpecimens,
                &$pathologistMinutesByDate,
                &$pathologistCountByDate,
                &$activeSpecimenDates,
                &$totalSpecimensCount,
                &$unassignedCount,
                &$assignedCount,
                &$expiredCount,
                &$unassignedPreviewIds,
                &$expiredPreviewEntries,
            ): void {
                $chunkIds = $rows->pluck('id')->map(fn ($id): int => (int) $id)->all();

                $usersBySpecimen = DB::table('specimen_user')
                    ->whereIn('specimen_id', $chunkIds)
                    ->get(['specimen_id', 'user_id'])
                    ->groupBy('specimen_id');

                $examsBySpecimen = DB::table('specimen_examinations')
                    ->whereIn('specimen_id', $chunkIds)
                    ->get(['specimen_id', 'examination_id'])
                    ->groupBy('specimen_id');

                foreach ($rows as $row) {
                    $id = (int) $row->id;
                    $dates = $this->computeDatesForRow($row, $categoriesById);
                    $internalDate = $dates['internal_date'];

                    $activeSpecimenDates[$internalDate] = true;
                    if ($internalDate > $maxFutureDateStr) {
                        $maxFutureDateStr = $internalDate;
                    }

                    $totalSpecimensCount++;

                    $assignedUsers = $usersBySpecimen->get($id);
                    $assignedUserIds = $assignedUsers
                        ? $assignedUsers->pluck('user_id')->map(fn ($u): int => (int) $u)->all()
                        : [];

                    $pivotExams = $examsBySpecimen->get($id);
                    $examIds = ($pivotExams && $pivotExams->isNotEmpty())
                        ? $pivotExams->pluck('examination_id')->map(fn ($e): int => (int) $e)->all()
                        : (! empty($row->specimen_type_examination) ? [(int) $row->specimen_type_examination] : []);

                    if (empty($assignedUserIds)) {
                        $unassignedCount++;
                        $unassignedIdsByDate[$internalDate][] = $id;
                        if (count($unassignedPreviewIds) < 5) {
                            $unassignedPreviewIds[] = $id;
                        }
                    } else {
                        $assignedCount++;
                        foreach ($assignedUserIds as $uId) {
                            $pathologistTotalSpecimens[$uId] = ($pathologistTotalSpecimens[$uId] ?? 0) + 1;
                            $pathologistIdsByDate[$uId][$internalDate][] = $id;

                            $minutes = $this->calculateDurationMinutes($examIds, $uId, $durationsMap);
                            $pathologistMinutesByDate[$uId][$internalDate] = ($pathologistMinutesByDate[$uId][$internalDate] ?? 0) + $minutes;
                            $pathologistCountByDate[$uId][$internalDate] = ($pathologistCountByDate[$uId][$internalDate] ?? 0) + 1;
                        }
                    }

                    if ($internalDate < $todayStr) {
                        $expiredCount++;
                        $expiredPreviewEntries[] = [
                            'id' => $id,
                            'internal_date' => $internalDate,
                        ];
                        if (count($expiredPreviewEntries) > 25) {
                            usort($expiredPreviewEntries, fn (array $a, array $b): int => $a['internal_date'] <=> $b['internal_date']);
                            $expiredPreviewEntries = array_slice($expiredPreviewEntries, 0, 5);
                        }
                    }
                }
            }, 'specimen.id', 'id');

        usort($expiredPreviewEntries, fn (array $a, array $b): int => $a['internal_date'] <=> $b['internal_date']);
        $expiredPreviewEntries = array_slice($expiredPreviewEntries, 0, 5);
        $expiredPreviewIds = array_column($expiredPreviewEntries, 'id');

        // Build calendarDays: past dates with specimens (sorted) + continuous today..maxFutureDateStr
        $calendarDays = $this->buildCalendarDays($activeSpecimenDates, $todayStr, $maxFutureDateStr);

        // Collect ONLY page-1 IDs per (row, date) cell + preview IDs
        $idsToHydrate = array_merge($unassignedPreviewIds, $expiredPreviewIds);

        $unassignedPageIdsByDate = [];
        $unassignedPaginationByDate = [];
        foreach ($unassignedIdsByDate as $dateStr => $ids) {
            $total = count($ids);
            $pageIds = array_slice($ids, 0, $perPage);
            $unassignedPageIdsByDate[$dateStr] = $pageIds;
            $unassignedPaginationByDate[$dateStr] = $this->buildPaginationMeta(1, $perPage, $total);
            $idsToHydrate = array_merge($idsToHydrate, $pageIds);
        }

        $pathologistPageIdsByDate = [];
        $pathologistPaginationByDate = [];
        foreach ($pathologists as $pathologist) {
            $pId = $pathologist->id;
            foreach ($pathologistIdsByDate[$pId] ?? [] as $dateStr => $ids) {
                $total = count($ids);
                $pageIds = array_slice($ids, 0, $perPage);
                $pathologistPageIdsByDate[$pId][$dateStr] = $pageIds;
                $pathologistPaginationByDate[$pId][$dateStr] = $this->buildPaginationMeta(1, $perPage, $total);
                $idsToHydrate = array_merge($idsToHydrate, $pageIds);
            }
        }

        $hydratedMap = $this->hydrateSpecimenItemsMap($idsToHydrate);

        $unassignedDays = [];
        foreach ($unassignedPageIdsByDate as $dateStr => $pageIds) {
            $unassignedDays[$dateStr] = $this->pickItemsFromMap($pageIds, $hydratedMap);
        }

        $pathologistRows = [];
        foreach ($pathologists as $pathologist) {
            $pId = $pathologist->id;
            $dailyData = [];
            $totalMinutes = 0;

            foreach ($calendarDays as $day) {
                $dateStr = $day['date'];
                $pageIds = $pathologistPageIdsByDate[$pId][$dateStr] ?? [];
                $cellMinutes = $pathologistMinutesByDate[$pId][$dateStr] ?? 0;
                $cellCount = $pathologistCountByDate[$pId][$dateStr] ?? 0;
                $totalMinutes += $cellMinutes;

                $workload = $this->formatDailyWorkload($cellMinutes, $cellCount);
                $entry = [
                    'specimens' => $this->pickItemsFromMap($pageIds, $hydratedMap),
                    'workload' => $workload,
                ];

                if (isset($pathologistPaginationByDate[$pId][$dateStr])) {
                    $entry['pagination'] = $pathologistPaginationByDate[$pId][$dateStr];
                }

                $dailyData[$dateStr] = $entry;
            }

            $totalHours = round($totalMinutes / 60, 1);
            $overallColor = 'green';
            if ($totalHours > 8.0) {
                $overallColor = 'red';
            } elseif ($totalHours >= 6.0) {
                $overallColor = 'yellow';
            }

            $pathologistRows[] = [
                'user' => [
                    'id' => $pathologist->id,
                    'name' => $pathologist->name,
                    'email' => $pathologist->email,
                ],
                'total_specimens' => $pathologistTotalSpecimens[$pId] ?? 0,
                'total_hours' => $totalHours,
                'overall_color' => $overallColor,
                'days' => $dailyData,
            ];
        }

        $assignedPercentage = $totalSpecimensCount > 0 ? (int) round(($assignedCount / $totalSpecimensCount) * 100) : 0;

        $pathologistDistribution = [];
        foreach ($pathologists as $idx => $pathologist) {
            $pCount = $pathologistTotalSpecimens[$pathologist->id] ?? 0;
            $color = self::PALETTE[$idx % count(self::PALETTE)];
            $percentage = $assignedCount > 0 ? (int) round(($pCount / $assignedCount) * 100) : 0;

            $pathologistDistribution[] = [
                'id' => $pathologist->id,
                'name' => $pathologist->name,
                'count' => $pCount,
                'color' => $color,
                'percentage' => $percentage,
            ];
        }

        $unassignedPreview = collect($this->pickItemsFromMap($unassignedPreviewIds, $hydratedMap))
            ->map(fn (array $s): array => [
                'id' => $s['id'],
                'sequence_code' => $s['sequence_code'],
                'customer_name' => $s['customer_name'],
                'examination_name' => $s['examination_name'],
                'examination_color' => $s['examination_color'],
                'priority_name' => $s['priority_name'],
                'priority_color' => $s['priority_color'],
                'points' => $s['points'],
                'internal_date' => $s['internal_date'],
            ])
            ->values()
            ->all();

        $expiredPreview = collect($this->pickItemsFromMap($expiredPreviewIds, $hydratedMap))
            ->map(function (array $s) use ($todayCarbon): array {
                $daysOverdue = Carbon::parse($s['internal_date'])->startOfDay()->diffInDays($todayCarbon, false);
                $label = $daysOverdue === 0 ? 'Vence hoy' : ($daysOverdue === 1 ? 'Venció ayer' : "Venció hace {$daysOverdue} d");

                return [
                    'id' => $s['id'],
                    'sequence_code' => $s['sequence_code'],
                    'customer_name' => $s['customer_name'],
                    'examination_name' => $s['examination_name'],
                    'examination_color' => $s['examination_color'],
                    'priority_name' => $s['priority_name'],
                    'priority_color' => $s['priority_color'],
                    'internal_date' => $s['internal_date'],
                    'overdue_label' => $label,
                    'days_overdue' => (int) $daysOverdue,
                ];
            })
            ->values()
            ->all();

        return [
            'calendarDays' => $calendarDays,
            'today' => $todayStr,
            'unassignedRow' => [
                'total_specimens' => $unassignedCount,
                'days' => $unassignedDays,
                'pagination' => $unassignedPaginationByDate,
            ],
            'pathologistRows' => $pathologistRows,
            'pathologists' => $pathologists,
            'durationsMap' => $durationsMap,
            'summary' => [
                'total_specimens' => $totalSpecimensCount,
                'assigned_count' => $assignedCount,
                'unassigned_count' => $unassignedCount,
                'assigned_percentage' => $assignedPercentage,
                'pathologists_distribution' => $pathologistDistribution,
                'unassigned_preview' => $unassignedPreview,
                'expired_count' => $expiredCount,
                'expired_preview' => $expiredPreview,
            ],
        ];
    }

    /**
     * Load a specific page of specimens for a single (user_id | 'unassigned', date) cell.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     user_id: int|string,
     *     date: string,
     *     specimens: array<int, array<string, mixed>>,
     *     pagination: array{current_page: int, per_page: int, total: int, has_more: bool, next_page: int|null},
     * }
     */
    public function loadMoreForCell(
        int|string $userId,
        string $date,
        int $page,
        int $perPage,
        array $filters,
    ): array {
        $page = max(1, $page);
        $perPage = max(1, min(50, $perPage));

        $categoriesById = SpecimenCategory::query()
            ->get(['id', 'name', 'unit', 'quantity', 'intern_unit', 'intern_quantity'])
            ->keyBy('id');

        $query = $this->buildFilteredBaseQuery($filters);

        if ($userId === 'unassigned') {
            $query->doesntHave('users');
        } else {
            $numericUserId = (int) $userId;
            $query->whereHas('users', fn (Builder $uq) => $uq->where('users.id', $numericUserId));
        }

        $matchingIds = [];
        $selectColumns = [
            'specimen.id',
            'specimen.specimen_category',
            'specimen.created_at',
            'specimen.received_at',
            'specimen.is_manual_delivery_date_enabled',
            'specimen.delivery_date_unit',
            'specimen.delivery_date_quantity',
            'specimen.is_manual_delivery_date_intern_enabled',
            'specimen.delivery_date_intern_unit',
            'specimen.delivery_date_intern_quantity',
        ];

        $query->select($selectColumns)
            ->toBase()
            ->chunkById(self::SCAN_CHUNK_SIZE, function (Collection $rows) use (
                $categoriesById,
                $date,
                &$matchingIds,
            ): void {
                foreach ($rows as $row) {
                    $dates = $this->computeDatesForRow($row, $categoriesById);
                    if ($dates['internal_date'] === $date) {
                        $matchingIds[] = (int) $row->id;
                    }
                }
            }, 'specimen.id', 'id');

        $total = count($matchingIds);
        $offset = ($page - 1) * $perPage;
        $pageIds = array_slice($matchingIds, $offset, $perPage);
        $hydratedMap = $this->hydrateSpecimenItemsMap($pageIds);

        return [
            'user_id' => $userId === 'unassigned' ? 'unassigned' : (int) $userId,
            'date' => $date,
            'specimens' => $this->pickItemsFromMap($pageIds, $hydratedMap),
            'pagination' => $this->buildPaginationMeta($page, $perPage, $total),
        ];
    }

    /**
     * Resolve active pathologists based on configured role settings.
     *
     * @return Collection<int, User>
     */
    public function resolvePathologists(): Collection
    {
        $pathologistRoleId = Setting::where('setting_key', 'pathologist_role_id')->value('setting_value');
        if ($pathologistRoleId) {
            $assistantRole = Role::where('slug', 'assistant_pathologist')->first();
            $pathologistRoleIds = array_filter([(int) $pathologistRoleId, $assistantRole?->id]);
        } else {
            $pathologistRoleIds = Role::whereIn('slug', ['pathologist', 'assistant_pathologist'])->pluck('id')->toArray();
        }

        return User::where('active', true)
            ->when(! empty($pathologistRoleIds), fn (Builder $q) => $q->whereIn('role_id', $pathologistRoleIds))
            ->orderBy('name', 'asc')
            ->get(['id', 'name', 'email']);
    }

    /**
     * Build reference filter options for the balance page and sheets.
     *
     * @return array<string, mixed>
     */
    public function getFilterOptions(): array
    {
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
            ->map(fn (Collection $rows): array => $rows->pluck('category_id')->unique()->values()->all());

        $examinations = SpecimenTypeExamination::where('active', true)
            ->with('type:id,name')
            ->orderBy('specimen_type')
            ->orderBy('name')
            ->get(['id', 'name', 'color', 'specimen_type'])
            ->map(function (SpecimenTypeExamination $exam) use ($categoryExams): SpecimenTypeExamination {
                $exam->category_ids = $categoryExams->get($exam->id, []);

                return $exam;
            });

        $categories = SpecimenCategory::where('active', true)->orderBy('name')->get(['id', 'name']);

        return [
            'specimenTypes' => $specimenTypes,
            'examinations' => $examinations,
            'categories' => $categories,
        ];
    }

    /**
     * Build the SQL-level base query for active non-finalized specimens.
     *
     * @param  array<string, mixed>  $filters
     */
    protected function buildFilteredBaseQuery(array $filters): Builder
    {
        $query = Specimen::query()
            ->where('specimen.active', true)
            ->whereNotIn('specimen.status', ['finalized', 'delivered', 'cancelled']);

        $specimenTypeIds = $filters['specimen_type_ids'] ?? null;
        if ($specimenTypeIds !== null) {
            if (empty($specimenTypeIds)) {
                $query->whereRaw('1 = 0');
            } else {
                $query->whereIn('specimen.specimen_type', $specimenTypeIds);
            }
        }

        $examinationIds = $filters['examination_ids'] ?? null;
        if ($examinationIds !== null) {
            if (empty($examinationIds)) {
                $query->whereRaw('1 = 0');
            } else {
                $query->where(function (Builder $q) use ($examinationIds): void {
                    $q->whereIn('specimen.specimen_type_examination', $examinationIds)
                        ->orWhereHas('examinations', fn (Builder $eq) => $eq->whereIn('specimen_type_examination.id', $examinationIds));
                });
            }
        }

        if (! empty($filters['category_id'])) {
            $query->where('specimen.specimen_category', $filters['category_id']);
        }

        if (! empty($filters['pathologist_id'])) {
            $pathologistId = $filters['pathologist_id'];
            if ($pathologistId === 'unassigned') {
                $query->doesntHave('users');
            } else {
                $query->whereHas('users', fn (Builder $uq) => $uq->where('users.id', $pathologistId));
            }
        }

        if (! empty($filters['search'])) {
            $search = (string) $filters['search'];
            $query->where(function (Builder $q) use ($search): void {
                $q->where('specimen.sequence_code', 'like', "%{$search}%")
                    ->orWhereHas('customerRelation', fn (Builder $cq) => $cq->where('name', 'like', "%{$search}%"));
            });
        }

        return $query;
    }

    /**
     * Hydrate full Eloquent Specimen models for only the requested IDs in batches,
     * converting them to the frontend SpecimenItem payload shape.
     *
     * @param  array<int, int>  $ids
     * @return array<int, array<string, mixed>>
     */
    protected function hydrateSpecimenItemsMap(array $ids): array
    {
        $uniqueIds = array_values(array_unique(array_filter($ids)));
        if (empty($uniqueIds)) {
            return [];
        }

        $itemsMap = [];

        foreach (array_chunk($uniqueIds, 500) as $idChunk) {
            $specimens = Specimen::query()
                ->whereIn('id', $idChunk)
                ->with([
                    'customerRelation:id,name,id_number',
                    'type:id,name,requires_report',
                    'examination:id,name,color,specimen_type',
                    'examinations:id,name,color,specimen_type',
                    'category:id,name,unit,quantity,intern_unit,intern_quantity',
                    'users:users.id,name,email',
                    'priority:id,name,color',
                    'group:id,name',
                ])
                ->get();

            foreach ($specimens as $specimen) {
                $specimen->makeHidden(['next_status', 'next_status_label']);
                $itemsMap[$specimen->id] = $this->formatSpecimenItem($specimen);
            }
        }

        return $itemsMap;
    }

    /**
     * Format a hydrated Specimen model into the frontend SpecimenItem structure.
     *
     * @return array<string, mixed>
     */
    protected function formatSpecimenItem(Specimen $specimen): array
    {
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

        $durationMinutes = 30;
        if ($specimen->examinations->isNotEmpty()) {
            $durationMinutes = $specimen->examinations->count() * 30;
        }
        $points = max(1, (int) round($durationMinutes / 15));

        return [
            'id' => $specimen->id,
            'sequence_code' => $specimen->sequence_code,
            'status' => $specimen->status,
            'status_label' => $specimen->status_label,
            'status_color' => $specimen->status_color,
            'customer_name' => $specimen->customerRelation?->name ?? 'N/A',
            'type_id' => $specimen->specimen_type,
            'type_name' => $specimen->type?->name ?? 'N/A',
            'requires_report' => $specimen->type?->requires_report ?? true,
            'examination_name' => $specimen->examinations->isNotEmpty()
                ? $specimen->examinations->pluck('name')->join(', ')
                : ($specimen->examination?->name ?? 'N/A'),
            'examination_color' => $color,
            'category_name' => $specimen->category?->name,
            'priority_id' => $specimen->priority_id,
            'priority_name' => $specimen->priority?->name ?? 'Normal',
            'priority_color' => $specimen->priority?->color ?? '#3b82f6',
            'duration_minutes' => $durationMinutes,
            'points' => $points,
            'internal_date' => $internalDate,
            'client_date' => $clientDate,
            'is_manual_internal' => (bool) $specimen->is_manual_delivery_date_intern_enabled,
            'is_manual_client' => (bool) $specimen->is_manual_delivery_date_enabled,
            'assigned_user_ids' => $specimen->users->pluck('id')->toArray(),
            'assigned_users' => $specimen->users->map(fn ($u): array => ['id' => $u->id, 'name' => $u->name])->toArray(),
            'group_id' => $specimen->group_id,
            'group_name' => $specimen->group?->name,
            'created_at' => $specimen->created_at?->toISOString(),
        ];
    }

    /**
     * @param  array<int, int>  $ids
     * @param  array<int, array<string, mixed>>  $map
     * @return array<int, array<string, mixed>>
     */
    protected function pickItemsFromMap(array $ids, array $map): array
    {
        $items = [];
        foreach ($ids as $id) {
            if (isset($map[$id])) {
                $items[] = $map[$id];
            }
        }

        return $items;
    }

    /**
     * Compute internal and client delivery dates from a lightweight scalar specimen row.
     *
     * @param  Collection<int, SpecimenCategory>  $categoriesById
     * @return array{internal_date: string, client_date: string}
     */
    protected function computeDatesForRow(object $row, Collection $categoriesById): array
    {
        $baseRaw = $row->created_at ?? $row->received_at;
        $category = $row->specimen_category ? $categoriesById->get($row->specimen_category) : null;

        $clientCarbon = null;
        if ($baseRaw) {
            if (! empty($row->is_manual_delivery_date_enabled)) {
                $unit = $row->delivery_date_unit;
                $qty = $row->delivery_date_quantity;
            } else {
                $unit = $category?->unit;
                $qty = $category?->quantity;
            }

            if ($unit && $qty) {
                $clientCarbon = SpecimenDeliveryDateService::calculateDuration((string) $baseRaw, (int) $qty, (string) $unit);
            }
        }

        $internalCarbon = null;
        if ($baseRaw) {
            if (! empty($row->is_manual_delivery_date_intern_enabled)) {
                $intUnit = $row->delivery_date_intern_unit;
                $intQty = $row->delivery_date_intern_quantity;
            } else {
                $intUnit = $category?->intern_unit;
                $intQty = $category?->intern_quantity;
            }

            if ($intUnit && $intQty) {
                $internalCarbon = SpecimenDeliveryDateService::calculateDuration((string) $baseRaw, (int) $intQty, (string) $intUnit);
            }
        }

        $internalDate = $internalCarbon?->format('Y-m-d')
            ?? $clientCarbon?->format('Y-m-d')
            ?? ($row->received_at ? Carbon::parse((string) $row->received_at)->format('Y-m-d') : null)
            ?? Carbon::parse((string) $row->created_at)->format('Y-m-d');

        $clientDate = $clientCarbon?->format('Y-m-d') ?? $internalDate;

        return [
            'internal_date' => $internalDate,
            'client_date' => $clientDate,
        ];
    }

    /**
     * Calculate specimen duration in minutes for a pathologist using the preloaded durations map.
     *
     * @param  array<int, int>  $examIds
     * @param  array<int, array<int, int>>  $durationsMap
     */
    protected function calculateDurationMinutes(array $examIds, int $userId, array $durationsMap): int
    {
        if (empty($examIds)) {
            return WorkloadPressureCalculator::DEFAULT_EXAM_DURATION_MINUTES;
        }

        $total = 0;
        foreach ($examIds as $examId) {
            $total += $durationsMap[$userId][$examId] ?? WorkloadPressureCalculator::DEFAULT_EXAM_DURATION_MINUTES;
        }

        return $total;
    }

    /**
     * Format daily workload pressure metrics matching WorkloadPressureCalculator::calculateDailyWorkload.
     *
     * @return array<string, mixed>
     */
    protected function formatDailyWorkload(int $totalMinutes, int $specimenCount): array
    {
        $hours = round($totalMinutes / 60, 1);
        $capacity = WorkloadPressureCalculator::DAILY_CAPACITY_MINUTES;
        $percentage = $capacity > 0 ? (int) round(($totalMinutes / $capacity) * 100) : 0;

        if ($totalMinutes <= 336) {
            $color = 'green';
            $colorClass = 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/40 dark:border-emerald-800';
            $progressClass = 'bg-emerald-500';
            $label = 'Óptima';
        } elseif ($totalMinutes <= $capacity) {
            $color = 'yellow';
            $colorClass = 'text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/40 dark:border-amber-800';
            $progressClass = 'bg-amber-500';
            $label = 'Capacidad límite';
        } else {
            $color = 'red';
            $colorClass = 'text-red-700 bg-red-50 border-red-200 dark:text-red-400 dark:bg-red-950/40 dark:border-red-800 animate-pulse';
            $progressClass = 'bg-red-500';
            $label = 'Sobrecarga';
        }

        return [
            'total_minutes' => $totalMinutes,
            'hours' => $hours,
            'percentage' => $percentage,
            'color' => $color,
            'color_class' => $colorClass,
            'progress_class' => $progressClass,
            'label' => $label,
            'specimen_count' => $specimenCount,
            'formatted_time' => "{$hours}h / 8.0h",
        ];
    }

    /**
     * Build calendarDays containing active past dates plus continuous today..maxFutureDateStr.
     *
     * @param  array<string, bool>  $activeSpecimenDates
     * @return array<int, array<string, mixed>>
     */
    protected function buildCalendarDays(array $activeSpecimenDates, string $todayStr, string $maxFutureDateStr): array
    {
        $spanishDays = [
            0 => 'Dom', 1 => 'Lun', 2 => 'Mar', 3 => 'Mié',
            4 => 'Jue', 5 => 'Vie', 6 => 'Sáb',
        ];
        $spanishMonths = [
            1 => 'Ene', 2 => 'Feb', 3 => 'Mar', 4 => 'Abr',
            5 => 'May', 6 => 'Jun', 7 => 'Jul', 8 => 'Ago',
            9 => 'Sep', 10 => 'Oct', 11 => 'Nov', 12 => 'Dic',
        ];

        $pastDates = array_values(array_filter(
            array_keys($activeSpecimenDates),
            fn (string $d): bool => $d < $todayStr
        ));
        sort($pastDates);

        $days = [];
        foreach ($pastDates as $dateStr) {
            $days[] = $this->formatCalendarDay(Carbon::parse($dateStr)->startOfDay(), $todayStr, $spanishDays, $spanishMonths);
        }

        $cursor = Carbon::parse($todayStr)->startOfDay();
        $end = Carbon::parse($maxFutureDateStr)->startOfDay();
        while ($cursor->lte($end)) {
            $days[] = $this->formatCalendarDay($cursor->copy(), $todayStr, $spanishDays, $spanishMonths);
            $cursor->addDay();
        }

        return $days;
    }

    /**
     * @param  array<int, string>  $spanishDays
     * @param  array<int, string>  $spanishMonths
     * @return array<string, mixed>
     */
    protected function formatCalendarDay(Carbon $date, string $todayStr, array $spanishDays, array $spanishMonths): array
    {
        $dateStr = $date->format('Y-m-d');

        return [
            'date' => $dateStr,
            'day_name' => $spanishDays[$date->dayOfWeek],
            'day_number' => $date->format('d'),
            'month_name' => $spanishMonths[$date->month],
            'formatted' => "{$date->format('d')} {$spanishMonths[$date->month]}",
            'is_today' => $dateStr === $todayStr,
            'is_past' => $dateStr < $todayStr,
            'is_weekend' => $date->isWeekend(),
        ];
    }

    /**
     * @return array{current_page: int, per_page: int, total: int, has_more: bool, next_page: int|null}
     */
    protected function buildPaginationMeta(int $page, int $perPage, int $total): array
    {
        $hasMore = ($page * $perPage) < $total;

        return [
            'current_page' => $page,
            'per_page' => $perPage,
            'total' => $total,
            'has_more' => $hasMore,
            'next_page' => $hasMore ? $page + 1 : null,
        ];
    }

    /**
     * @return array<int, string>|null
     */
    protected function parseIdListFilter(mixed $rawValue): ?array
    {
        if ($rawValue === 'all' || $rawValue === null || $rawValue === '') {
            return null;
        }

        if ($rawValue === 'none' || (is_array($rawValue) && empty($rawValue))) {
            return [];
        }

        return is_array($rawValue) ? array_map('strval', $rawValue) : [strval($rawValue)];
    }
}
