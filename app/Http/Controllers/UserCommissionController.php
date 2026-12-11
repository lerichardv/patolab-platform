<?php

namespace App\Http\Controllers;

use App\Http\Requests\BulkApproveUserCommissionRequest;
use App\Models\Specimen;
use App\Models\SpecimenType;
use App\Models\User;
use App\Models\UserCommission;
use App\Services\CommissionService;
use App\Services\DateFilterService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;

class UserCommissionController extends Controller
{
    /**
     * Authorize access to granted commissions views and endpoints.
     */
    private function authorizeCommissionsAccess(): void
    {
        if (
            ! Gate::allows('user_commission_rules.view')
            && ! Gate::allows('user_commissions.view_all')
            && ! Gate::allows('user_commissions.approve')
            && ! Gate::allows('payroll.view')
        ) {
            Gate::authorize('user_commission_rules.view');
        }
    }

    /**
     * Build the base filtered query for granted user commissions.
     */
    private function buildCommissionsFilteredQuery(
        Request $request,
        bool $canViewAllCommissions,
        int $userId,
        ?string $dateFrom,
        ?string $dateTo
    ) {
        $search = trim((string) $request->get('search', ''));

        $query = UserCommission::query()
            ->leftJoin('specimen', 'user_commissions.specimen_id', '=', 'specimen.id')
            ->leftJoin('users', 'user_commissions.user_id', '=', 'users.id');

        if (! $canViewAllCommissions) {
            $query->where('user_commissions.user_id', $userId);
        }

        if ($search !== '') {
            $query->leftJoin('customers', 'specimen.customer', '=', 'customers.id');
            $term = "%{$search}%";
            $query->where(function ($q) use ($term) {
                $q->where('users.name', 'like', $term)
                    ->orWhere('users.email', 'like', $term)
                    ->orWhere('specimen.sequence_code', 'like', $term)
                    ->orWhere('customers.name', 'like', $term);
            });
        }

        if ($request->filled('status') && $request->get('status') !== 'all') {
            $query->where('user_commissions.status', $request->get('status'));
        }

        if ($canViewAllCommissions && $request->filled('user_id') && $request->get('user_id') !== 'all') {
            $query->where('user_commissions.user_id', $request->get('user_id'));
        }

        if ($request->filled('specimen_type_id') && $request->get('specimen_type_id') !== 'all') {
            $query->where('specimen.specimen_type', $request->get('specimen_type_id'));
        }

        if ($request->filled('participant_role') && $request->get('participant_role') !== 'all') {
            $query->where('user_commissions.participant_role', $request->get('participant_role'));
        }

        if ($request->filled('calculation_type') && $request->get('calculation_type') !== 'all') {
            $query->where('user_commissions.calculation_type', $request->get('calculation_type'));
        }

        if ($request->filled('is_positive_cytology') && $request->get('is_positive_cytology') !== 'all') {
            $query->where('user_commissions.is_positive_cytology', $request->get('is_positive_cytology') === '1');
        }

        if (! empty($dateFrom)) {
            $query->where('user_commissions.created_at', '>=', "{$dateFrom} 00:00:00");
        }
        if (! empty($dateTo)) {
            $query->where('user_commissions.created_at', '<=', "{$dateTo} 23:59:59");
        }

        return $query;
    }

    /**
     * Return KPI summary totals for user commissions matching the current filters.
     */
    public function summary(Request $request)
    {
        $this->authorizeCommissionsAccess();

        $canViewAllCommissions = Gate::allows('user_commissions.view_all');
        $userId = (int) auth()->id();

        $resolvedDates = DateFilterService::resolveFilter(
            $request->cookie("date_filter_user_commissions_user_{$userId}"),
            $request->get('date_from'),
            $request->get('date_to')
        );

        $commissionsBaseQuery = $this->buildCommissionsFilteredQuery(
            $request,
            $canViewAllCommissions,
            $userId,
            $resolvedDates['from'],
            $resolvedDates['to']
        );

        $aggRow = $commissionsBaseQuery
            ->selectRaw(
                'COUNT(*) as total_records,
                COALESCE(SUM(CASE WHEN user_commissions.status = ? THEN 1 ELSE 0 END), 0) as pending_approval_count,
                COALESCE(SUM(CASE WHEN user_commissions.status = ? THEN user_commissions.calculated_comission_amount ELSE 0 END), 0) as pending_approval_total,
                COALESCE(SUM(CASE WHEN user_commissions.status = ? THEN 1 ELSE 0 END), 0) as approved_count,
                COALESCE(SUM(CASE WHEN user_commissions.status = ? THEN user_commissions.calculated_comission_amount ELSE 0 END), 0) as approved_total,
                COALESCE(SUM(CASE WHEN user_commissions.status = ? THEN 1 ELSE 0 END), 0) as cancelled_count,
                COALESCE(SUM(CASE WHEN user_commissions.status != ? THEN user_commissions.calculated_comission_amount ELSE 0 END), 0) as total_valid_amount,
                COALESCE(SUM(CASE WHEN user_commissions.is_positive_cytology = 1 AND user_commissions.status != ? THEN 1 ELSE 0 END), 0) as positive_cytology_count',
                [
                    UserCommission::STATUS_PENDING_APPROVAL,
                    UserCommission::STATUS_PENDING_APPROVAL,
                    UserCommission::STATUS_APPROVED,
                    UserCommission::STATUS_APPROVED,
                    UserCommission::STATUS_CANCELLED,
                    UserCommission::STATUS_CANCELLED,
                    UserCommission::STATUS_CANCELLED,
                ]
            )
            ->first();

        return response()->json([
            'pending_approval_count' => (int) ($aggRow->pending_approval_count ?? 0),
            'pending_approval_total' => round((float) ($aggRow->pending_approval_total ?? 0), 2),
            'approved_count' => (int) ($aggRow->approved_count ?? 0),
            'approved_total' => round((float) ($aggRow->approved_total ?? 0), 2),
            'cancelled_count' => (int) ($aggRow->cancelled_count ?? 0),
            'total_valid_amount' => round((float) ($aggRow->total_valid_amount ?? 0), 2),
            'positive_cytology_count' => (int) ($aggRow->positive_cytology_count ?? 0),
            'total_records' => (int) ($aggRow->total_records ?? 0),
        ]);
    }

    /**
     * Display a listing of user commissions.
     */
    public function index(Request $request)
    {
        $this->authorizeCommissionsAccess();

        $canViewAllCommissions = Gate::allows('user_commissions.view_all');
        $canApproveCommissions = Gate::allows('user_commissions.approve');
        $canCreateCommissions = Gate::allows('user_commission_rules.create')
            || Gate::allows('user_commission_rules.edit')
            || Gate::allows('payroll.manage');
        $canEditCommissions = Gate::allows('user_commission_rules.edit') || Gate::allows('payroll.manage');
        $canDeleteCommissions = Gate::allows('user_commission_rules.delete');
        $activeTab = $request->get('tab') === 'unconfigured' ? 'unconfigured' : 'commissions';

        $perPage = (int) $request->get('per_page', 15);
        if (! in_array($perPage, [15, 25, 50, 100], true)) {
            $perPage = 15;
        }

        // Resolve date range from request, cookie, or default
        $userId = (int) auth()->id();
        $resolvedDates = DateFilterService::resolveFilter(
            $request->cookie("date_filter_user_commissions_user_{$userId}"),
            $request->get('date_from'),
            $request->get('date_to')
        );
        $dateFrom = $resolvedDates['from'];
        $dateTo = $resolvedDates['to'];

        if ($request->has('date_from') || $request->has('date_to')) {
            cookie()->queue(DateFilterService::getCookieToQueue(
                "date_filter_user_commissions_user_{$userId}",
                $dateFrom,
                $dateTo,
                $resolvedDates['range']
            ));
        }

        $search = trim((string) $request->get('search', ''));
        $sortField = $request->get('sort_field');
        $sortDirection = $request->get('sort_direction', 'desc');
        if (! in_array($sortDirection, ['asc', 'desc'], true)) {
            $sortDirection = 'desc';
        }

        // 1) Consulta base optimizada (sargable) para Comisiones Otorgadas
        $commissionsBaseQuery = $this->buildCommissionsFilteredQuery(
            $request,
            $canViewAllCommissions,
            $userId,
            $dateFrom,
            $dateTo
        );

        // 2) Consulta base optimizada para Muestras sin Comisiones
        $unconfiguredBaseQuery = Specimen::query()
            ->whereNull('specimen.commissions_configured_at')
            ->where('specimen.status', '!=', 'cancelled')
            ->where(function ($q) {
                $q->whereIn('specimen.status', ['finalized', 'delivered'])
                    ->orWhereNotNull('specimen.finalized_at');
            })
            ->whereNotExists(function ($sub) {
                $sub->select(DB::raw(1))
                    ->from('user_commissions')
                    ->whereColumn('user_commissions.specimen_id', 'specimen.id')
                    ->where('user_commissions.status', '!=', UserCommission::STATUS_CANCELLED);
            });

        if (! $canViewAllCommissions) {
            $unconfiguredBaseQuery->where(function ($q) use ($userId) {
                $q->whereHas('users', fn ($uq) => $uq->where('users.id', $userId))
                    ->orWhereHas('collaborators', fn ($cq) => $cq->where('users.id', $userId));
            });
        }

        if ($search !== '') {
            $unconfiguredBaseQuery->where(function ($q) use ($search) {
                $q->where('specimen.sequence_code', 'like', "%{$search}%")
                    ->orWhereHas('customerRelation', fn ($cq) => $cq->where('name', 'like', "%{$search}%"))
                    ->orWhereHas('users', fn ($uq) => $uq->where('name', 'like', "%{$search}%")->orWhere('email', 'like', "%{$search}%"))
                    ->orWhereHas('collaborators', fn ($uq) => $uq->where('name', 'like', "%{$search}%")->orWhere('email', 'like', "%{$search}%"));
            });
        }

        if ($canViewAllCommissions && $request->filled('user_id') && $request->get('user_id') !== 'all') {
            $filterUserId = (int) $request->get('user_id');
            $roleFilter = $request->get('participant_role');

            if ($roleFilter === 'pathologist') {
                $unconfiguredBaseQuery->whereHas('users', fn ($uq) => $uq->where('users.id', $filterUserId));
            } elseif ($roleFilter === 'collaborator') {
                $unconfiguredBaseQuery->whereHas('collaborators', fn ($cq) => $cq->where('users.id', $filterUserId));
            } else {
                $unconfiguredBaseQuery->where(function ($q) use ($filterUserId) {
                    $q->whereHas('users', fn ($uq) => $uq->where('users.id', $filterUserId))
                        ->orWhereHas('collaborators', fn ($cq) => $cq->where('users.id', $filterUserId));
                });
            }
        } elseif ($request->filled('participant_role') && $request->get('participant_role') !== 'all') {
            if ($request->get('participant_role') === 'pathologist') {
                $unconfiguredBaseQuery->whereHas('users');
            } elseif ($request->get('participant_role') === 'collaborator') {
                $unconfiguredBaseQuery->whereHas('collaborators');
            }
        }

        if ($request->filled('specimen_type_id') && $request->get('specimen_type_id') !== 'all') {
            $unconfiguredBaseQuery->where('specimen.specimen_type', $request->get('specimen_type_id'));
        }

        if ($request->filled('is_positive_cytology') && $request->get('is_positive_cytology') !== 'all') {
            $unconfiguredBaseQuery->where('specimen.is_positive_cytology', $request->get('is_positive_cytology') === '1');
        }

        if (! empty($dateFrom) || ! empty($dateTo)) {
            $dateStart = ! empty($dateFrom) ? "{$dateFrom} 00:00:00" : null;
            $dateEnd = ! empty($dateTo) ? "{$dateTo} 23:59:59" : null;

            $unconfiguredBaseQuery->where(function ($q) use ($dateStart, $dateEnd) {
                $q->where(function ($fin) use ($dateStart, $dateEnd) {
                    $fin->whereNotNull('specimen.finalized_at');
                    if ($dateStart !== null) {
                        $fin->where('specimen.finalized_at', '>=', $dateStart);
                    }
                    if ($dateEnd !== null) {
                        $fin->where('specimen.finalized_at', '<=', $dateEnd);
                    }
                })->orWhere(function ($fb) use ($dateStart, $dateEnd) {
                    $fb->whereNull('specimen.finalized_at');
                    if ($dateStart !== null) {
                        $fb->where('specimen.updated_at', '>=', $dateStart);
                    }
                    if ($dateEnd !== null) {
                        $fb->where('specimen.updated_at', '<=', $dateEnd);
                    }
                });
            });
        }

        // Paginar solo la pestaña activa y usar un COUNT(*) rápido para el badge de la otra pestaña
        $commissions = null;
        $unconfiguredSpecimens = null;

        if ($activeTab === 'commissions') {
            $commissionsQuery = (clone $commissionsBaseQuery)
                ->select('user_commissions.*')
                ->with([
                    'user:id,name,email,role_id,commission_exempt',
                    'user.role:id,name,slug',
                    'specimen:id,sequence_code,specimen_type,specimen_type_examination,is_positive_cytology,customer',
                    'specimen.type:id,name',
                    'specimen.examination:id,name',
                    'rule:id',
                    'approvedBy:id,name',
                ]);

            if ($sortField === 'name') {
                $commissionsQuery->orderBy('users.name', $sortDirection);
            } elseif ($sortField === 'specimen') {
                $commissionsQuery->orderBy('specimen.sequence_code', $sortDirection);
            } elseif ($sortField === 'base_amount') {
                $commissionsQuery->orderBy('user_commissions.specimen_base_amount', $sortDirection);
            } elseif ($sortField === 'amount') {
                $commissionsQuery->orderBy('user_commissions.calculated_comission_amount', $sortDirection);
            } elseif ($sortField === 'date') {
                $commissionsQuery->orderBy('user_commissions.created_at', $sortDirection);
            } else {
                $commissionsQuery->orderBy('user_commissions.id', 'desc');
            }

            $commissions = $commissionsQuery->paginate($perPage)->withQueryString();
            $commissionsCount = $commissions->total();
            $unconfiguredCount = (clone $unconfiguredBaseQuery)->count();
        } else {
            $unconfiguredQuery = (clone $unconfiguredBaseQuery)
                ->select([
                    'specimen.id',
                    'specimen.sequence_code',
                    'specimen.status',
                    'specimen.finalized_at',
                    'specimen.is_positive_cytology',
                    'specimen.customer',
                    'specimen.specimen_type',
                    'specimen.specimen_type_examination',
                ])
                ->with([
                    'customerRelation:id,name',
                    'type:id,name',
                    'examination:id,name',
                    'examinations:id,name',
                    'users:id,name',
                    'collaborators:id,name',
                ])
                ->orderByRaw('specimen.finalized_at IS NULL ASC')
                ->orderByDesc('specimen.finalized_at')
                ->orderByDesc('specimen.id');

            $unconfiguredSpecimens = $unconfiguredQuery
                ->paginate($perPage, ['*'], 'unconfigured_page')
                ->withQueryString();
            $commissionsCount = (clone $commissionsBaseQuery)->count();
            $unconfiguredCount = $unconfiguredSpecimens->total();
        }

        $tabCounts = [
            'commissions' => (int) $commissionsCount,
            'unconfigured' => (int) $unconfiguredCount,
        ];

        $users = fn () => $canViewAllCommissions
            ? User::where('active', true)->orderBy('name')->get(['id', 'name', 'employee_code'])
            : User::where('id', $userId)->get(['id', 'name', 'employee_code']);
        $specimenTypes = fn () => SpecimenType::where('active', true)->orderBy('name')->get(['id', 'name']);

        return Inertia::render('user-commissions/index', [
            'commissions' => $commissions,
            'unconfiguredSpecimens' => $unconfiguredSpecimens,
            'tabCounts' => $tabCounts,
            'users' => $users,
            'specimenTypes' => $specimenTypes,
            'canViewAllCommissions' => $canViewAllCommissions,
            'canCreateCommissions' => $canCreateCommissions,
            'canApproveCommissions' => $canApproveCommissions,
            'canEditCommissions' => $canEditCommissions,
            'canDeleteCommissions' => $canDeleteCommissions,
            'filters' => array_merge(
                $request->only([
                    'tab',
                    'search',
                    'status',
                    'user_id',
                    'specimen_type_id',
                    'participant_role',
                    'calculation_type',
                    'is_positive_cytology',
                    'sort_field',
                    'sort_direction',
                ]),
                [
                    'tab' => $activeTab,
                    'per_page' => $perPage,
                    'date_from' => $dateFrom,
                    'date_to' => $dateTo,
                ]
            ),
        ]);
    }

    /**
     * Update a user commission's details, calculation mode, amounts, or payment status.
     */
    public function update(Request $request, UserCommission $userCommission, CommissionService $commissionService)
    {
        if (! Gate::allows('user_commission_rules.edit') && ! Gate::allows('payroll.manage')) {
            Gate::authorize('user_commission_rules.edit');
        }

        $validated = $request->validate([
            'status' => 'required|string|in:pending_approval,approved,cancelled',
            'participant_role' => 'nullable|in:pathologist,collaborator',
            'phase' => 'nullable|string|max:32',
            'calculation_type' => 'nullable|in:none,fixed,percentage,mixed',
            'fixed_amount' => 'nullable|numeric|min:0',
            'percentage_value' => 'nullable|numeric|min:0|max:100',
            'split_divisor' => 'nullable|integer|min:1|max:50',
            'paid_base_amount' => 'nullable|numeric|min:0',
            'calculated_comission_amount' => 'nullable|numeric|min:0',
            'is_positive_cytology' => 'nullable|boolean',
            'notes' => 'nullable|string|max:1000',
        ]);

        $data = [
            'status' => $validated['status'],
            'updated_by' => auth()->id(),
        ];

        if ($request->hasAny(['calculation_type', 'fixed_amount', 'percentage_value', 'split_divisor', 'paid_base_amount', 'calculated_comission_amount', 'phase', 'participant_role', 'is_positive_cytology', 'notes'])) {
            $calcType = $validated['calculation_type'] ?? $userCommission->calculation_type ?? 'fixed';
            $fixed = round((float) ($validated['fixed_amount'] ?? $userCommission->fixed_amount ?? 0), 2);
            $pct = round((float) ($validated['percentage_value'] ?? $userCommission->percentage_value ?? 0), 2);
            $divisor = max(1, (int) ($validated['split_divisor'] ?? $userCommission->split_divisor ?? 1));
            $paidBase = round((float) ($validated['paid_base_amount'] ?? $userCommission->paid_base_amount ?? $userCommission->specimen_base_amount ?? 0), 2);

            $computed = isset($validated['calculated_comission_amount']) && $calcType === 'none'
                ? round((float) $validated['calculated_comission_amount'], 2)
                : $commissionService->calculateRowAmount($calcType, $fixed, $pct, $paidBase, $divisor);

            if ($request->filled('calculated_comission_amount') && $request->boolean('use_manual_amount', false)) {
                $computed = round((float) $validated['calculated_comission_amount'], 2);
            }

            $data['participant_role'] = $validated['participant_role'] ?? $userCommission->participant_role ?? 'pathologist';
            $data['phase'] = $validated['phase'] ?? $userCommission->phase;
            $data['calculation_type'] = $calcType;
            $data['fixed_amount'] = in_array($calcType, ['fixed', 'mixed'], true) ? $fixed : 0.00;
            $data['percentage_value'] = in_array($calcType, ['percentage', 'mixed'], true) ? $pct : 0.00;
            $data['split_divisor'] = $divisor;
            $data['paid_base_amount'] = $paidBase;
            $data['calculated_comission_amount'] = $computed;
            $data['is_positive_cytology'] = array_key_exists('is_positive_cytology', $validated)
                ? (bool) $validated['is_positive_cytology']
                : $userCommission->is_positive_cytology;
            $data['notes'] = array_key_exists('notes', $validated) ? $validated['notes'] : $userCommission->notes;
            $data['user_commission_rule_applied'] = [
                ...(is_array($userCommission->user_commission_rule_applied) ? $userCommission->user_commission_rule_applied : []),
                'calculation_type' => $calcType,
                'fixed_amount' => $data['fixed_amount'],
                'percentage_value' => $data['percentage_value'],
                'split_divisor' => $divisor,
                'paid_base_amount' => $paidBase,
                'is_positive_cytology' => $data['is_positive_cytology'],
                'edited_manually' => true,
            ];
        }

        if (
            $validated['status'] === UserCommission::STATUS_APPROVED
            && ! $userCommission->isApproved()
            && ! Gate::allows('user_commissions.approve')
        ) {
            abort(403, 'No tiene permisos para aprobar comisiones.');
        }

        if ($validated['status'] === UserCommission::STATUS_APPROVED) {
            $data['approved_at'] = $userCommission->approved_at ?? now();
            $data['approved_by'] = $userCommission->approved_by ?? auth()->id();
        } else {
            $data['approved_at'] = null;
            $data['approved_by'] = null;
        }

        $userCommission->update($data);

        if ($userCommission->specimen) {
            $commissionService->syncSpecimenApprovalState($userCommission->specimen, $request->user());
        }

        return redirect()->back();
    }

    /**
     * Approve a single user commission record.
     */
    public function approve(Request $request, UserCommission $userCommission, CommissionService $commissionService)
    {
        Gate::authorize('user_commissions.approve');

        if ($userCommission->status === UserCommission::STATUS_CANCELLED) {
            $errorMessage = 'No se puede aprobar una comisión anulada.';

            if ($request->wantsJson()) {
                return response()->json(['success' => false, 'message' => $errorMessage], 422);
            }

            return redirect()->back()->withErrors(['status' => $errorMessage]);
        }

        $approved = $commissionService->approveSingle($userCommission, $request->user());

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => 'Comisión aprobada con éxito.',
                'commission' => $approved,
            ]);
        }

        return redirect()->back()->with('success', 'Comisión aprobada con éxito.');
    }

    /**
     * Approve multiple pending user commission records in bulk.
     */
    public function bulkApprove(
        BulkApproveUserCommissionRequest $request,
        CommissionService $commissionService
    ): RedirectResponse|JsonResponse {
        $validated = $request->validated();

        $commissions = UserCommission::with('specimen')
            ->whereIn('id', $validated['ids'])
            ->get();

        if ($commissions->contains(fn (UserCommission $commission): bool => $commission->status === UserCommission::STATUS_CANCELLED)) {
            $errorMessage = 'No se pueden aprobar comisiones anuladas.';

            if ($request->wantsJson()) {
                return response()->json(['success' => false, 'message' => $errorMessage], 422);
            }

            return redirect()->back()->withErrors(['ids' => $errorMessage]);
        }

        $pendingCommissions = $commissions->filter(
            fn (UserCommission $commission): bool => $commission->status === UserCommission::STATUS_PENDING_APPROVAL
        );

        if ($pendingCommissions->isEmpty()) {
            $errorMessage = 'No hay comisiones pendientes de aprobación en la selección.';

            if ($request->wantsJson()) {
                return response()->json(['success' => false, 'message' => $errorMessage], 422);
            }

            return redirect()->back()->withErrors(['ids' => $errorMessage]);
        }

        $approvedCount = $commissionService->approveMany($pendingCommissions, $request->user());

        $message = $approvedCount === 1
            ? 'Comisión aprobada con éxito.'
            : "{$approvedCount} comisiones aprobadas con éxito.";

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => $message,
                'approved_count' => $approvedCount,
            ]);
        }

        return redirect()->back()->with('success', $message);
    }

    /**
     * Remove the user commission record.
     */
    public function destroy(UserCommission $userCommission)
    {
        Gate::authorize('user_commission_rules.delete');

        $userCommission->delete();

        return redirect()->back();
    }
}
