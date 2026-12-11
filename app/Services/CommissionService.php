<?php

namespace App\Services;

use App\Models\Credit;
use App\Models\InvoiceSpecimen;
use App\Models\Specimen;
use App\Models\User;
use App\Models\UserCommission;
use App\Models\UserCommissionRule;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Servicio centralizado para calcular, previsualizar, aprobar y editar comisiones
 * de patólogos y colaboradores (incluyendo honorarios fijos, %, mixtos, división
 * entre patólogos asignados, citologías positivas y usuarios exentos).
 */
class CommissionService
{
    /**
     * Resuelve el monto facturado y el monto efectivamente pagado para una muestra.
     *
     * @return array{invoiced_amount: float, paid_amount: float, is_paid: bool}
     */
    public function resolveSpecimenAmounts(Specimen $specimen): array
    {
        $breakdownRows = InvoiceSpecimen::query()
            ->where('specimen_id', $specimen->id)
            ->with(['invoice.creditRelation', 'credit'])
            ->get()
            ->filter(fn (InvoiceSpecimen $row) => $row->invoice?->invoice_type !== 'cancelled');

        if ($breakdownRows->isNotEmpty()) {
            $invoiced = 0.0;
            $paid = 0.0;

            foreach ($breakdownRows as $row) {
                $rowTotal = (float) $row->total;
                $invoiced += $rowTotal;

                $invoice = $row->invoice;
                if ($row->is_paid || ($invoice && $invoice->payment_type !== 'credit')) {
                    $paid += $rowTotal;
                } elseif ($row->credit && (float) $row->credit->credit_amount > 0) {
                    $ratio = min(1.0, max(0.0, (float) $row->credit->amount_paid / (float) $row->credit->credit_amount));
                    $paid += round($rowTotal * $ratio, 2);
                } elseif ($invoice && (float) $invoice->total > 0 && (float) $invoice->total_paid > 0) {
                    $ratio = min(1.0, max(0.0, (float) $invoice->total_paid / (float) $invoice->total));
                    $paid += round($rowTotal * $ratio, 2);
                }
            }

            return [
                'invoiced_amount' => round($invoiced, 2),
                'paid_amount' => round($paid, 2),
                'is_paid' => $paid > 0,
            ];
        }

        $invoice = $specimen->invoiceRelation()->with('creditRelation')->first();
        if ($invoice && $invoice->invoice_type !== 'cancelled') {
            $invoiced = (float) $invoice->total;
            if ($invoice->payment_type === 'credit') {
                $credit = $invoice->creditRelation ?? Credit::where('specimen_id', $specimen->id)->first();
                $paid = $credit
                    ? min($invoiced, (float) $credit->amount_paid)
                    : min($invoiced, (float) ($invoice->total_paid ?? 0));
            } else {
                $paid = (float) ($invoice->total_paid > 0 ? min($invoiced, (float) $invoice->total_paid) : $invoiced);
            }

            return [
                'invoiced_amount' => round($invoiced, 2),
                'paid_amount' => round(max(0.0, $paid), 2),
                'is_paid' => $paid > 0,
            ];
        }

        $groupInvoice = $specimen->group?->invoice()->with('creditRelation')->first();
        if ($groupInvoice && $groupInvoice->invoice_type !== 'cancelled') {
            $invoiced = (float) $groupInvoice->total;
            $paid = $groupInvoice->payment_type === 'credit'
                ? (float) ($groupInvoice->creditRelation?->amount_paid ?? $groupInvoice->total_paid ?? 0)
                : (float) ($groupInvoice->total_paid > 0 ? min($invoiced, (float) $groupInvoice->total_paid) : $invoiced);

            return [
                'invoiced_amount' => round($invoiced, 2),
                'paid_amount' => round(max(0.0, $paid), 2),
                'is_paid' => $paid > 0,
            ];
        }

        return [
            'invoiced_amount' => 0.0,
            'paid_amount' => 0.0,
            'is_paid' => false,
        ];
    }

    /**
     * Calcula el monto resultante según modo (none, fixed, percentage, mixed) y divisor.
     */
    public function calculateRowAmount(
        string $calculationType,
        float $fixedAmount,
        float $percentageValue,
        float $paidBaseAmount,
        int $splitDivisor = 1
    ): float {
        $divisor = max(1, $splitDivisor);

        return match ($calculationType) {
            'fixed' => round(max(0.0, $fixedAmount), 2),
            'percentage' => round((max(0.0, $paidBaseAmount) * max(0.0, $percentageValue) / 100.0) / $divisor, 2),
            'mixed' => round(max(0.0, $fixedAmount) + ((max(0.0, $paidBaseAmount) * max(0.0, $percentageValue) / 100.0) / $divisor), 2),
            default => 0.0,
        };
    }

    /**
     * Resuelve specimen_type_id y examination_ids asociados a una muestra.
     *
     * @return array{specimen_type_id: int, exam_ids: array<int, int>}
     */
    protected function resolveSpecimenRuleContext(Specimen $specimen): array
    {
        $specimen->loadMissing('examinations');
        $examIds = $specimen->examinations->pluck('id')->all();
        if ($specimen->specimen_type_examination) {
            $examIds[] = $specimen->specimen_type_examination;
        }

        return [
            'specimen_type_id' => (int) ($specimen->specimen_type ?? 0),
            'exam_ids' => array_values(array_unique(array_filter(array_map('intval', $examIds)))),
        ];
    }

    /**
     * Obtiene los IDs de usuarios que ya tienen al menos una regla de comisión para la muestra.
     *
     * @param  array<int, int>  $examIds
     * @return array<int, int>
     */
    protected function getUserIdsWithExistingRules(int $specimenTypeId, array $examIds): array
    {
        if ($specimenTypeId <= 0 || empty($examIds)) {
            return [];
        }

        return UserCommissionRule::query()
            ->where('specimen_type_id', $specimenTypeId)
            ->whereIn('specimen_type_examination_id', $examIds)
            ->pluck('user_id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Construye la previsualización editable de comisiones para aprobar antes de finalizar.
     *
     * @return array<string, mixed>
     */
    public function buildApprovalPreview(
        Specimen $specimen,
        ?bool $isPositiveCytology = null,
        bool $forceRecalculate = false,
        ?User $viewer = null
    ): array {
        $specimen->loadMissing([
            'type',
            'examination',
            'examinations',
            'customerRelation',
            'users' => fn ($q) => $q->with('role:id,name,slug')->withPivot(['macroscopy_access', 'microscopy_access']),
            'collaborators' => fn ($q) => $q->with('role:id,name,slug')->withPivot(['macroscopy_access', 'microscopy_access']),
            'commissions.user:id,name,email,employee_code,commission_exempt',
            'commissions.user.role:id,name,slug',
            'commissions.approvedBy:id,name',
            'commissions.rule',
            'commissionsApprovedBy:id,name',
        ]);

        $amounts = $this->resolveSpecimenAmounts($specimen);
        $positiveCytology = $isPositiveCytology ?? (bool) $specimen->is_positive_cytology;

        $ruleContext = $this->resolveSpecimenRuleContext($specimen);
        $examIds = $ruleContext['exam_ids'];
        $existingRuleUserIds = $this->getUserIdsWithExistingRules(
            $ruleContext['specimen_type_id'],
            $examIds
        );

        $examNames = $specimen->examinations->pluck('name')->filter()->values()->all();
        if (empty($examNames) && $specimen->examination) {
            $examNames[] = $specimen->examination->name;
        }

        // Si ya tiene comisiones guardadas y no pidieron recalcular desde reglas, cargar las guardadas
        if (! $forceRecalculate && $isPositiveCytology === null && ($specimen->commissions_configured_at !== null || $specimen->commissions->isNotEmpty()) && $specimen->commissions->isNotEmpty()) {
            $savedPaidBase = (float) ($specimen->commissions->first()->paid_base_amount ?: $amounts['paid_amount']);
            $entries = $specimen->commissions->map(function (UserCommission $c) use ($existingRuleUserIds) {
                return [
                    'id' => $c->id,
                    'user_id' => $c->user_id,
                    'user_name' => $c->user?->name ?? 'Usuario',
                    'role_name' => $c->user?->role?->name,
                    'participant_role' => $c->participant_role ?: 'pathologist',
                    'is_exempt' => (bool) ($c->user?->commission_exempt ?? false),
                    'user_commission_rule_id' => $c->user_commission_rule_id,
                    'has_rule' => in_array((int) $c->user_id, $existingRuleUserIds, true),
                    'save_as_rule' => false,
                    'phase' => $c->phase,
                    'calculation_type' => $c->calculation_type ?: 'fixed',
                    'fixed_amount' => (float) $c->fixed_amount,
                    'percentage_value' => (float) $c->percentage_value,
                    'split_divisor' => max(1, (int) $c->split_divisor),
                    'split_applied' => ((int) $c->split_divisor) > 1,
                    'is_positive_cytology' => (bool) $c->is_positive_cytology,
                    'paid_base_amount' => (float) $c->paid_base_amount,
                    'calculated_comission_amount' => (float) $c->calculated_comission_amount,
                    'status' => $c->status ?: UserCommission::STATUS_PENDING_APPROVAL,
                    'approved_at' => $c->approved_at?->toIso8601String(),
                    'approved_by_name' => $c->approvedBy?->name,
                    'notes' => $c->notes ?? '',
                ];
            })->values()->all();

            return $this->formatPreviewResponse($specimen, $amounts, $savedPaidBase, $positiveCytology, $examNames, $entries, $existingRuleUserIds, $ruleContext, $viewer);
        }

        $paidBase = $amounts['paid_amount'];
        $entries = [];

        $pathologists = $specimen->users;
        $nonExemptMacroCount = $pathologists->filter(fn (User $u) => ! $u->commission_exempt && (bool) $u->pivot->macroscopy_access)->count();
        $nonExemptMicroCount = $pathologists->filter(fn (User $u) => ! $u->commission_exempt && (bool) $u->pivot->microscopy_access)->count();
        $nonExemptTotalPathologists = $pathologists->filter(fn (User $u) => ! $u->commission_exempt)->count();

        foreach ($pathologists as $pathologist) {
            if ($pathologist->commission_exempt) {
                $entries[] = $this->makePreviewEntry(
                    user: $pathologist,
                    participantRole: 'pathologist',
                    phase: $pathologist->pivot->microscopy_access ? 'microscopy' : 'macroscopy',
                    rule: null,
                    calcType: 'none',
                    fixed: 0.0,
                    pct: 0.0,
                    splitDivisor: 1,
                    splitApplied: false,
                    paidBase: $paidBase,
                    isPositiveCytology: $positiveCytology,
                    notes: 'Usuario exento de comisiones'
                );

                continue;
            }

            $rule = $this->findBestRule($pathologist->id, (int) $specimen->specimen_type, $examIds, 'pathologist');
            $addedForUser = false;

            if ($rule && $rule->macroscopy_commission_enabled && (bool) $pathologist->pivot->macroscopy_access && (! $rule->applies_on_positive_cytology_only || $positiveCytology)) {
                $calcType = $rule->macroscopy_calculation_type ?: 'fixed';
                $fixed = in_array($calcType, ['fixed', 'mixed'], true) ? (float) $rule->macroscopy_commission_value : 0.0;
                $pct = in_array($calcType, ['percentage', 'mixed'], true)
                    ? ((float) $rule->macroscopy_percentage > 0 ? (float) $rule->macroscopy_percentage : ($calcType === 'percentage' ? (float) $rule->macroscopy_commission_value : 0.0))
                    : 0.0;
                $usesPct = in_array($calcType, ['percentage', 'mixed'], true);
                $splitApplied = $usesPct && (bool) $rule->macroscopy_split_among_pathologists && $nonExemptMacroCount > 1;
                $splitDiv = $splitApplied ? max(1, $nonExemptMacroCount) : 1;

                $entries[] = $this->makePreviewEntry(
                    user: $pathologist,
                    participantRole: 'pathologist',
                    phase: 'macroscopy',
                    rule: $rule,
                    calcType: $calcType,
                    fixed: $fixed,
                    pct: $pct,
                    splitDivisor: $splitDiv,
                    splitApplied: $usesPct && (bool) $rule->macroscopy_split_among_pathologists,
                    paidBase: $paidBase,
                    isPositiveCytology: $positiveCytology
                );
                $addedForUser = true;
            }

            if ($rule && $rule->microscopy_commission_enabled && (bool) $pathologist->pivot->microscopy_access && (! $rule->applies_on_positive_cytology_only || $positiveCytology)) {
                $calcType = $rule->microscopy_calculation_type ?: 'fixed';
                $fixed = in_array($calcType, ['fixed', 'mixed'], true) ? (float) $rule->microscopy_commission_value : 0.0;
                $pct = in_array($calcType, ['percentage', 'mixed'], true)
                    ? ((float) $rule->microscopy_percentage > 0 ? (float) $rule->microscopy_percentage : ($calcType === 'percentage' ? (float) $rule->microscopy_commission_value : 0.0))
                    : 0.0;
                $usesPct = in_array($calcType, ['percentage', 'mixed'], true);
                $splitApplied = $usesPct && (bool) $rule->microscopy_split_among_pathologists && $nonExemptMicroCount > 1;
                $splitDiv = $splitApplied ? max(1, $nonExemptMicroCount) : 1;

                $entries[] = $this->makePreviewEntry(
                    user: $pathologist,
                    participantRole: 'pathologist',
                    phase: 'microscopy',
                    rule: $rule,
                    calcType: $calcType,
                    fixed: $fixed,
                    pct: $pct,
                    splitDivisor: $splitDiv,
                    splitApplied: $usesPct && (bool) $rule->microscopy_split_among_pathologists,
                    paidBase: $paidBase,
                    isPositiveCytology: $positiveCytology
                );
                $addedForUser = true;
            }

            if ($positiveCytology && $rule && (float) ($rule->positive_cytology_pathologist_pct ?? 0) > 0) {
                $splitDiv = $rule->positive_cytology_split ? max(1, $nonExemptTotalPathologists) : 1;
                $entries[] = $this->makePreviewEntry(
                    user: $pathologist,
                    participantRole: 'pathologist',
                    phase: 'positive_cytology',
                    rule: $rule,
                    calcType: 'percentage',
                    fixed: 0.0,
                    pct: (float) $rule->positive_cytology_pathologist_pct,
                    splitDivisor: $splitDiv,
                    splitApplied: (bool) $rule->positive_cytology_split,
                    paidBase: $paidBase,
                    isPositiveCytology: true,
                    notes: 'Comisión por citología positiva'
                );
                $addedForUser = true;
            }

            if (! $addedForUser) {
                $entries[] = $this->makePreviewEntry(
                    user: $pathologist,
                    participantRole: 'pathologist',
                    phase: $pathologist->pivot->microscopy_access ? 'microscopy' : 'macroscopy',
                    rule: $rule,
                    calcType: 'none',
                    fixed: 0.0,
                    pct: 0.0,
                    splitDivisor: 1,
                    splitApplied: false,
                    paidBase: $paidBase,
                    isPositiveCytology: $positiveCytology,
                    notes: 'Sin regla activa para este estudio'
                );
            }
        }

        foreach ($specimen->collaborators as $collaborator) {
            if ($collaborator->commission_exempt) {
                $entries[] = $this->makePreviewEntry(
                    user: $collaborator,
                    participantRole: 'collaborator',
                    phase: 'collaborator',
                    rule: null,
                    calcType: 'none',
                    fixed: 0.0,
                    pct: 0.0,
                    splitDivisor: 1,
                    splitApplied: false,
                    paidBase: $paidBase,
                    isPositiveCytology: $positiveCytology,
                    notes: 'Usuario exento de comisiones'
                );

                continue;
            }

            $rule = $this->findBestRule($collaborator->id, (int) $specimen->specimen_type, $examIds, 'collaborator');
            $addedForCollab = false;

            if ($rule && $rule->collaborator_commission_enabled && (! $rule->applies_on_positive_cytology_only || $positiveCytology)) {
                $calcType = $rule->collaborator_calculation_type ?: 'fixed';
                $fixed = in_array($calcType, ['fixed', 'mixed'], true) ? (float) $rule->collaborator_fixed_amount : 0.0;
                $pct = in_array($calcType, ['percentage', 'mixed'], true) ? (float) $rule->collaborator_percentage : 0.0;

                $entries[] = $this->makePreviewEntry(
                    user: $collaborator,
                    participantRole: 'collaborator',
                    phase: 'collaborator',
                    rule: $rule,
                    calcType: $calcType,
                    fixed: $fixed,
                    pct: $pct,
                    splitDivisor: 1,
                    splitApplied: false,
                    paidBase: $paidBase,
                    isPositiveCytology: $positiveCytology
                );
                $addedForCollab = true;
            }

            if ($positiveCytology && $rule && (float) ($rule->positive_cytology_collaborator_pct ?? 0) > 0) {
                $entries[] = $this->makePreviewEntry(
                    user: $collaborator,
                    participantRole: 'collaborator',
                    phase: 'positive_cytology',
                    rule: $rule,
                    calcType: 'percentage',
                    fixed: 0.0,
                    pct: (float) $rule->positive_cytology_collaborator_pct,
                    splitDivisor: 1,
                    splitApplied: false,
                    paidBase: $paidBase,
                    isPositiveCytology: true,
                    notes: 'Comisión por citología positiva (citotecnólogo/colaborador)'
                );
                $addedForCollab = true;
            }

            if (! $addedForCollab) {
                $entries[] = $this->makePreviewEntry(
                    user: $collaborator,
                    participantRole: 'collaborator',
                    phase: 'collaborator',
                    rule: $rule,
                    calcType: 'none',
                    fixed: 0.0,
                    pct: 0.0,
                    splitDivisor: 1,
                    splitApplied: false,
                    paidBase: $paidBase,
                    isPositiveCytology: $positiveCytology,
                    notes: 'Sin regla activa para colaborador'
                );
            }
        }

        if (! $forceRecalculate && $specimen->commissions_approved_at !== null && $specimen->commissions->isEmpty()) {
            $approvedAt = $specimen->commissions_approved_at->toIso8601String();
            $approvedByName = $specimen->commissionsApprovedBy?->name;

            $entries = array_map(function (array $entry) use ($approvedAt, $approvedByName) {
                if (($entry['calculation_type'] ?? 'none') === 'none' || (float) ($entry['calculated_comission_amount'] ?? 0) <= 0) {
                    $entry['status'] = UserCommission::STATUS_APPROVED;
                    $entry['approved_at'] = $approvedAt;
                    $entry['approved_by_name'] = $approvedByName;
                }

                return $entry;
            }, $entries);
        }

        return $this->formatPreviewResponse($specimen, $amounts, $paidBase, $positiveCytology, $examNames, $entries, $existingRuleUserIds, $ruleContext, $viewer);
    }

    /**
     * Construye los atributos de regla según la fase de comisión configurada en pantalla.
     *
     * @return array<string, mixed>
     */
    protected function buildRuleAttributesForEntry(
        string $phase,
        string $participantRole,
        string $calcType,
        float $fixed,
        float $pct,
        int $divisor
    ): array {
        $splitEnabled = $divisor > 1;
        $fixedVal = in_array($calcType, ['fixed', 'mixed'], true) ? round($fixed, 2) : 0.00;
        $pctVal = in_array($calcType, ['percentage', 'mixed'], true) ? round($pct, 2) : 0.00;

        if ($phase === 'macroscopy') {
            return [
                'macroscopy_commission_enabled' => true,
                'macroscopy_calculation_type' => $calcType,
                'macroscopy_commission_value' => $fixedVal,
                'macroscopy_percentage' => $pctVal,
                'macroscopy_split_among_pathologists' => $splitEnabled,
            ];
        }

        if ($phase === 'microscopy' || ($phase === 'manual' && $participantRole === 'pathologist')) {
            return [
                'microscopy_commission_enabled' => true,
                'microscopy_calculation_type' => $calcType,
                'microscopy_commission_value' => $fixedVal,
                'microscopy_percentage' => $pctVal,
                'microscopy_split_among_pathologists' => $splitEnabled,
            ];
        }

        if ($phase === 'collaborator' || ($phase === 'manual' && $participantRole === 'collaborator')) {
            return [
                'collaborator_commission_enabled' => true,
                'collaborator_calculation_type' => $calcType,
                'collaborator_fixed_amount' => $fixedVal,
                'collaborator_percentage' => $pctVal,
            ];
        }

        if ($phase === 'positive_cytology') {
            $column = $participantRole === 'collaborator'
                ? 'positive_cytology_collaborator_pct'
                : 'positive_cytology_pathologist_pct';

            return [
                $column => $pctVal,
                'positive_cytology_split' => $splitEnabled,
            ];
        }

        return [];
    }

    /**
     * Crea (o combina dentro de la misma transacción) una regla de comisión para un usuario
     * únicamente si no existía regla previa para ese usuario en el tipo de muestra y examen.
     *
     * @param  array<int, int>  $examIds
     * @param  array<int, int>  $preExistingRuleUserIds
     * @param  array<string, UserCommissionRule>  $createdRulesCache
     */
    protected function maybeCreateRuleFromEntry(
        int $userId,
        int $specimenTypeId,
        array $examIds,
        array $preExistingRuleUserIds,
        array &$createdRulesCache,
        string $phase,
        string $participantRole,
        string $calcType,
        float $fixed,
        float $pct,
        int $divisor
    ): ?int {
        if ($specimenTypeId <= 0 || empty($examIds)) {
            return null;
        }

        // Nunca sobrescribir si el usuario ya tenía regla previa para este estudio
        if (in_array($userId, $preExistingRuleUserIds, true)) {
            return null;
        }

        $isExempt = (bool) User::whereKey($userId)->value('commission_exempt');
        if ($isExempt) {
            return null;
        }

        $phaseAttributes = $this->buildRuleAttributesForEntry(
            $phase,
            $participantRole,
            $calcType,
            $fixed,
            $pct,
            $divisor
        );

        if (empty($phaseAttributes)) {
            return null;
        }

        $firstRuleId = null;

        foreach ($examIds as $examId) {
            $cacheKey = "{$userId}-{$examId}";

            if (isset($createdRulesCache[$cacheKey])) {
                $existingNewRule = $createdRulesCache[$cacheKey];
                $nextRole = $existingNewRule->participant_role !== $participantRole
                    ? 'both'
                    : $existingNewRule->participant_role;

                $existingNewRule->update([
                    'participant_role' => $nextRole,
                    ...$phaseAttributes,
                ]);
                $firstRuleId ??= $existingNewRule->id;

                continue;
            }

            $alreadyExists = UserCommissionRule::query()
                ->where('user_id', $userId)
                ->where('specimen_type_id', $specimenTypeId)
                ->where('specimen_type_examination_id', $examId)
                ->exists();

            if ($alreadyExists) {
                continue;
            }

            $newRule = UserCommissionRule::create([
                'user_id' => $userId,
                'participant_role' => $participantRole,
                'specimen_type_id' => $specimenTypeId,
                'specimen_type_examination_id' => $examId,
                'macroscopy_commission_enabled' => false,
                'macroscopy_calculation_type' => null,
                'macroscopy_commission_value' => 0.00,
                'macroscopy_percentage' => 0.00,
                'macroscopy_split_among_pathologists' => false,
                'microscopy_commission_enabled' => false,
                'microscopy_calculation_type' => null,
                'microscopy_commission_value' => 0.00,
                'microscopy_percentage' => 0.00,
                'microscopy_split_among_pathologists' => true,
                'collaborator_commission_enabled' => false,
                'collaborator_calculation_type' => null,
                'collaborator_fixed_amount' => 0.00,
                'collaborator_percentage' => 0.00,
                'applies_on_positive_cytology_only' => false,
                'positive_cytology_pathologist_pct' => null,
                'positive_cytology_collaborator_pct' => null,
                'positive_cytology_split' => true,
                ...$phaseAttributes,
            ]);

            $createdRulesCache[$cacheKey] = $newRule;
            $firstRuleId ??= $newRule->id;
        }

        return $firstRuleId;
    }

    /**
     * Aprueba, guarda o actualiza las comisiones de una muestra y marca la muestra como aprobada.
     *
     * @param  array<int, array<string, mixed>>  $entries
     * @param  array<string, mixed>  $options
     * @return Collection<int, UserCommission>
     */
    public function approveForSpecimen(Specimen $specimen, array $entries, array $options, User $approver): Collection
    {
        return $this->saveForSpecimen($specimen, $entries, $options, $approver, approveAll: true);
    }

    /**
     * Guarda o actualiza las comisiones de una muestra. Si $approveAll es false, mantiene las filas nuevas
     * en estado `pending_approval` sin aprobarlas automáticamente.
     *
     * @param  array<int, array<string, mixed>>  $entries
     * @param  array<string, mixed>  $options
     * @return Collection<int, UserCommission>
     */
    public function saveForSpecimen(
        Specimen $specimen,
        array $entries,
        array $options,
        User $actor,
        bool $approveAll = false,
        bool $restrictToActor = false
    ): Collection {
        $amounts = $this->resolveSpecimenAmounts($specimen);
        $paidBase = round((float) ($options['paid_base_amount'] ?? $amounts['paid_amount']), 2);
        $invoicedBase = round((float) ($options['invoiced_base_amount'] ?? $amounts['invoiced_amount']), 2);
        $isPositiveCytology = (bool) ($options['is_positive_cytology'] ?? false);
        $ruleContext = $this->resolveSpecimenRuleContext($specimen);
        $specimenTypeId = $ruleContext['specimen_type_id'];
        $examIds = $ruleContext['exam_ids'];

        return DB::transaction(function () use (
            $specimen,
            $entries,
            $paidBase,
            $invoicedBase,
            $isPositiveCytology,
            $actor,
            $approveAll,
            $restrictToActor,
            $specimenTypeId,
            $examIds
        ) {
            $keptIds = [];
            $saved = collect();
            $preExistingRuleUserIds = $this->getUserIdsWithExistingRules($specimenTypeId, $examIds);
            $createdRulesCache = [];

            foreach ($entries as $entry) {
                $userId = (int) $entry['user_id'];
                if ($restrictToActor && $userId !== (int) $actor->id) {
                    continue;
                }

                $phase = (string) ($entry['phase'] ?? 'microscopy');
                $participantRole = (string) ($entry['participant_role'] ?? 'pathologist');
                $calcType = (string) ($entry['calculation_type'] ?? 'none');
                $fixed = round((float) ($entry['fixed_amount'] ?? 0), 2);
                $pct = round((float) ($entry['percentage_value'] ?? 0), 2);
                $divisor = max(1, (int) ($entry['split_divisor'] ?? 1));
                $rowPaidBase = round((float) ($entry['paid_base_amount'] ?? $paidBase), 2);
                $rowPositiveCyt = (bool) ($entry['is_positive_cytology'] ?? $isPositiveCytology);
                $notes = isset($entry['notes']) ? trim((string) $entry['notes']) : null;
                $saveAsRule = (bool) ($entry['save_as_rule'] ?? false);

                $computedAmount = $this->calculateRowAmount($calcType, $fixed, $pct, $rowPaidBase, $divisor);

                $existing = ! empty($entry['id'])
                    ? UserCommission::where('id', (int) $entry['id'])->where('specimen_id', $specimen->id)->first()
                    : UserCommission::where('user_id', $userId)->where('specimen_id', $specimen->id)->where('phase', $phase)->first();

                if ($calcType === 'none' || $computedAmount <= 0) {
                    if ($existing && $existing->status !== UserCommission::STATUS_CANCELLED) {
                        $existing->delete();
                    }

                    continue;
                }

                $ruleId = ! empty($entry['user_commission_rule_id']) ? (int) $entry['user_commission_rule_id'] : null;

                if ($saveAsRule) {
                    $createdRuleId = $this->maybeCreateRuleFromEntry(
                        $userId,
                        $specimenTypeId,
                        $examIds,
                        $preExistingRuleUserIds,
                        $createdRulesCache,
                        $phase,
                        $participantRole,
                        $calcType,
                        $fixed,
                        $pct,
                        $divisor
                    );

                    if ($createdRuleId !== null) {
                        $ruleId = $createdRuleId;
                    }
                }

                $ruleSnapshot = [
                    'calculation_type' => $calcType,
                    'fixed_amount' => $fixed,
                    'percentage_value' => $pct,
                    'split_divisor' => $divisor,
                    'participant_role' => $participantRole,
                    'is_positive_cytology' => $rowPositiveCyt,
                    'paid_base_amount' => $rowPaidBase,
                    'invoiced_base_amount' => $invoicedBase,
                ];

                $payload = [
                    'user_id' => $userId,
                    'specimen_id' => $specimen->id,
                    'user_commission_rule_id' => $ruleId,
                    'phase' => $phase,
                    'participant_role' => $participantRole,
                    'calculation_type' => $calcType,
                    'fixed_amount' => in_array($calcType, ['fixed', 'mixed'], true) ? $fixed : 0.00,
                    'percentage_value' => in_array($calcType, ['percentage', 'mixed'], true) ? $pct : 0.00,
                    'split_divisor' => $divisor,
                    'is_positive_cytology' => $rowPositiveCyt,
                    'specimen_base_amount' => $invoicedBase > 0 ? $invoicedBase : $rowPaidBase,
                    'paid_base_amount' => $rowPaidBase,
                    'calculated_comission_amount' => $computedAmount,
                    'user_commission_rule_applied' => $ruleSnapshot,
                    'notes' => $notes,
                    'updated_by' => $actor->id,
                ];

                if ($approveAll) {
                    $payload['status'] = UserCommission::STATUS_APPROVED;
                    $payload['approved_by'] = $existing?->approved_by ?? $actor->id;
                    $payload['approved_at'] = $existing?->approved_at ?? now();
                }

                if ($existing) {
                    $existing->update($payload);
                    $record = $existing->fresh();
                } else {
                    $record = UserCommission::create([
                        ...$payload,
                        'status' => $approveAll
                            ? UserCommission::STATUS_APPROVED
                            : UserCommission::STATUS_PENDING_APPROVAL,
                        'approved_by' => $approveAll ? $actor->id : null,
                        'approved_at' => $approveAll ? now() : null,
                        'created_by' => $actor->id,
                    ]);
                }

                $keptIds[] = $record->id;
                $saved->push($record);
            }

            // Eliminar únicamente comisiones activas que hayan sido removidas del listado
            UserCommission::where('specimen_id', $specimen->id)
                ->where('status', '!=', UserCommission::STATUS_CANCELLED)
                ->when($restrictToActor, fn ($q) => $q->where('user_id', $actor->id))
                ->when(count($keptIds) > 0, fn ($q) => $q->whereNotIn('id', $keptIds))
                ->delete();

            $this->syncSpecimenApprovalState($specimen, $actor, $approveAll, $isPositiveCytology);

            return $saved;
        });
    }

    /**
     * Aprueba una comisión individual y sincroniza el estado de aprobación de su muestra.
     */
    public function approveSingle(UserCommission $commission, User $approver): UserCommission
    {
        return DB::transaction(function () use ($commission, $approver) {
            $commission->update([
                'status' => UserCommission::STATUS_APPROVED,
                'approved_by' => $approver->id,
                'approved_at' => now(),
                'updated_by' => $approver->id,
            ]);

            $specimen = $commission->specimen;
            if ($specimen) {
                $this->syncSpecimenApprovalState($specimen, $approver);
            }

            return $commission->fresh(['user', 'approvedBy', 'specimen']);
        });
    }

    /**
     * Aprueba múltiples comisiones pendientes y sincroniza el estado de cada muestra afectada.
     *
     * @param  Collection<int, UserCommission>  $commissions
     */
    public function approveMany(Collection $commissions, User $approver): int
    {
        return DB::transaction(function () use ($commissions, $approver): int {
            $now = now();
            $approvedCount = 0;
            $specimensById = [];

            foreach ($commissions as $commission) {
                if ($commission->status !== UserCommission::STATUS_PENDING_APPROVAL) {
                    continue;
                }

                $commission->update([
                    'status' => UserCommission::STATUS_APPROVED,
                    'approved_by' => $approver->id,
                    'approved_at' => $now,
                    'updated_by' => $approver->id,
                ]);

                $approvedCount++;

                if ($commission->specimen && ! isset($specimensById[$commission->specimen->id])) {
                    $specimensById[$commission->specimen->id] = $commission->specimen;
                }
            }

            foreach ($specimensById as $specimen) {
                $this->syncSpecimenApprovalState($specimen, $approver);
            }

            return $approvedCount;
        });
    }

    /**
     * Aprueba todas las comisiones activas de una muestra (generándolas desde reglas si aún no existían).
     *
     * @return Collection<int, UserCommission>
     */
    public function approveAllForSpecimen(Specimen $specimen, User $approver): Collection
    {
        return DB::transaction(function () use ($specimen, $approver) {
            $hasExisting = $specimen->commissions()->where('status', '!=', 'cancelled')->exists();

            if (! $hasExisting && $specimen->commissions_configured_at === null) {
                $preview = $this->buildApprovalPreview($specimen);

                return $this->saveForSpecimen(
                    $specimen,
                    $preview['entries'],
                    [
                        'paid_base_amount' => $preview['paid_amount'] ?? 0,
                        'invoiced_base_amount' => $preview['invoiced_amount'] ?? 0,
                        'is_positive_cytology' => (bool) ($preview['is_positive_cytology'] ?? false),
                    ],
                    $approver,
                    approveAll: true
                );
            }

            UserCommission::where('specimen_id', $specimen->id)
                ->where('status', UserCommission::STATUS_PENDING_APPROVAL)
                ->update([
                    'status' => UserCommission::STATUS_APPROVED,
                    'approved_by' => $approver->id,
                    'approved_at' => now(),
                    'updated_by' => $approver->id,
                ]);

            $this->syncSpecimenApprovalState($specimen, $approver, forceApproved: true);

            return $specimen->commissions()->with(['user', 'approvedBy'])->get();
        });
    }

    /**
     * Genera borradores de comisiones en estado `pending_approval` al finalizar una muestra sin configuración previa.
     *
     * @return Collection<int, UserCommission>
     */
    public function generatePendingForSpecimenIfNeeded(Specimen $specimen, User $actor): Collection
    {
        if ($specimen->commissions_configured_at !== null || $specimen->commissions()->exists()) {
            return $specimen->commissions()->get();
        }

        $preview = $this->buildApprovalPreview($specimen);
        $billableEntries = array_values(array_filter(
            $preview['entries'] ?? [],
            fn (array $entry) => (float) ($entry['calculated_comission_amount'] ?? 0) > 0
        ));

        if (empty($billableEntries)) {
            return collect();
        }

        return $this->saveForSpecimen(
            $specimen,
            $billableEntries,
            [
                'paid_base_amount' => $preview['paid_amount'] ?? 0,
                'invoiced_base_amount' => $preview['invoiced_amount'] ?? 0,
                'is_positive_cytology' => (bool) ($preview['is_positive_cytology'] ?? false),
            ],
            $actor,
            approveAll: false
        );
    }

    /**
     * Sincroniza los timestamps de configuración y aprobación en la muestra según sus comisiones activas.
     */
    public function syncSpecimenApprovalState(
        Specimen $specimen,
        User $actor,
        bool $forceApproved = false,
        ?bool $isPositiveCytology = null
    ): void {
        $activeCommissions = UserCommission::where('specimen_id', $specimen->id)
            ->where('status', '!=', UserCommission::STATUS_CANCELLED)
            ->get(['id', 'status']);

        $totalActive = $activeCommissions->count();
        $approvedCount = $activeCommissions->where('status', UserCommission::STATUS_APPROVED)->count();

        $allApproved = $forceApproved || ($totalActive > 0 && $approvedCount === $totalActive);

        $update = [
            'commissions_configured_at' => $specimen->commissions_configured_at ?? now(),
            'commissions_configured_by' => $specimen->commissions_configured_by ?? $actor->id,
            'commissions_approved_at' => $allApproved ? ($specimen->commissions_approved_at ?? now()) : null,
            'commissions_approved_by' => $allApproved ? ($specimen->commissions_approved_by ?? $actor->id) : null,
        ];

        if ($isPositiveCytology !== null) {
            $update['is_positive_cytology'] = $isPositiveCytology;
        }

        $specimen->update($update);
    }

    /**
     * @param  array<int, int>  $examIds
     */
    protected function findBestRule(int $userId, int $specimenTypeId, array $examIds, string $preferredRole): ?UserCommissionRule
    {
        $candidates = UserCommissionRule::query()
            ->where('user_id', $userId)
            ->where('specimen_type_id', $specimenTypeId)
            ->when(count($examIds) > 0, fn ($q) => $q->whereIn('specimen_type_examination_id', $examIds))
            ->get();

        if ($candidates->isEmpty()) {
            return null;
        }

        return $candidates->first(fn (UserCommissionRule $r) => in_array($r->participant_role, [$preferredRole, 'both'], true))
            ?? $candidates->first();
    }

    /**
     * @return array<string, mixed>
     */
    protected function makePreviewEntry(
        User $user,
        string $participantRole,
        string $phase,
        ?UserCommissionRule $rule,
        string $calcType,
        float $fixed,
        float $pct,
        int $splitDivisor,
        bool $splitApplied,
        float $paidBase,
        bool $isPositiveCytology,
        string $notes = ''
    ): array {
        return [
            'id' => null,
            'user_id' => $user->id,
            'user_name' => $user->name,
            'role_name' => $user->role?->name,
            'participant_role' => $participantRole,
            'is_exempt' => (bool) $user->commission_exempt,
            'user_commission_rule_id' => $rule?->id,
            'has_rule' => $rule !== null,
            'save_as_rule' => false,
            'phase' => $phase,
            'calculation_type' => $calcType,
            'fixed_amount' => round($fixed, 2),
            'percentage_value' => round($pct, 2),
            'split_divisor' => max(1, $splitDivisor),
            'split_applied' => $splitApplied,
            'is_positive_cytology' => $isPositiveCytology,
            'paid_base_amount' => round($paidBase, 2),
            'calculated_comission_amount' => $this->calculateRowAmount($calcType, $fixed, $pct, $paidBase, $splitDivisor),
            'status' => UserCommission::STATUS_PENDING_APPROVAL,
            'approved_at' => null,
            'approved_by_name' => null,
            'notes' => $notes,
        ];
    }

    /**
     * @param  array{invoiced_amount: float, paid_amount: float, is_paid: bool}  $amounts
     * @param  array<int, string>  $examNames
     * @param  array<int, array<string, mixed>>  $entries
     * @param  array<int, int>  $existingRuleUserIds
     * @param  array{specimen_type_id: int, exam_ids: array<int, int>}  $ruleContext
     * @return array<string, mixed>
     */
    protected function formatPreviewResponse(
        Specimen $specimen,
        array $amounts,
        float $paidBase,
        bool $positiveCytology,
        array $examNames,
        array $entries,
        array $existingRuleUserIds = [],
        array $ruleContext = ['specimen_type_id' => 0, 'exam_ids' => []],
        ?User $viewer = null
    ): array {
        $canViewAll = $viewer ? $viewer->can('user_commissions.view_all') : true;
        $canCreate = $viewer
            ? ($viewer->can('user_commission_rules.create') || $viewer->can('user_commission_rules.edit') || $viewer->can('payroll.manage'))
            : true;
        $canEdit = $viewer
            ? ($viewer->can('user_commission_rules.edit') || $viewer->can('payroll.manage'))
            : true;
        $canApprove = $viewer ? $viewer->can('user_commissions.approve') : true;

        $activeCommissions = $specimen->commissions->where('status', '!=', UserCommission::STATUS_CANCELLED);
        $totalSavedCount = $activeCommissions->count();
        $approvedSavedCount = $activeCommissions->where('status', UserCommission::STATUS_APPROVED)->count();

        if ($totalSavedCount > 0) {
            if ($approvedSavedCount === $totalSavedCount) {
                $commissionsApprovalStatus = 'approved';
            } elseif ($approvedSavedCount > 0) {
                $commissionsApprovalStatus = 'partially_approved';
            } else {
                $commissionsApprovalStatus = 'pending_approval';
            }
        } elseif ($specimen->commissions_approved_at !== null) {
            $commissionsApprovalStatus = 'approved';
        } else {
            $commissionsApprovalStatus = 'pending_approval';
        }

        $visibleEntries = $entries;
        if (! $canViewAll && $viewer !== null) {
            $visibleEntries = array_values(array_filter(
                $entries,
                fn (array $entry) => (int) ($entry['user_id'] ?? 0) === (int) $viewer->id
            ));
        }

        $availableUsers = collect();
        if ($canViewAll) {
            $availableUsers = User::query()
                ->with('role:id,name,slug')
                ->where('active', true)
                ->orderBy('name')
                ->get(['id', 'name', 'email', 'employee_code', 'role_id', 'commission_exempt'])
                ->map(fn (User $u) => [
                    'id' => $u->id,
                    'name' => $u->name,
                    'role_name' => $u->role?->name,
                    'commission_exempt' => (bool) $u->commission_exempt,
                    'has_rule' => in_array((int) $u->id, $existingRuleUserIds, true),
                ]);
        } elseif ($canCreate && $viewer !== null) {
            $viewer->loadMissing('role:id,name,slug');
            $availableUsers = collect([[
                'id' => $viewer->id,
                'name' => $viewer->name,
                'role_name' => $viewer->role?->name,
                'commission_exempt' => (bool) $viewer->commission_exempt,
                'has_rule' => in_array((int) $viewer->id, $existingRuleUserIds, true),
            ]]);
        }

        $hasConfiguredCommissions = $specimen->commissions_configured_at !== null || $specimen->commissions->isNotEmpty();

        return [
            'specimen' => [
                'id' => $specimen->id,
                'sequence_code' => $specimen->sequence_code,
                'status' => $specimen->status,
                'customer_name' => $specimen->customerRelation?->name ?? 'Sin cliente',
                'specimen_type_name' => $specimen->type?->name ?? 'Sin tipo',
                'examinations_label' => ! empty($examNames) ? implode(', ', $examNames) : 'Sin examen',
                'commissions_configured_at' => $specimen->commissions_configured_at?->toIso8601String(),
                'commissions_approved_at' => $specimen->commissions_approved_at?->toIso8601String(),
                'commissions_approved_by_name' => $specimen->commissionsApprovedBy?->name,
                'commissions_approval_status' => $commissionsApprovalStatus,
                'approved_entries_count' => $approvedSavedCount,
                'total_entries_count' => $totalSavedCount,
                'non_exempt_pathologists_count' => $specimen->users->where('commission_exempt', false)->count(),
            ],
            'has_configured_commissions' => $hasConfiguredCommissions,
            'permissions' => [
                'can_view_all' => $canViewAll,
                'can_create' => $canCreate,
                'can_edit' => $canEdit,
                'can_approve' => $canApprove,
            ],
            'invoiced_amount' => $canViewAll ? $amounts['invoiced_amount'] : null,
            'paid_amount' => $canViewAll ? $paidBase : null,
            'is_paid' => $amounts['is_paid'],
            'is_positive_cytology' => $positiveCytology,
            'can_save_rules' => $ruleContext['specimen_type_id'] > 0 && count($ruleContext['exam_ids']) > 0,
            'entries' => $visibleEntries,
            'available_users' => $availableUsers,
        ];
    }
}
