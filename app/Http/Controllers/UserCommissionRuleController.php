<?php

namespace App\Http\Controllers;

use App\Http\Requests\BulkDestroyUserCommissionRuleRequest;
use App\Http\Requests\BulkUpdateUserCommissionRuleRequest;
use App\Models\SpecimenType;
use App\Models\SpecimenTypeExamination;
use App\Models\User;
use App\Models\UserCommissionRule;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;

class UserCommissionRuleController extends Controller
{
    public function index(Request $request)
    {
        Gate::authorize('user_commission_rules.view');

        $query = UserCommissionRule::query()
            ->with(['user', 'specimenType', 'specimenTypeExamination']);

        if ($request->has('search')) {
            $search = $request->get('search');
            $query->where(function ($q) use ($search) {
                $q->whereHas('user', function ($uq) use ($search) {
                    $uq->where('name', 'like', "%{$search}%")
                        ->orWhere('email', 'like', "%{$search}%");
                })
                    ->orWhereHas('specimenType', function ($stq) use ($search) {
                        $stq->where('name', 'like', "%{$search}%");
                    })
                    ->orWhereHas('specimenTypeExamination', function ($steq) use ($search) {
                        $steq->where('name', 'like', "%{$search}%");
                    });
            });
        }

        // Apply filters
        if ($request->filled('user_id')) {
            $query->where('user_commission_rules.user_id', $request->get('user_id'));
        }
        if ($request->filled('specimen_type_id')) {
            $query->where('user_commission_rules.specimen_type_id', $request->get('specimen_type_id'));
        }
        if ($request->filled('specimen_type_examination_id')) {
            $query->where('user_commission_rules.specimen_type_examination_id', $request->get('specimen_type_examination_id'));
        }

        // Apply sorting
        $sortField = $request->get('sort_field');
        $sortDirection = $request->get('sort_direction', 'desc');
        if (! in_array($sortDirection, ['asc', 'desc'])) {
            $sortDirection = 'desc';
        }

        if ($sortField === 'name') {
            $query->join('users', 'user_commission_rules.user_id', '=', 'users.id')
                ->select('user_commission_rules.*')
                ->orderBy('users.name', $sortDirection);
        } elseif ($sortField === 'specimen_type') {
            $query->join('specimen_type', 'user_commission_rules.specimen_type_id', '=', 'specimen_type.id')
                ->select('user_commission_rules.*')
                ->orderBy('specimen_type.name', $sortDirection);
        } elseif ($sortField === 'examination') {
            $query->join('specimen_type_examination', 'user_commission_rules.specimen_type_examination_id', '=', 'specimen_type_examination.id')
                ->select('user_commission_rules.*')
                ->orderBy('specimen_type_examination.name', $sortDirection);
        } else {
            $query->orderBy('user_commission_rules.id', 'desc');
        }

        $rules = $query->paginate(10)->withQueryString();

        // Fetch active options for form sheets
        $users = User::with('role:id,name,slug')->where('active', true)->orderBy('name')->get();
        $specimenTypes = SpecimenType::where('active', true)->orderBy('name')->get();
        $examinations = SpecimenTypeExamination::where('active', true)->orderBy('name')->get();

        return Inertia::render('user-commission-rules/index', [
            'rules' => $rules,
            'users' => $users,
            'specimenTypes' => $specimenTypes,
            'examinations' => $examinations,
            'filters' => $request->only(['search', 'user_id', 'specimen_type_id', 'specimen_type_examination_id', 'sort_field', 'sort_direction']),
        ]);
    }

    public function store(Request $request)
    {
        Gate::authorize('user_commission_rules.create');

        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'participant_role' => 'nullable|in:pathologist,collaborator,both',
            'specimen_type_ids' => 'required|array|min:1',
            'specimen_type_ids.*' => 'exists:specimen_type,id',
            'specimen_type_examination_ids' => 'required|array|min:1',
            'specimen_type_examination_ids.*' => 'exists:specimen_type_examination,id',
            'macroscopy_commission_enabled' => 'required|boolean',
            'macroscopy_calculation_type' => 'required_if:macroscopy_commission_enabled,true|nullable|in:none,fixed,percentage,mixed',
            'macroscopy_commission_value' => 'nullable|numeric|min:0',
            'macroscopy_percentage' => 'nullable|numeric|min:0|max:100',
            'macroscopy_split_among_pathologists' => 'boolean',
            'microscopy_commission_enabled' => 'required|boolean',
            'microscopy_calculation_type' => 'required_if:microscopy_commission_enabled,true|nullable|in:none,fixed,percentage,mixed',
            'microscopy_commission_value' => 'nullable|numeric|min:0',
            'microscopy_percentage' => 'nullable|numeric|min:0|max:100',
            'microscopy_split_among_pathologists' => 'boolean',
            'collaborator_commission_enabled' => 'boolean',
            'collaborator_calculation_type' => 'nullable|in:none,fixed,percentage,mixed',
            'collaborator_fixed_amount' => 'nullable|numeric|min:0',
            'collaborator_percentage' => 'nullable|numeric|min:0|max:100',
            'applies_on_positive_cytology_only' => 'boolean',
            'positive_cytology_pathologist_pct' => 'nullable|numeric|min:0|max:100',
            'positive_cytology_collaborator_pct' => 'nullable|numeric|min:0|max:100',
            'positive_cytology_split' => 'boolean',
        ]);

        $normalized = $this->normalizeRuleValues($validated);

        // Retrieve examinations that belong to the selected specimen types
        $examinations = SpecimenTypeExamination::whereIn('id', $validated['specimen_type_examination_ids'])
            ->whereIn('specimen_type', $validated['specimen_type_ids'])
            ->get();

        if ($examinations->isEmpty()) {
            return redirect()->back()->withErrors([
                'specimen_type_examination_ids' => 'Ninguno de los exámenes seleccionados pertenece a los tipos de muestra seleccionados.',
            ]);
        }

        $createdCount = 0;

        foreach ($examinations as $exam) {
            $exists = UserCommissionRule::where('user_id', $validated['user_id'])
                ->where('specimen_type_id', $exam->specimen_type)
                ->where('specimen_type_examination_id', $exam->id)
                ->exists();

            if ($exists) {
                continue;
            }

            UserCommissionRule::create([
                ...$normalized,
                'user_id' => $validated['user_id'],
                'specimen_type_id' => $exam->specimen_type,
                'specimen_type_examination_id' => $exam->id,
            ]);

            $createdCount++;
        }

        if ($createdCount === 0) {
            return redirect()->back()->withErrors([
                'user_id' => 'Ya existen reglas de comisión para todas las combinaciones de tipo de muestra y examen seleccionadas.',
            ]);
        }

        return redirect()->back();
    }

    public function update(Request $request, UserCommissionRule $userCommissionRule)
    {
        Gate::authorize('user_commission_rules.edit');

        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'participant_role' => 'nullable|in:pathologist,collaborator,both',
            'specimen_type_id' => 'required|exists:specimen_type,id',
            'specimen_type_examination_id' => 'required|exists:specimen_type_examination,id',
            'macroscopy_commission_enabled' => 'required|boolean',
            'macroscopy_calculation_type' => 'required_if:macroscopy_commission_enabled,true|nullable|in:none,fixed,percentage,mixed',
            'macroscopy_commission_value' => 'nullable|numeric|min:0',
            'macroscopy_percentage' => 'nullable|numeric|min:0|max:100',
            'macroscopy_split_among_pathologists' => 'boolean',
            'microscopy_commission_enabled' => 'required|boolean',
            'microscopy_calculation_type' => 'required_if:microscopy_commission_enabled,true|nullable|in:none,fixed,percentage,mixed',
            'microscopy_commission_value' => 'nullable|numeric|min:0',
            'microscopy_percentage' => 'nullable|numeric|min:0|max:100',
            'microscopy_split_among_pathologists' => 'boolean',
            'collaborator_commission_enabled' => 'boolean',
            'collaborator_calculation_type' => 'nullable|in:none,fixed,percentage,mixed',
            'collaborator_fixed_amount' => 'nullable|numeric|min:0',
            'collaborator_percentage' => 'nullable|numeric|min:0|max:100',
            'applies_on_positive_cytology_only' => 'boolean',
            'positive_cytology_pathologist_pct' => 'nullable|numeric|min:0|max:100',
            'positive_cytology_collaborator_pct' => 'nullable|numeric|min:0|max:100',
            'positive_cytology_split' => 'boolean',
        ]);

        // Verify uniqueness (excluding self)
        $exists = UserCommissionRule::where('user_id', $validated['user_id'])
            ->where('specimen_type_id', $validated['specimen_type_id'])
            ->where('specimen_type_examination_id', $validated['specimen_type_examination_id'])
            ->where('id', '!=', $userCommissionRule->id)
            ->exists();

        if ($exists) {
            return redirect()->back()->withErrors([
                'user_id' => 'Ya existe otra regla de comisión para este usuario, tipo de muestra y examen.',
            ]);
        }

        $normalized = $this->normalizeRuleValues($validated);

        $userCommissionRule->update([
            ...$normalized,
            'user_id' => $validated['user_id'],
            'specimen_type_id' => $validated['specimen_type_id'],
            'specimen_type_examination_id' => $validated['specimen_type_examination_id'],
        ]);

        return redirect()->back();
    }

    /**
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     */
    protected function normalizeRuleValues(array $validated): array
    {
        return [
            'participant_role' => $validated['participant_role'] ?? 'pathologist',
            ...$this->normalizeMacroscopyValues($validated),
            ...$this->normalizeMicroscopyValues($validated),
            ...$this->normalizeCollaboratorValues($validated),
            ...$this->normalizePositiveCytologyValues($validated),
        ];
    }

    /**
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     */
    protected function normalizeMacroscopyValues(array $validated): array
    {
        $macroEnabled = (bool) ($validated['macroscopy_commission_enabled'] ?? false);
        $macroType = $macroEnabled ? ($validated['macroscopy_calculation_type'] ?? 'fixed') : null;
        if ($macroType === 'none') {
            $macroEnabled = false;
            $macroType = null;
        }

        return [
            'macroscopy_commission_enabled' => $macroEnabled,
            'macroscopy_calculation_type' => $macroType,
            'macroscopy_commission_value' => $macroEnabled && in_array($macroType, ['fixed', 'mixed'], true) ? round((float) ($validated['macroscopy_commission_value'] ?? 0), 2) : 0.00,
            'macroscopy_percentage' => $macroEnabled && in_array($macroType, ['percentage', 'mixed'], true) ? round((float) ($validated['macroscopy_percentage'] ?? 0), 2) : 0.00,
            'macroscopy_split_among_pathologists' => (bool) ($validated['macroscopy_split_among_pathologists'] ?? false),
        ];
    }

    /**
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     */
    protected function normalizeMicroscopyValues(array $validated): array
    {
        $microEnabled = (bool) ($validated['microscopy_commission_enabled'] ?? false);
        $microType = $microEnabled ? ($validated['microscopy_calculation_type'] ?? 'fixed') : null;
        if ($microType === 'none') {
            $microEnabled = false;
            $microType = null;
        }

        return [
            'microscopy_commission_enabled' => $microEnabled,
            'microscopy_calculation_type' => $microType,
            'microscopy_commission_value' => $microEnabled && in_array($microType, ['fixed', 'mixed'], true) ? round((float) ($validated['microscopy_commission_value'] ?? 0), 2) : 0.00,
            'microscopy_percentage' => $microEnabled && in_array($microType, ['percentage', 'mixed'], true) ? round((float) ($validated['microscopy_percentage'] ?? 0), 2) : 0.00,
            'microscopy_split_among_pathologists' => (bool) ($validated['microscopy_split_among_pathologists'] ?? true),
        ];
    }

    /**
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     */
    protected function normalizeCollaboratorValues(array $validated): array
    {
        $collabEnabled = (bool) ($validated['collaborator_commission_enabled'] ?? false);
        $collabType = $collabEnabled ? ($validated['collaborator_calculation_type'] ?? 'fixed') : null;
        if ($collabType === 'none') {
            $collabEnabled = false;
            $collabType = null;
        }

        return [
            'collaborator_commission_enabled' => $collabEnabled,
            'collaborator_calculation_type' => $collabType,
            'collaborator_fixed_amount' => $collabEnabled && in_array($collabType, ['fixed', 'mixed'], true) ? round((float) ($validated['collaborator_fixed_amount'] ?? 0), 2) : 0.00,
            'collaborator_percentage' => $collabEnabled && in_array($collabType, ['percentage', 'mixed'], true) ? round((float) ($validated['collaborator_percentage'] ?? 0), 2) : 0.00,
        ];
    }

    /**
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     */
    protected function normalizePositiveCytologyValues(array $validated): array
    {
        return [
            'applies_on_positive_cytology_only' => (bool) ($validated['applies_on_positive_cytology_only'] ?? false),
            'positive_cytology_pathologist_pct' => isset($validated['positive_cytology_pathologist_pct']) && $validated['positive_cytology_pathologist_pct'] !== '' ? round((float) $validated['positive_cytology_pathologist_pct'], 2) : null,
            'positive_cytology_collaborator_pct' => isset($validated['positive_cytology_collaborator_pct']) && $validated['positive_cytology_collaborator_pct'] !== '' ? round((float) $validated['positive_cytology_collaborator_pct'], 2) : null,
            'positive_cytology_split' => (bool) ($validated['positive_cytology_split'] ?? true),
        ];
    }

    public function bulkUpdate(BulkUpdateUserCommissionRuleRequest $request): RedirectResponse
    {
        $validated = $request->validated();
        $payload = [];

        if ($request->boolean('update_participant_role')) {
            $payload['participant_role'] = $validated['participant_role'];
        }

        if ($request->boolean('update_macroscopy')) {
            $payload = [...$payload, ...$this->normalizeMacroscopyValues($validated)];
        }

        if ($request->boolean('update_microscopy')) {
            $payload = [...$payload, ...$this->normalizeMicroscopyValues($validated)];
        }

        if ($request->boolean('update_collaborator')) {
            $payload = [...$payload, ...$this->normalizeCollaboratorValues($validated)];
        }

        if ($request->boolean('update_positive_cytology')) {
            $payload = [...$payload, ...$this->normalizePositiveCytologyValues($validated)];
        }

        DB::transaction(function () use ($validated, $payload): void {
            $rules = UserCommissionRule::whereIn('id', $validated['ids'])->get();

            foreach ($rules as $rule) {
                $rule->update($payload);
            }
        });

        return redirect()->back();
    }

    public function bulkDestroy(BulkDestroyUserCommissionRuleRequest $request): RedirectResponse
    {
        $validated = $request->validated();

        DB::transaction(function () use ($validated): void {
            $rules = UserCommissionRule::whereIn('id', $validated['ids'])->get();

            foreach ($rules as $rule) {
                $rule->delete();
            }
        });

        return redirect()->back();
    }

    public function destroy(UserCommissionRule $userCommissionRule)
    {
        Gate::authorize('user_commission_rules.delete');

        $userCommissionRule->delete();

        return redirect()->back();
    }
}
