<?php

namespace App\Services;

use App\Models\Priority;
use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenGroup;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class SpecimenBoardQueryService
{
    public const VALID_STATUSES = [
        'received',
        'macroscopic_review',
        'processing',
        'microscopic_review',
        'finalized',
        'delivered',
        'cancelled',
    ];

    public const DEFAULT_STATUSES = [
        'received',
        'macroscopic_review',
        'processing',
        'microscopic_review',
    ];

    public const MIN_SEARCH_LENGTH = 4;

    /**
     * Resolve paginated priorities and optional available groups for the board/list.
     *
     * @param  array{
     *     statuses: array<int, string>,
     *     specimen_type_ids: array<int, string>|null,
     *     examination_ids: array<int, string>|null,
     *     date_from: string|null,
     *     date_to: string|null,
     *     search: string|null,
     *     group_id?: int|null,
     *     expired_only?: bool,
     *     sort_order?: string,
     *     cuttings_only?: bool,
     *     cuttings_date_from?: string|null,
     *     cuttings_date_to?: string|null,
     *     assigned_user_id?: int|null,
     *     exact_specimen_code?: string|null,
     * }  $filters
     * @return array{
     *     priorities: Collection<int, Priority>,
     *     available_groups: array<int, array{id: int, name: string}>,
     * }
     */
    public function resolveBoardData(
        array $filters,
        int $perPage,
        string $priorityOrderDirection = 'desc',
        bool $includeAvailableGroups = false,
        bool $forMyAssignments = false,
    ): array {
        $priorities = Priority::query()
            ->orderBy('order', $priorityOrderDirection === 'asc' ? 'asc' : 'desc')
            ->get(['id', 'name', 'color', 'order']);

        $availableGroups = [];

        if ($includeAvailableGroups) {
            $groupIds = $this->buildFilteredBaseQuery($filters, includeGroupFilter: false, forMyAssignments: $forMyAssignments)
                ->whereNotNull('specimen.group_id')
                ->distinct()
                ->pluck('specimen.group_id');

            if ($groupIds->isNotEmpty()) {
                $availableGroups = SpecimenGroup::query()
                    ->whereIn('id', $groupIds)
                    ->orderBy('name')
                    ->get(['id', 'name'])
                    ->map(fn (SpecimenGroup $group): array => [
                        'id' => $group->id,
                        'name' => $group->name,
                    ])
                    ->values()
                    ->all();
            }
        }

        $lightweightRowsByPriority = $this->fetchSortedLightweightRows(
            $filters,
            priorityId: null,
            forMyAssignments: $forMyAssignments,
        );

        $allPageIds = [];
        $pageRowsByPriority = [];
        $paginationByPriority = [];

        foreach ($priorities as $priority) {
            $rows = $lightweightRowsByPriority->get($priority->id, collect());
            $total = $rows->count();
            $pageRows = $rows->slice(0, $perPage)->values();
            $pageIds = $pageRows->pluck('id')->all();

            $pageRowsByPriority[$priority->id] = $pageRows;
            $allPageIds = array_merge($allPageIds, $pageIds);

            $hasMore = $total > $perPage;
            $paginationByPriority[$priority->id] = [
                'current_page' => 1,
                'per_page' => $perPage,
                'total' => $total,
                'has_more' => $hasMore,
                'next_page' => $hasMore ? 2 : null,
            ];
        }

        $hydratedById = $this->hydrateSpecimensByIds($allPageIds, $forMyAssignments);

        $priorities->each(function (Priority $priority) use ($pageRowsByPriority, $paginationByPriority, $hydratedById): void {
            $orderedSpecimens = $this->mapRowsToHydratedSpecimens(
                $pageRowsByPriority[$priority->id] ?? collect(),
                $hydratedById,
            );

            $priority->setRelation('specimens', $orderedSpecimens);
            $priority->setAttribute('pagination', $paginationByPriority[$priority->id]);
        });

        return [
            'priorities' => $priorities,
            'available_groups' => $availableGroups,
        ];
    }

    /**
     * Load a specific page of specimens for a single priority column/table.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     priority_id: int,
     *     specimens: array<int, Specimen>,
     *     pagination: array{
     *         current_page: int,
     *         per_page: int,
     *         total: int,
     *         has_more: bool,
     *         next_page: int|null,
     *     },
     * }
     */
    public function loadMoreForPriority(
        int $priorityId,
        int $page,
        int $perPage,
        array $filters,
        bool $forMyAssignments = false,
    ): array {
        $page = max(1, $page);
        $perPage = max(1, min(50, $perPage));

        $rows = $this->fetchSortedLightweightRows(
            $filters,
            priorityId: $priorityId,
            forMyAssignments: $forMyAssignments,
        )->get($priorityId, collect());

        $total = $rows->count();
        $offset = ($page - 1) * $perPage;
        $pageRows = $rows->slice($offset, $perPage)->values();
        $pageIds = $pageRows->pluck('id')->all();

        $hydratedById = $this->hydrateSpecimensByIds($pageIds, $forMyAssignments);
        $orderedSpecimens = $this->mapRowsToHydratedSpecimens($pageRows, $hydratedById)->all();

        $hasMore = ($offset + count($orderedSpecimens)) < $total;

        return [
            'priority_id' => $priorityId,
            'specimens' => $orderedSpecimens,
            'pagination' => [
                'current_page' => $page,
                'per_page' => $perPage,
                'total' => $total,
                'has_more' => $hasMore,
                'next_page' => $hasMore ? $page + 1 : null,
            ],
        ];
    }

    /**
     * Parse and normalize status filter from request or cookie.
     *
     * @return array<int, string>
     */
    public static function resolveStatuses(mixed $requestStatuses, ?string $cookieValue, bool $hasRequestParam): array
    {
        $statuses = $requestStatuses;

        if (! $hasRequestParam && $cookieValue) {
            $statuses = json_decode($cookieValue, true);
        }

        if (! $statuses || ! is_array($statuses)) {
            return self::DEFAULT_STATUSES;
        }

        $filtered = array_values(array_intersect($statuses, self::VALID_STATUSES));

        return empty($filtered) ? self::DEFAULT_STATUSES : $filtered;
    }

    /**
     * Parse 'all' | 'none' | array | scalar ID filter.
     *
     * @return array<int, string>|null
     */
    public static function parseIdListFilter(mixed $rawValue): ?array
    {
        if ($rawValue === 'all' || $rawValue === null || $rawValue === '') {
            return null;
        }

        if ($rawValue === 'none' || (is_array($rawValue) && empty($rawValue))) {
            return [];
        }

        return is_array($rawValue) ? array_map('strval', $rawValue) : [strval($rawValue)];
    }

    /**
     * Format ID list filter back for Inertia filter props.
     *
     * @param  array<int, string>|null  $ids
     * @return string|array<int, string>
     */
    public static function formatIdListFilter(?array $ids): string|array
    {
        if ($ids === null) {
            return 'all';
        }

        return empty($ids) ? 'none' : $ids;
    }

    /**
     * Fetch lightweight specimen rows, apply due-date expiration filter & sorting, and group by priority_id.
     *
     * @param  array<string, mixed>  $filters
     * @return Collection<int, Collection<int, object>>
     */
    protected function fetchSortedLightweightRows(
        array $filters,
        ?int $priorityId,
        bool $forMyAssignments,
    ): Collection {
        $query = $this->buildFilteredBaseQuery(
            $filters,
            includeGroupFilter: true,
            forMyAssignments: $forMyAssignments,
        );

        if ($priorityId !== null) {
            $query->where('specimen.priority_id', $priorityId);
        }

        if (! $forMyAssignments) {
            $query->leftJoin(
                DB::raw('(SELECT specimen_id, priority_id, MIN(`order`) as board_order FROM priorities_specimens_order GROUP BY specimen_id, priority_id) as pso'),
                function ($join): void {
                    $join->on('specimen.id', '=', 'pso.specimen_id')
                        ->on('specimen.priority_id', '=', 'pso.priority_id');
                },
            );
        }

        $selectColumns = [
            'specimen.id',
            'specimen.priority_id',
            'specimen.status',
            'specimen.created_at',
            'specimen.received_at',
            'specimen.specimen_category',
            'specimen.is_manual_delivery_date_intern_enabled',
            'specimen.delivery_date_intern_unit',
            'specimen.delivery_date_intern_quantity',
            'specimen.is_manual_delivery_date_enabled',
            'specimen.delivery_date_unit',
            'specimen.delivery_date_quantity',
        ];

        if (! $forMyAssignments) {
            $selectColumns[] = 'pso.board_order';
        }

        $rawRows = $query->select($selectColumns)->toBase()->get();
        $grouped = collect();

        if ($rawRows->isNotEmpty()) {
            $categoriesById = SpecimenCategory::query()
                ->get(['id', 'unit', 'quantity', 'intern_unit', 'intern_quantity'])
                ->keyBy('id');

            $expiredOnly = (bool) ($filters['expired_only'] ?? false);
            $sortOrder = ($filters['sort_order'] ?? 'desc') === 'asc' ? 'asc' : 'desc';
            $nowTimestamp = Carbon::now()->getTimestamp();

            $computedRows = [];

            foreach ($rawRows as $row) {
                $dueMeta = $this->computeDueMetadata($row, $categoriesById, $nowTimestamp);

                if ($expiredOnly && ! $dueMeta['is_expired']) {
                    continue;
                }

                $row->due_timestamp = $dueMeta['timestamp'];
                $row->created_timestamp = $row->created_at ? strtotime((string) $row->created_at) : 0;
                $computedRows[] = $row;
            }

            $grouped = collect($computedRows)->groupBy('priority_id')->map(function (Collection $priorityRows) use ($sortOrder, $forMyAssignments): Collection {
                $items = $priorityRows->all();

                usort($items, function (object $a, object $b) use ($sortOrder, $forMyAssignments): int {
                    if ($a->due_timestamp !== $b->due_timestamp) {
                        return $sortOrder === 'asc'
                            ? ($a->due_timestamp <=> $b->due_timestamp)
                            : ($b->due_timestamp <=> $a->due_timestamp);
                    }

                    if (! $forMyAssignments) {
                        $boardA = $a->board_order ?? PHP_INT_MAX;
                        $boardB = $b->board_order ?? PHP_INT_MAX;
                        if ($boardA !== $boardB) {
                            return $boardA <=> $boardB;
                        }
                    }

                    if ($a->created_timestamp !== $b->created_timestamp) {
                        return $b->created_timestamp <=> $a->created_timestamp;
                    }

                    return $b->id <=> $a->id;
                });

                return collect($items);
            });
        }

        if (! $forMyAssignments) {
            $this->applyExactCodeSearchFallback($grouped, $filters, $priorityId);
        }

        return $grouped;
    }

    /**
     * Ensure an exact specimen sequence_code search match is always included on the Kanban board regardless of active filters.
     *
     * @param  Collection<int, Collection<int, object>>  $grouped
     * @param  array<string, mixed>  $filters
     */
    protected function applyExactCodeSearchFallback(Collection $grouped, array $filters, ?int $priorityId): void
    {
        $search = trim((string) ($filters['search'] ?? ''));

        if (mb_strlen($search) < self::MIN_SEARCH_LENGTH) {
            return;
        }

        $exactSpecimen = $this->findExactCodeMatch($search);

        if (! $exactSpecimen) {
            return;
        }

        $targetPriorityId = (int) $exactSpecimen->priority_id;

        if ($priorityId !== null && $targetPriorityId !== $priorityId) {
            return;
        }

        $priorityRows = $grouped->get($targetPriorityId, collect());
        $exactRow = null;
        $otherRows = [];

        foreach ($priorityRows as $row) {
            if ((int) $row->id === (int) $exactSpecimen->id) {
                $row->is_exact_search_match = true;
                $row->exact_match_bypassed_filters = false;
                $exactRow = $row;
            } else {
                $otherRows[] = $row;
            }
        }

        if ($exactRow === null) {
            $exactRow = (object) [
                'id' => (int) $exactSpecimen->id,
                'priority_id' => $targetPriorityId,
                'is_exact_search_match' => true,
                'exact_match_bypassed_filters' => true,
            ];
        }

        $grouped->put($targetPriorityId, collect([$exactRow])->merge($otherRows)->values());
    }

    /**
     * Find an active specimen matching the given sequence_code exactly (with case-insensitive fallback).
     */
    protected function findExactCodeMatch(string $search): ?object
    {
        $select = [
            'specimen.id',
            'specimen.priority_id',
            'specimen.sequence_code',
        ];

        $exact = Specimen::query()
            ->where('specimen.active', true)
            ->where('specimen.sequence_code', $search)
            ->toBase()
            ->first($select);

        if (! $exact) {
            $exact = Specimen::query()
                ->where('specimen.active', true)
                ->whereRaw('LOWER(specimen.sequence_code) = ?', [mb_strtolower($search)])
                ->toBase()
                ->first($select);
        }

        return $exact;
    }

    /**
     * Map lightweight page rows to hydrated Specimen models with exact-search-match flags attached.
     *
     * @param  Collection<int, object>  $pageRows
     * @param  Collection<int, Specimen>  $hydratedById
     * @return Collection<int, Specimen>
     */
    protected function mapRowsToHydratedSpecimens(Collection $pageRows, Collection $hydratedById): Collection
    {
        return $pageRows
            ->map(function (object $row) use ($hydratedById): ?Specimen {
                $specimen = $hydratedById->get((int) $row->id);

                if ($specimen && ! empty($row->is_exact_search_match)) {
                    $specimen->setAttribute('is_exact_search_match', true);
                    $specimen->setAttribute('exact_match_bypassed_filters', (bool) ($row->exact_match_bypassed_filters ?? false));
                }

                return $specimen;
            })
            ->filter()
            ->values();
    }

    /**
     * Build the base Eloquent query with all SQL-level filters applied.
     *
     * @param  array<string, mixed>  $filters
     */
    protected function buildFilteredBaseQuery(
        array $filters,
        bool $includeGroupFilter,
        bool $forMyAssignments,
    ): Builder {
        $query = Specimen::query()->where('specimen.active', true);

        if ($forMyAssignments && ! empty($filters['assigned_user_id'])) {
            $userId = (int) $filters['assigned_user_id'];
            $query->where(function (Builder $q) use ($userId): void {
                $q->whereHas('users', function (Builder $sub) use ($userId): void {
                    $sub->where('users.id', $userId);
                })->orWhereHas('collaborators', function (Builder $sub) use ($userId): void {
                    $sub->where('users.id', $userId);
                });
            });
        }

        $applyAttributeFilters = function (Builder $sub) use ($filters, $includeGroupFilter, $forMyAssignments): void {
            $statuses = $filters['statuses'] ?? [];
            if (! empty($statuses)) {
                $sub->whereIn('specimen.status', $statuses);
            }

            $specimenTypeIds = $filters['specimen_type_ids'] ?? null;
            if ($specimenTypeIds !== null) {
                if (empty($specimenTypeIds)) {
                    $sub->whereRaw('1 = 0');
                } else {
                    $sub->whereIn('specimen.specimen_type', $specimenTypeIds);
                }
            }

            $examinationIds = $filters['examination_ids'] ?? null;
            if ($examinationIds !== null) {
                if (empty($examinationIds)) {
                    $sub->whereRaw('1 = 0');
                } else {
                    $sub->where(function (Builder $examQ) use ($examinationIds, $forMyAssignments): void {
                        $examQ->whereIn('specimen.specimen_type_examination', $examinationIds)
                            ->orWhereHas('examinations', function (Builder $pivotQ) use ($examinationIds): void {
                                $pivotQ->whereIn('specimen_type_examination.id', $examinationIds);
                            });

                        if ($forMyAssignments) {
                            $examQ->orWhereHas('invoiceRelation.invoiceSpecimens', function (Builder $invQ) use ($examinationIds): void {
                                $invQ->whereIn('examination_id', $examinationIds);
                            })->orWhereHas('group.invoice.invoiceSpecimens', function (Builder $groupInvQ) use ($examinationIds): void {
                                $groupInvQ->whereIn('examination_id', $examinationIds);
                            });
                        }
                    });
                }
            }

            $dateFrom = $filters['date_from'] ?? null;
            if (! empty($dateFrom)) {
                $sub->where('specimen.created_at', '>=', $dateFrom.' 00:00:00');
            }

            $dateTo = $filters['date_to'] ?? null;
            if (! empty($dateTo)) {
                $sub->where('specimen.created_at', '<=', $dateTo.' 23:59:59');
            }

            if ($includeGroupFilter && ! empty($filters['group_id'])) {
                $sub->where('specimen.group_id', (int) $filters['group_id']);
            }

            if ($forMyAssignments && ! empty($filters['cuttings_only'])) {
                $cuttingsFrom = $filters['cuttings_date_from'] ?? null;
                $cuttingsTo = $filters['cuttings_date_to'] ?? null;

                $sub->whereHas('cuttings', function (Builder $cuttingQ) use ($cuttingsFrom, $cuttingsTo): void {
                    if (! empty($cuttingsFrom)) {
                        $cuttingQ->where('cuttings.created_at', '>=', $cuttingsFrom.' 00:00:00');
                    }

                    if (! empty($cuttingsTo)) {
                        $cuttingQ->where('cuttings.created_at', '<=', $cuttingsTo.' 23:59:59');
                    }
                });
            }

            $search = trim((string) ($filters['search'] ?? ''));
            if (mb_strlen($search) >= self::MIN_SEARCH_LENGTH) {
                $this->applySearchFilter($sub, $search);
            }
        };

        $exactSpecimenCode = trim((string) ($filters['exact_specimen_code'] ?? ''));
        if ($exactSpecimenCode !== '' && ! $forMyAssignments) {
            $query->where(function (Builder $q) use ($applyAttributeFilters, $exactSpecimenCode): void {
                $q->where($applyAttributeFilters)
                    ->orWhere('specimen.sequence_code', $exactSpecimenCode);
            });
        } else {
            $applyAttributeFilters($query);
        }

        return $query;
    }

    /**
     * Apply tokenized, accent/punctuation-tolerant server search across specimen, customer, and invoice fields.
     */
    protected function applySearchFilter(Builder $query, string $search): void
    {
        $tokens = array_values(array_filter(preg_split('/\s+/', trim($search)) ?: []));

        if (empty($tokens)) {
            return;
        }

        foreach ($tokens as $token) {
            $escapedToken = $this->escapeLike($token);
            $asciiToken = $this->escapeLike(Str::ascii($token));
            $alphanumeric = preg_replace('/[^a-zA-Z0-9]/', '', Str::ascii($token)) ?? '';
            $numericId = ctype_digit(ltrim($token, '#')) ? (int) ltrim($token, '#') : null;

            $query->where(function (Builder $tq) use ($escapedToken, $asciiToken, $alphanumeric, $numericId): void {
                $tq->where('specimen.sequence_code', 'like', "%{$escapedToken}%");

                if ($asciiToken !== $escapedToken) {
                    $tq->orWhere('specimen.sequence_code', 'like', "%{$asciiToken}%");
                }

                if ($alphanumeric !== '') {
                    $tq->orWhereRaw("REPLACE(REPLACE(specimen.sequence_code, '-', ''), ' ', '') LIKE ?", ["%{$alphanumeric}%"]);
                }

                if ($numericId !== null && $numericId > 0) {
                    $tq->orWhere('specimen.id', $numericId);
                }

                $tq->orWhereHas('customerRelation', function (Builder $cq) use ($escapedToken, $asciiToken, $alphanumeric): void {
                    $this->applyCustomerColumnsLike($cq, $escapedToken, $asciiToken, $alphanumeric);
                });

                $tq->orWhereHas('invoiceRelation', function (Builder $iq) use ($escapedToken, $asciiToken, $alphanumeric): void {
                    $this->applyInvoiceColumnsLike($iq, $escapedToken, $asciiToken, $alphanumeric);
                });

                $tq->orWhereHas('group.invoice', function (Builder $giq) use ($escapedToken, $asciiToken, $alphanumeric): void {
                    $this->applyInvoiceColumnsLike($giq, $escapedToken, $asciiToken, $alphanumeric);
                });
            });
        }
    }

    protected function applyCustomerColumnsLike(Builder $query, string $escapedToken, string $asciiToken, string $alphanumeric): void
    {
        $query->where(function (Builder $q) use ($escapedToken, $asciiToken, $alphanumeric): void {
            $q->where('name', 'like', "%{$escapedToken}%")
                ->orWhere('id_number', 'like', "%{$escapedToken}%");

            if ($asciiToken !== $escapedToken) {
                $q->orWhere('name', 'like', "%{$asciiToken}%");
            }

            if ($alphanumeric !== '') {
                $q->orWhereRaw("REPLACE(REPLACE(REPLACE(id_number, '-', ''), ' ', ''), '.', '') LIKE ?", ["%{$alphanumeric}%"]);
            }
        });
    }

    protected function applyInvoiceColumnsLike(Builder $query, string $escapedToken, string $asciiToken, string $alphanumeric): void
    {
        $query->where(function (Builder $q) use ($escapedToken, $asciiToken, $alphanumeric): void {
            $q->where('full_invoice_number', 'like', "%{$escapedToken}%")
                ->orWhere('invoice_number', 'like', "%{$escapedToken}%");

            if ($alphanumeric !== '') {
                $q->orWhereRaw("REPLACE(REPLACE(full_invoice_number, '-', ''), ' ', '') LIKE ?", ["%{$alphanumeric}%"])
                    ->orWhere('invoice_number', 'like', "%{$alphanumeric}%");
            }

            $q->orWhereHas('individualCustomer', function (Builder $icq) use ($escapedToken, $asciiToken, $alphanumeric): void {
                $this->applyCustomerColumnsLike($icq, $escapedToken, $asciiToken, $alphanumeric);
            });
        });
    }

    /**
     * Hydrate full Eloquent Specimen models only for the requested page IDs.
     *
     * @param  array<int, int>  $ids
     * @return Collection<int, Specimen>
     */
    protected function hydrateSpecimensByIds(array $ids, bool $forMyAssignments): Collection
    {
        $uniqueIds = array_values(array_unique(array_filter($ids)));

        if (empty($uniqueIds)) {
            return collect();
        }

        $relations = [
            'customerRelation:id,name,id_number',
            'type:id,name,requires_report',
            'examination:id,name',
            'examinations:id,name',
            'category:id,name,unit,quantity,intern_unit,intern_quantity',
            'group:id,name,invoice_id',
            'group.invoice:id,full_invoice_number,invoice_number,individual_customer_id',
            'group.invoice.individualCustomer:id,name,id_number',
            'invoiceRelation:id,specimen_id,full_invoice_number,invoice_number,individual_customer_id',
            'invoiceRelation.individualCustomer:id,name,id_number',
            'users:users.id,name',
            'collaborators:users.id,name',
        ];

        if ($forMyAssignments) {
            $relations = array_merge($relations, [
                'priority:id,name,color,order',
                'specimenExaminations:id,specimen_id,examination_id',
                'specimenExaminations.examination:id,name',
                'workOrders:id,specimen_id,work_order_type_id,work_order_task_id,quantity,status,priority,comments,due_date,completed_at,created_at',
                'workOrders.task:id,name',
                'workOrders.users:users.id,name',
                'cuttings:id,specimen_id,code_id,prefix_id,description,number_of_cuttings,cuttings_description,number_of_slides,cutting_slide_types,status,comments,responsible_id,is_new_cut,created_at',
                'cuttings.code:id,code,color',
                'cuttings.prefix:id,prefix',
                'cuttings.responsible:id,name',
            ]);
        }

        $specimens = Specimen::query()
            ->whereIn('id', $uniqueIds)
            ->with($relations)
            ->get();

        $specimens->each(function (Specimen $specimen) use ($forMyAssignments): void {
            if (! $forMyAssignments) {
                $specimen->makeHidden([
                    'expected_finalization_date',
                    'expected_internal_finalization_date',
                    'next_status',
                    'next_status_label',
                ]);

                return;
            }

            $hidden = [
                'expected_finalization_date',
                'expected_internal_finalization_date',
            ];

            if ($specimen->type?->requires_report ?? true) {
                $hidden[] = 'next_status';
                $hidden[] = 'next_status_label';
            }

            $specimen->makeHidden($hidden);
        });

        return $specimens->keyBy('id');
    }

    /**
     * Compute due-date timestamp and expiration status matching frontend getSpecimenDueDate/getSpecimenDueDateInfo.
     *
     * @param  Collection<int, SpecimenCategory>  $categoriesById
     * @return array{timestamp: int, is_expired: bool}
     */
    protected function computeDueMetadata(object $row, Collection $categoriesById, int $nowTimestamp): array
    {
        $baseRaw = $row->created_at ?? $row->received_at;
        $baseCarbon = $baseRaw ? Carbon::parse((string) $baseRaw) : Carbon::createFromTimestamp($nowTimestamp);

        $category = $row->specimen_category ? $categoriesById->get($row->specimen_category) : null;

        $quantity = null;
        $unit = null;

        // 1. Internal delivery duration (manual override > category)
        if (! empty($row->is_manual_delivery_date_intern_enabled)) {
            $qty = (int) ($row->delivery_date_intern_quantity ?? 0);
            if ($qty > 0) {
                $quantity = $qty;
                $unit = (string) ($row->delivery_date_intern_unit ?: 'minutes');
            }
        } elseif ($category && $category->intern_quantity && $category->intern_unit) {
            $quantity = (int) $category->intern_quantity;
            $unit = (string) $category->intern_unit;
        }

        // 2. Fallback to client delivery duration (manual override > category)
        if ($quantity === null || $unit === null) {
            if (! empty($row->is_manual_delivery_date_enabled)) {
                $qty = (int) ($row->delivery_date_quantity ?? 0);
                if ($qty > 0) {
                    $quantity = $qty;
                    $unit = (string) ($row->delivery_date_unit ?: 'minutes');
                }
            } elseif ($category && $category->quantity && $category->unit) {
                $quantity = (int) $category->quantity;
                $unit = (string) $category->unit;
            }
        }

        if ($quantity === null || $unit === null || $quantity <= 0) {
            return [
                'timestamp' => $baseCarbon->getTimestamp(),
                'is_expired' => false,
            ];
        }

        $dueCarbon = SpecimenDeliveryDateService::calculateDuration($baseCarbon, $quantity, $unit);
        $dueTimestamp = $dueCarbon->getTimestamp();

        $isCompleted = in_array((string) $row->status, ['finalized', 'delivered', 'cancelled'], true);

        return [
            'timestamp' => $dueTimestamp,
            'is_expired' => ! $isCompleted && $dueTimestamp < $nowTimestamp,
        ];
    }

    protected function escapeLike(string $value): string
    {
        return addcslashes($value, '\\%_');
    }
}
