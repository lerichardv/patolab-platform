<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Models\Priority;
use App\Models\Referrer;
use App\Models\SpecimenCategory;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Services\SpecimenExcelImportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class SpecimenImportController extends Controller
{
    public function __construct(
        public SpecimenExcelImportService $importService,
    ) {}

    /**
     * Render the Excel specimen import settings page with connected type/examination/category defaults.
     */
    public function index(): Response
    {
        $this->authorizeImport();

        $specimenTypes = SpecimenType::query()
            ->where('active', true)
            ->orderBy('id', 'asc')
            ->get(['id', 'name', 'requires_report']);

        $examinations = SpecimenTypeExamination::query()
            ->where('active', true)
            ->orderBy('id', 'asc')
            ->get(['id', 'specimen_type', 'name']);

        $categories = SpecimenCategory::query()
            ->where('active', true)
            ->orderBy('id', 'asc')
            ->get(['id', 'name']);

        $referrers = Referrer::query()
            ->where('active', true)
            ->orderBy('id', 'asc')
            ->get(['id', 'name']);

        $priorities = Priority::query()
            ->orderBy('order', 'desc')
            ->get(['id', 'name', 'color', 'order']);

        $defaultType = $this->findByName($specimenTypes, 'legacy') ?? $specimenTypes->first();
        $defaultExamination = $defaultType
            ? ($this->findByName($examinations->where('specimen_type', $defaultType->id), 'legacy')
                ?? $examinations->firstWhere('specimen_type', $defaultType->id))
            : null;
        $defaultCategory = $this->findByName($categories, 'legacy')
            ?? $this->findByName($categories, 'otros')
            ?? $categories->first();
        $defaultReferrer = $this->findByName($referrers, 'legacy') ?? $referrers->first();

        return Inertia::render('system-settings/specimens-import', [
            'specimenTypes' => $specimenTypes,
            'examinations' => $examinations,
            'categories' => $categories,
            'referrers' => $referrers,
            'priorities' => $priorities,
            'defaults' => [
                'specimen_type_id' => $defaultType ? (string) $defaultType->id : '',
                'examination_id' => $defaultExamination ? (string) $defaultExamination->id : '',
                'specimen_category_id' => $defaultCategory ? (string) $defaultCategory->id : '',
                'referrer_id' => $defaultReferrer ? (string) $defaultReferrer->id : '',
                'priority_id' => $priorities->first() ? (string) $priorities->first()->id : '',
            ],
        ]);
    }

    /**
     * Find the first item in a collection matching the given name (case-insensitive trimmed).
     *
     * @template TItem of object
     *
     * @param  Collection<int, TItem>  $items
     * @return TItem|null
     */
    private function findByName(Collection $items, string $targetName): ?object
    {
        $normalizedTarget = mb_strtolower(trim($targetName), 'UTF-8');

        return $items->first(
            fn (object $item): bool => mb_strtolower(trim((string) ($item->name ?? '')), 'UTF-8') === $normalizedTarget
        );
    }

    /**
     * Parse and stage an uploaded Excel/CSV file for chunked import.
     */
    public function upload(Request $request): JsonResponse
    {
        $this->authorizeImport();

        $request->validate([
            'file' => 'required|file|mimes:csv,xlsx,xls,ods|max:51200',
        ]);

        try {
            $result = $this->importService->prepareUpload($request->file('file'));

            return response()->json($result);
        } catch (\InvalidArgumentException $e) {
            return response()->json([
                'error' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            return response()->json([
                'error' => 'Error al procesar el archivo: '.$e->getMessage(),
            ], 500);
        }
    }

    /**
     * Process a single chunk of rows from a staged upload.
     */
    public function processChunk(Request $request): JsonResponse
    {
        $this->authorizeImport();

        $validated = $request->validate([
            'token' => 'required|uuid',
            'offset' => 'required|integer|min:0',
            'limit' => 'required|integer|min:1|max:1000',
            'specimen_type_id' => 'required|integer|exists:specimen_type,id',
            'examination_id' => 'required|integer|exists:specimen_type_examination,id',
            'specimen_category_id' => 'required|integer|exists:specimen_category,id',
            'referrer_id' => 'required|integer|exists:referrers,id',
            'priority_id' => 'required|integer|exists:priorities,id',
            'status' => 'nullable|in:received,macroscopic_review,processing,microscopic_review,finalized,delivered',
            'duplicate_mode' => 'nullable|in:skip,update,error',
            'skip_duplicates' => 'boolean',
            'skip_inactive' => 'boolean',
            'use_excel_date_for_created_at' => 'boolean',
            'mapping' => 'required|array',
            'mapping.sequence_code' => 'required|integer|min:0',
            'mapping.customer_name' => 'required|integer|min:0',
            'mapping.customer_rtn' => 'nullable|integer|min:0',
            'mapping.customer_type' => 'nullable|integer|min:0',
            'mapping.date' => 'nullable|integer|min:0',
            'mapping.row_status' => 'nullable|integer|min:0',
        ]);

        $examBelongsToType = SpecimenTypeExamination::query()
            ->where('id', $validated['examination_id'])
            ->where('specimen_type', $validated['specimen_type_id'])
            ->exists();

        if (! $examBelongsToType) {
            throw ValidationException::withMessages([
                'examination_id' => 'El examen seleccionado no pertenece al tipo de muestra seleccionado.',
            ]);
        }

        $validated['status'] = $validated['status'] ?? 'finalized';

        try {
            $result = $this->importService->processChunk(
                $validated['token'],
                (int) $validated['offset'],
                (int) $validated['limit'],
                $validated,
            );

            return response()->json($result);
        } catch (\Throwable $e) {
            return response()->json([
                'error' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Delete temporary staged file after completion or cancellation.
     */
    public function cleanup(string $token): JsonResponse
    {
        $this->authorizeImport();

        $this->importService->cleanup($token);

        return response()->json(['success' => true]);
    }

    private function authorizeImport(): void
    {
        Gate::authorize('specimens.create');
        Gate::authorize('patients.create');
    }
}
