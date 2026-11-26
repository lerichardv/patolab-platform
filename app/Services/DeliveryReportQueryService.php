<?php

namespace App\Services;

use App\Models\Specimen;
use App\Models\SpecimenCategory;
use App\Models\SpecimenTypeExamination;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

class DeliveryReportQueryService
{
    private const SCAN_CHUNK_SIZE = 2000;

    /**
     * Resolve request filters and delivery/internal date windows.
     *
     * @return array{
     *     search: ?string,
     *     customer_id: ?string,
     *     specimen_type_ids: ?array<int, string>,
     *     examination_ids: ?array<int, string>,
     *     pathologist_ids: ?array<int, string>,
     *     date_from: ?string,
     *     date_to: ?string,
     *     internal_date_from: ?string,
     *     internal_date_to: ?string,
     *     per_page: int,
     *     page: int,
     * }
     */
    public function resolveFilters(Request $request): array
    {
        $userId = auth()->id();
        $hasInternalDate = $request->filled('internal_date_from') || $request->filled('internal_date_to');
        $hasDeliveryDate = $request->filled('date_from') || $request->filled('date_to');

        if ($hasInternalDate && ! $hasDeliveryDate) {
            $dateFrom = $request->get('date_from');
            $dateTo = $request->get('date_to');
        } else {
            $resolvedDates = DateFilterService::resolveFilter(
                $request->cookie("date_filter_report_delivery_user_{$userId}"),
                $request->get('date_from'),
                $request->get('date_to')
            );

            $dateFrom = $resolvedDates['from'];
            $dateTo = $resolvedDates['to'];
        }

        $perPage = $request->integer('per_page', 15);
        if (! in_array($perPage, [15, 25, 50, 100], true)) {
            $perPage = 15;
        }

        return [
            'search' => $request->filled('search') ? (string) $request->get('search') : null,
            'customer_id' => ($request->filled('customer_id') && $request->get('customer_id') !== 'all')
                ? (string) $request->get('customer_id')
                : null,
            'specimen_type_ids' => $this->parseMultiIdFilter($request, 'specimen_type_id'),
            'examination_ids' => $this->parseMultiIdFilter($request, 'examination_id'),
            'pathologist_ids' => $this->parseMultiIdFilter($request, 'pathologist_id'),
            'date_from' => $dateFrom ?: null,
            'date_to' => $dateTo ?: null,
            'internal_date_from' => $request->filled('internal_date_from') ? (string) $request->get('internal_date_from') : null,
            'internal_date_to' => $request->filled('internal_date_to') ? (string) $request->get('internal_date_to') : null,
            'per_page' => $perPage,
            'page' => max(1, (int) $request->get('page', 1)),
        ];
    }

    /**
     * Resolve paginated specimens (only hydrating current page) and aggregated summary counts in constant memory.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     specimens: LengthAwarePaginator,
     *     summary: Collection<int, array{specimen_type_name: string, examination_name: string, total: int}>,
     * }
     */
    public function resolveReportData(Request $request, array $filters): array
    {
        $resolved = $this->resolveMatchingIdsAndSummaryCounts($filters);
        $matchingIds = $resolved['ids'];
        $examCounts = $resolved['exam_counts'];

        $total = count($matchingIds);
        $perPage = (int) $filters['per_page'];
        $page = (int) $filters['page'];
        $pageIds = array_slice($matchingIds, ($page - 1) * $perPage, $perPage);

        $hydratedPage = $this->hydrateSpecimensByIds($pageIds, hideStatusAccessors: true);

        $paginated = (new LengthAwarePaginator(
            $hydratedPage,
            $total,
            $perPage,
            $page,
            ['path' => $request->url(), 'query' => $request->query()]
        ))->withQueryString();

        $summary = $this->formatSummary($examCounts);

        return [
            'specimens' => $paginated,
            'summary' => $summary,
        ];
    }

    /**
     * Scan lightweight scalar rows in chunks, returning matching specimen IDs and exam summary counts.
     *
     * @param  array<string, mixed>  $filters
     * @return array{
     *     ids: array<int, int>,
     *     exam_counts: array<string, int>,
     * }
     */
    public function resolveMatchingIdsAndSummaryCounts(array $filters): array
    {
        $categoriesById = SpecimenCategory::query()
            ->get(['id', 'unit', 'quantity', 'intern_unit', 'intern_quantity'])
            ->keyBy('id');

        $query = $this->buildBaseQuery($filters, $categoriesById);

        $dateFromCarbon = ! empty($filters['date_from']) ? Carbon::parse((string) $filters['date_from'])->startOfDay() : null;
        $dateToCarbon = ! empty($filters['date_to']) ? Carbon::parse((string) $filters['date_to'])->endOfDay() : null;
        $internalFromCarbon = ! empty($filters['internal_date_from']) ? Carbon::parse((string) $filters['internal_date_from'])->startOfDay() : null;
        $internalToCarbon = ! empty($filters['internal_date_to']) ? Carbon::parse((string) $filters['internal_date_to'])->endOfDay() : null;

        $matchingIds = [];
        $examCounts = [];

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

        $query->select($selectColumns)
            ->toBase()
            ->chunkById(self::SCAN_CHUNK_SIZE, function (Collection $rows) use (
                $categoriesById,
                $dateFromCarbon,
                $dateToCarbon,
                $internalFromCarbon,
                $internalToCarbon,
                &$matchingIds,
                &$examCounts,
            ): void {
                $chunkMatchingRows = [];
                $chunkMatchingIds = [];

                foreach ($rows as $row) {
                    if ($dateFromCarbon || $dateToCarbon) {
                        $deliveryDate = $this->computeEstimatedDate($row, $categoriesById, internal: false);
                        if (! $deliveryDate) {
                            continue;
                        }
                        if ($dateFromCarbon && $deliveryDate->lessThan($dateFromCarbon)) {
                            continue;
                        }
                        if ($dateToCarbon && $deliveryDate->greaterThan($dateToCarbon)) {
                            continue;
                        }
                    }

                    if ($internalFromCarbon || $internalToCarbon) {
                        $internalDate = $this->computeEstimatedDate($row, $categoriesById, internal: true);
                        if (! $internalDate) {
                            continue;
                        }
                        if ($internalFromCarbon && $internalDate->lessThan($internalFromCarbon)) {
                            continue;
                        }
                        if ($internalToCarbon && $internalDate->greaterThan($internalToCarbon)) {
                            continue;
                        }
                    }

                    $id = (int) $row->id;
                    $matchingIds[] = $id;
                    $chunkMatchingIds[] = $id;
                    $chunkMatchingRows[$id] = $row;
                }

                if (empty($chunkMatchingIds)) {
                    return;
                }

                // Aggregate examination counts for this chunk directly from pivot rows, falling back to legacy column
                $pivotsBySpecimen = DB::table('specimen_examinations')
                    ->whereIn('specimen_id', $chunkMatchingIds)
                    ->get(['specimen_id', 'examination_id'])
                    ->groupBy('specimen_id');

                foreach ($chunkMatchingRows as $id => $row) {
                    $typeId = (int) $row->specimen_type;
                    $pivots = $pivotsBySpecimen->get($id);

                    if ($pivots && $pivots->isNotEmpty()) {
                        $uniqueExamIds = $pivots->pluck('examination_id')->unique();
                        foreach ($uniqueExamIds as $examId) {
                            $key = $typeId.':'.(int) $examId;
                            $examCounts[$key] = ($examCounts[$key] ?? 0) + 1;
                        }
                    } elseif (! empty($row->specimen_type_examination)) {
                        $key = $typeId.':'.(int) $row->specimen_type_examination;
                        $examCounts[$key] = ($examCounts[$key] ?? 0) + 1;
                    }
                }
            }, 'specimen.id', 'id');

        return [
            'ids' => $matchingIds,
            'exam_counts' => $examCounts,
        ];
    }

    /**
     * Format aggregated examination counts into the report summary breakdown.
     *
     * @param  array<string, int>  $examCounts
     * @return Collection<int, array{specimen_type_name: string, examination_name: string, total: int}>
     */
    public function formatSummary(array $examCounts): Collection
    {
        return SpecimenTypeExamination::with('type:id,name')
            ->where('active', true)
            ->get(['id', 'specimen_type', 'name'])
            ->map(function (SpecimenTypeExamination $exam) use ($examCounts): array {
                $key = $exam->specimen_type.':'.$exam->id;

                return [
                    'specimen_type_name' => $exam->type?->name ?? 'N/A',
                    'examination_name' => $exam->name,
                    'total' => $examCounts[$key] ?? 0,
                ];
            })
            ->values();
    }

    /**
     * Hydrate full Eloquent Specimen models only for the requested IDs, preserving order.
     *
     * @param  array<int, int>  $ids
     * @return Collection<int, Specimen>
     */
    public function hydrateSpecimensByIds(array $ids, bool $hideStatusAccessors = false): Collection
    {
        if (empty($ids)) {
            return collect();
        }

        $specimens = Specimen::with([
            'customerRelation:id,name,id_number',
            'type:id,name',
            'examination:id,name',
            'specimenExaminations:id,specimen_id,examination_id',
            'specimenExaminations.examination:id,name',
            'examinations:id,name',
            'invoiceSpecimens:id,specimen_id,examination_id,quantity',
            'invoiceSpecimens.examination:id,name',
            'category:id,name,quantity,unit,intern_quantity,intern_unit',
            'users:users.id,name,email',
        ])
            ->whereIn('id', $ids)
            ->get()
            ->keyBy('id');

        return collect($ids)
            ->map(function (int $id) use ($specimens, $hideStatusAccessors): ?Specimen {
                /** @var Specimen|null $specimen */
                $specimen = $specimens->get($id);
                if (! $specimen) {
                    return null;
                }

                if ($hideStatusAccessors) {
                    $specimen->makeHidden([
                        'status_color',
                        'status_label',
                        'next_status',
                        'next_status_label',
                    ]);
                }

                $specimen->setAttribute('examination_items', $this->getSpecimenExaminations($specimen));

                return $specimen;
            })
            ->filter()
            ->values();
    }

    /**
     * Resolve examination names and quantities for a specimen.
     *
     * @return array<int, array{name: string, quantity: int}>
     */
    public function getSpecimenExaminations(?Specimen $specimen): array
    {
        if (! $specimen) {
            return [];
        }

        $items = collect();

        if ($specimen->invoiceSpecimens && $specimen->invoiceSpecimens->isNotEmpty()) {
            foreach ($specimen->invoiceSpecimens as $is) {
                $name = $is->examination?->name;
                if (! $name && $is->examination_id) {
                    $name = $specimen->specimenExaminations
                        ?->firstWhere('examination_id', $is->examination_id)
                        ?->examination?->name
                        ?? $specimen->examinations
                            ?->firstWhere('id', $is->examination_id)
                            ?->name;
                }

                if ($name) {
                    $items->push([
                        'name' => $name,
                        'quantity' => (int) ($is->quantity ?: 1),
                    ]);
                }
            }
        }

        if ($items->isEmpty() && $specimen->specimenExaminations && $specimen->specimenExaminations->isNotEmpty()) {
            foreach ($specimen->specimenExaminations as $se) {
                if ($se->examination?->name) {
                    $matchingIs = $specimen->invoiceSpecimens?->firstWhere('examination_id', $se->examination_id);
                    $qty = $matchingIs ? (int) ($matchingIs->quantity ?: 1) : 1;

                    $items->push([
                        'name' => $se->examination->name,
                        'quantity' => $qty,
                    ]);
                }
            }
        }

        if ($items->isEmpty() && $specimen->examinations && $specimen->examinations->isNotEmpty()) {
            foreach ($specimen->examinations as $exam) {
                if ($exam->name) {
                    $matchingIs = $specimen->invoiceSpecimens?->firstWhere('examination_id', $exam->id);
                    $qty = $matchingIs ? (int) ($matchingIs->quantity ?: 1) : 1;

                    $items->push([
                        'name' => $exam->name,
                        'quantity' => $qty,
                    ]);
                }
            }
        }

        if ($items->isEmpty() && $specimen->examination?->name) {
            $matchingIs = $specimen->invoiceSpecimens?->first() ?? $specimen->invoiceSpecimen;
            $qty = $matchingIs ? (int) ($matchingIs->quantity ?: 1) : 1;

            $items->push([
                'name' => $specimen->examination->name,
                'quantity' => $qty,
            ]);
        }

        $grouped = [];
        foreach ($items as $item) {
            $name = $item['name'];
            $qty = (int) ($item['quantity'] ?? 1);
            if (isset($grouped[$name])) {
                $grouped[$name]['quantity'] += $qty;
            } else {
                $grouped[$name] = ['name' => $name, 'quantity' => $qty];
            }
        }

        return array_values($grouped);
    }

    /**
     * Build the SQL-level base query with all attribute filters and safe date bounds.
     *
     * @param  array<string, mixed>  $filters
     * @param  Collection<int, SpecimenCategory>  $categoriesById
     */
    protected function buildBaseQuery(array $filters, Collection $categoriesById): Builder
    {
        $query = Specimen::query()->where('specimen.status', '!=', 'cancelled');

        if (! empty($filters['search'])) {
            $search = (string) $filters['search'];
            $query->where(function (Builder $q) use ($search): void {
                $q->where('specimen.sequence_code', 'like', "%{$search}%")
                    ->orWhereHas('customerRelation', function (Builder $cq) use ($search): void {
                        $cq->where('name', 'like', "%{$search}%")
                            ->orWhere('id_number', 'like', "%{$search}%");
                    });
            });
        }

        if (! empty($filters['customer_id'])) {
            $query->where('specimen.customer', $filters['customer_id']);
        }

        if ($filters['specimen_type_ids'] !== null) {
            if (empty($filters['specimen_type_ids'])) {
                $query->whereRaw('1 = 0');
            } else {
                $query->whereIn('specimen.specimen_type', $filters['specimen_type_ids']);
            }
        }

        if ($filters['examination_ids'] !== null) {
            if (empty($filters['examination_ids'])) {
                $query->whereRaw('1 = 0');
            } else {
                $examIds = $filters['examination_ids'];
                $query->where(function (Builder $q) use ($examIds): void {
                    $q->whereHas('specimenExaminations', function (Builder $sq) use ($examIds): void {
                        $sq->whereIn('examination_id', $examIds);
                    })->orWhereIn('specimen.specimen_type_examination', $examIds);
                });
            }
        }

        if ($filters['pathologist_ids'] !== null) {
            if (empty($filters['pathologist_ids'])) {
                $query->whereRaw('1 = 0');
            } else {
                $pathologistIds = $filters['pathologist_ids'];
                $query->whereHas('users', function (Builder $uq) use ($pathologistIds): void {
                    $uq->whereIn('users.id', $pathologistIds);
                });
            }
        }

        if (! empty($filters['date_to'])) {
            $query->where('specimen.created_at', '<=', Carbon::parse((string) $filters['date_to'])->endOfDay());
        }

        // Conservative SQL lower bound: prune rows strictly older than the max possible category offset
        $candidateFromDates = array_filter([
            $filters['date_from'] ?? null,
            $filters['internal_date_from'] ?? null,
        ]);

        if (! empty($candidateFromDates)) {
            $minFromDate = min($candidateFromDates);
            $maxOffsetDays = $this->computeMaxCategoryCalendarOffsetDays($categoriesById);
            $safeCutoff = Carbon::parse((string) $minFromDate)->subDays($maxOffsetDays)->startOfDay();

            $query->where(function (Builder $q) use ($safeCutoff): void {
                $q->where('specimen.created_at', '>=', $safeCutoff)
                    ->orWhere('specimen.received_at', '>=', $safeCutoff)
                    ->orWhere('specimen.is_manual_delivery_date_enabled', true)
                    ->orWhere('specimen.is_manual_delivery_date_intern_enabled', true);
            });
        }

        return $query;
    }

    /**
     * Compute a conservative upper bound (in calendar days) for any category-based delivery offset.
     *
     * @param  Collection<int, SpecimenCategory>  $categoriesById
     */
    protected function computeMaxCategoryCalendarOffsetDays(Collection $categoriesById): int
    {
        $maxDays = 30;

        foreach ($categoriesById as $category) {
            $pairs = [
                [$category->quantity, $category->unit],
                [$category->intern_quantity, $category->intern_unit],
            ];

            foreach ($pairs as [$qty, $unit]) {
                if (! $qty || ! $unit) {
                    continue;
                }

                $q = (int) $qty;
                $calendarDays = match (strtolower((string) $unit)) {
                    'minutes' => (int) ceil($q / 1440) + 7,
                    'hours' => (int) ceil($q / 24) + 7,
                    'weeks' => ($q * 7) + 7,
                    default => (int) ceil($q * 7 / 5) + 7,
                };

                if ($calendarDays > $maxDays) {
                    $maxDays = $calendarDays;
                }
            }
        }

        return $maxDays;
    }

    /**
     * Compute expected delivery or internal finalization date matching Specimen attribute logic.
     *
     * @param  Collection<int, SpecimenCategory>  $categoriesById
     */
    protected function computeEstimatedDate(object $row, Collection $categoriesById, bool $internal): ?Carbon
    {
        $baseRaw = $row->created_at ?? $row->received_at;
        if (! $baseRaw) {
            return null;
        }

        $category = $row->specimen_category ? $categoriesById->get($row->specimen_category) : null;

        if ($internal) {
            if (! empty($row->is_manual_delivery_date_intern_enabled)) {
                $unit = $row->delivery_date_intern_unit;
                $quantity = $row->delivery_date_intern_quantity;
            } else {
                if (! $category || ! $category->intern_unit || ! $category->intern_quantity) {
                    return null;
                }
                $unit = $category->intern_unit;
                $quantity = $category->intern_quantity;
            }
        } else {
            if (! empty($row->is_manual_delivery_date_enabled)) {
                $unit = $row->delivery_date_unit;
                $quantity = $row->delivery_date_quantity;
            } else {
                if (! $category || ! $category->unit || ! $category->quantity) {
                    return null;
                }
                $unit = $category->unit;
                $quantity = $category->quantity;
            }
        }

        if (! $unit || ! $quantity) {
            return null;
        }

        return SpecimenDeliveryDateService::calculateDuration((string) $baseRaw, (int) $quantity, (string) $unit);
    }

    /**
     * Parse multi-select array/scalar ID filter matching controller conventions.
     *
     * @return array<int, string>|null
     */
    protected function parseMultiIdFilter(Request $request, string $key): ?array
    {
        if (! $request->has($key) || $request->get($key) === 'all') {
            return null;
        }

        $raw = $request->get($key);
        if (! is_array($raw)) {
            $raw = [$raw];
        }

        return array_values(array_filter(
            array_map('strval', $raw),
            fn (string $v): bool => $v !== '' && $v !== 'all'
        ));
    }
}
