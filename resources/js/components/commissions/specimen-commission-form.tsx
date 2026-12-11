import {
    AlertCircle,
    CheckCircle2,
    Clock,
    Plus,
    RefreshCw,
    Save,
    ShieldCheck,
    Trash2,
    XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
    approveAllCommissions,
    approveCommissionsAndFinalize,
    commissionsPreview,
} from '@/actions/App/Http/Controllers/SpecimenController';
import { approve as approveSingleCommission } from '@/actions/App/Http/Controllers/UserCommissionController';
import { FormCombobox } from '@/components/form-combobox';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { postJson } from '@/pages/specimens/report-editor/actions/client';

export type CommissionCalcType = 'none' | 'fixed' | 'percentage' | 'mixed';
export type CommissionParticipantRole = 'pathologist' | 'collaborator';
export type CommissionApprovalStatus = 'pending_approval' | 'approved';

export interface PreviewCommissionEntry {
    id?: number | null;
    user_id: number;
    user_name: string;
    role_name?: string | null;
    participant_role: CommissionParticipantRole;
    is_exempt: boolean;
    user_commission_rule_id?: number | null;
    has_rule?: boolean;
    save_as_rule?: boolean;
    phase: string;
    calculation_type: CommissionCalcType;
    fixed_amount: number;
    percentage_value: number;
    split_divisor: number;
    split_applied?: boolean;
    is_positive_cytology: boolean;
    paid_base_amount: number;
    calculated_comission_amount: number;
    status?: 'pending_approval' | 'approved' | 'cancelled';
    approved_at?: string | null;
    approved_by_name?: string | null;
    notes?: string;
}

export interface PreviewPayload {
    specimen: {
        id: number;
        sequence_code: string;
        status: string;
        customer_name: string;
        specimen_type_name: string;
        examinations_label: string;
        commissions_configured_at?: string | null;
        commissions_approved_at?: string | null;
        commissions_approved_by_name?: string | null;
        commissions_approval_status?:
            | 'approved'
            | 'partially_approved'
            | 'pending_approval';
        approved_entries_count?: number;
        total_entries_count?: number;
        non_exempt_pathologists_count: number;
    };
    has_configured_commissions?: boolean;
    permissions?: {
        can_view_all: boolean;
        can_create: boolean;
        can_edit: boolean;
        can_approve: boolean;
    };
    invoiced_amount: number | null;
    paid_amount: number | null;
    is_paid: boolean;
    is_positive_cytology: boolean;
    can_save_rules?: boolean;
    entries: PreviewCommissionEntry[];
    available_users: Array<{
        id: number;
        name: string;
        role_name?: string | null;
        commission_exempt: boolean;
        has_rule?: boolean;
    }>;
}

export interface SpecimenCommissionFormProps {
    active: boolean;
    specimenIdOrCode: number | string | null;
    finalize?: boolean;
    showFinalizationNotice?: boolean;
    cancelLabel?: string;
    submitLabel?: string;
    onCancel?: () => void;
    onSaved?: (specimen?: any) => void;
    onApproved?: (specimen?: any) => void;
    onLoadedPreview?: (payload: PreviewPayload) => void;
    className?: string;
    bodyClassName?: string;
    footerClassName?: string;
}

function computeRowTotal(
    calcType: CommissionCalcType,
    fixed: number,
    pct: number,
    paidBase: number,
    divisor: number,
): number {
    const safeDiv = Math.max(1, divisor || 1);

    if (calcType === 'fixed') {
        return Math.max(0, fixed);
    }

    if (calcType === 'percentage') {
        return (Math.max(0, paidBase) * Math.max(0, pct)) / 100 / safeDiv;
    }

    if (calcType === 'mixed') {
        return (
            Math.max(0, fixed) +
            (Math.max(0, paidBase) * Math.max(0, pct)) / 100 / safeDiv
        );
    }

    return 0;
}

function formatMoney(val: number): string {
    return `L. ${val.toLocaleString('es-HN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
}

const PHASE_LABELS: Record<string, string> = {
    macroscopy: 'Macroscopía',
    microscopy: 'Microscopía',
    collaborator: 'Colaborador / Citotecnólogo',
    positive_cytology: 'Citología Positiva',
    manual: 'Honorario Manual',
};

export function CommissionApprovalSkeleton() {
    return (
        <div className="space-y-4">
            {/* Summary / Context Card Skeleton */}
            <div className="grid grid-cols-1 items-center gap-4 rounded-lg border border-border bg-muted/20 p-4 md:grid-cols-12">
                <div className="space-y-2 md:col-span-7">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3.5 w-64" />
                </div>
                <div className="flex items-center justify-end gap-2 md:col-span-5">
                    <Skeleton className="h-9 w-36 rounded-md" />
                    <Skeleton className="h-9 w-24 rounded-md" />
                </div>
            </div>

            {/* Table Rows Skeleton */}
            <div className="space-y-2">
                <div className="hidden grid-cols-12 gap-2 px-3 md:grid">
                    <Skeleton className="col-span-3 h-3 w-20" />
                    <Skeleton className="col-span-2 h-3 w-12" />
                    <Skeleton className="col-span-2 h-3 w-16" />
                    <Skeleton className="col-span-1 h-3 w-10" />
                    <Skeleton className="col-span-1 h-3 w-6" />
                    <Skeleton className="col-span-1 h-3 w-14" />
                    <Skeleton className="col-span-2 ml-auto h-3 w-16" />
                </div>
                {[1, 2, 3, 4].map((rowIdx) => (
                    <div
                        key={rowIdx}
                        className="grid grid-cols-1 items-center gap-2 rounded-lg border border-border bg-card p-3 md:grid-cols-12"
                    >
                        <div className="space-y-1.5 md:col-span-3">
                            <Skeleton className="h-4 w-40" />
                            <Skeleton className="h-4 w-20 rounded-full" />
                        </div>
                        <div className="md:col-span-2">
                            <Skeleton className="h-8 w-full rounded-md" />
                        </div>
                        <div className="md:col-span-2">
                            <Skeleton className="h-8 w-full rounded-md" />
                        </div>
                        <div className="md:col-span-1">
                            <Skeleton className="h-8 w-full rounded-md" />
                        </div>
                        <div className="md:col-span-1">
                            <Skeleton className="h-8 w-full rounded-md" />
                        </div>
                        <div className="flex items-center gap-1.5 md:col-span-1">
                            <Skeleton className="h-5 w-9 rounded-full" />
                            <Skeleton className="h-8 w-10 rounded-md" />
                        </div>
                        <div className="flex items-center justify-end gap-2 md:col-span-2">
                            <Skeleton className="h-5 w-16" />
                            <Skeleton className="h-7 w-7 rounded-md" />
                        </div>
                    </div>
                ))}
            </div>

            {/* Add Participant Bar Skeleton */}
            <div className="grid grid-cols-1 items-end gap-3 rounded-lg border border-dashed border-border bg-muted/10 p-3 md:grid-cols-12">
                <div className="space-y-1.5 md:col-span-6">
                    <Skeleton className="h-3.5 w-44" />
                    <Skeleton className="h-10 w-full rounded-md" />
                </div>
                <div className="space-y-1.5 md:col-span-3">
                    <Skeleton className="h-3.5 w-12" />
                    <Skeleton className="h-9 w-full rounded-md" />
                </div>
                <div className="md:col-span-3">
                    <Skeleton className="h-9 w-full rounded-md" />
                </div>
            </div>
        </div>
    );
}

export function SpecimenCommissionForm({
    active,
    specimenIdOrCode,
    finalize = false,
    showFinalizationNotice,
    cancelLabel = 'Cancelar',
    submitLabel,
    onCancel,
    onSaved,
    onApproved,
    onLoadedPreview,
    className,
    bodyClassName,
    footerClassName,
}: SpecimenCommissionFormProps) {
    const [loading, setLoading] = useState(false);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [approvingAll, setApprovingAll] = useState(false);
    const [approvingRowId, setApprovingRowId] = useState<number | null>(null);
    const [rowToApprove, setRowToApprove] =
        useState<PreviewCommissionEntry | null>(null);
    const [showApproveAllConfirm, setShowApproveAllConfirm] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [preview, setPreview] = useState<PreviewPayload | null>(null);
    const [isPositiveCytology, setIsPositiveCytology] = useState(false);
    const [entries, setEntries] = useState<PreviewCommissionEntry[]>([]);

    // Manual add participant bar
    const [addUserId, setAddUserId] = useState('');
    const [addRole, setAddRole] =
        useState<CommissionParticipantRole>('collaborator');

    const targetKey =
        active && specimenIdOrCode ? String(specimenIdOrCode) : null;
    const isInitialLoading =
        targetKey !== null &&
        (loadedKey !== targetKey || (loading && !preview));

    const loadPreview = async (opts?: {
        isPositive?: boolean;
        recalculate?: boolean;
        isCancelled?: () => boolean;
    }) => {
        if (!specimenIdOrCode) {
            return;
        }

        const requestKey = String(specimenIdOrCode);
        setLoading(true);
        setLoadError(null);

        try {
            const query: Record<string, string> = {};

            if (opts?.isPositive !== undefined) {
                query.is_positive_cytology = opts.isPositive ? '1' : '0';
            }

            if (opts?.recalculate) {
                query.recalculate = '1';
            }

            const res = await fetch(
                commissionsPreview.url(specimenIdOrCode as number, { query }),
                {
                    headers: { Accept: 'application/json' },
                },
            );
            const json = await res.json();

            if (opts?.isCancelled?.()) {
                return;
            }

            if (!res.ok) {
                throw new Error(
                    json?.message ||
                        'No se pudo cargar la configuración de comisiones.',
                );
            }

            const payload = json as PreviewPayload;
            setPreview(payload);
            setIsPositiveCytology(Boolean(payload.is_positive_cytology));
            setEntries(payload.entries || []);
            setHasUnsavedChanges(Boolean(opts?.recalculate));
            setLoadedKey(requestKey);
            onLoadedPreview?.(payload);
        } catch (err: any) {
            if (opts?.isCancelled?.()) {
                return;
            }

            setLoadError(
                err?.message || 'Error al cargar las comisiones de la muestra.',
            );
            setLoadedKey(requestKey);
        } finally {
            if (!opts?.isCancelled?.()) {
                setLoading(false);
            }
        }
    };

    useEffect(() => {
        if (!active || !specimenIdOrCode) {
            return;
        }

        let cancelled = false;
        const timer = window.setTimeout(() => {
            void loadPreview({ isCancelled: () => cancelled });
        }, 0);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active, specimenIdOrCode]);

    const parsedPaidBase = Number(preview?.paid_amount) || 0;

    const updateEntry = (
        index: number,
        patch: Partial<PreviewCommissionEntry>,
    ) => {
        setHasUnsavedChanges(true);
        setEntries((prev) =>
            prev.map((row, idx) => {
                if (idx !== index) {
                    return row;
                }

                const merged = { ...row, ...patch };
                const total = computeRowTotal(
                    merged.calculation_type,
                    Number(merged.fixed_amount) || 0,
                    Number(merged.percentage_value) || 0,
                    parsedPaidBase,
                    Number(merged.split_divisor) || 1,
                );

                return {
                    ...merged,
                    status: merged.id ? merged.status : 'pending_approval',
                    paid_base_amount: parsedPaidBase,
                    calculated_comission_amount: Number(total.toFixed(2)),
                };
            }),
        );
    };

    const removeEntry = (index: number) => {
        setHasUnsavedChanges(true);
        setEntries((prev) => prev.filter((_, idx) => idx !== index));
    };

    const handleAddParticipant = () => {
        if (!addUserId || !preview) {
            return;
        }

        const user = preview.available_users.find(
            (u) => String(u.id) === addUserId,
        );

        if (!user) {
            return;
        }

        const defaultPhase =
            addRole === 'collaborator'
                ? isPositiveCytology
                    ? 'positive_cytology'
                    : 'collaborator'
                : 'microscopy';

        const duplicateExists = entries.some(
            (e) =>
                String(e.user_id) === String(user.id) &&
                e.phase === defaultPhase,
        );
        const phaseToUse = duplicateExists ? 'manual' : defaultPhase;

        setHasUnsavedChanges(true);
        setEntries((prev) => [
            ...prev,
            {
                id: null,
                user_id: user.id,
                user_name: user.name,
                role_name: user.role_name,
                participant_role: addRole,
                is_exempt: user.commission_exempt,
                user_commission_rule_id: null,
                has_rule: Boolean(user.has_rule),
                save_as_rule: false,
                phase: phaseToUse,
                calculation_type: user.commission_exempt ? 'none' : 'fixed',
                fixed_amount: 0,
                percentage_value: 0,
                split_divisor: 1,
                split_applied: false,
                is_positive_cytology: isPositiveCytology,
                paid_base_amount: parsedPaidBase,
                calculated_comission_amount: 0,
                status: 'pending_approval',
                notes: '',
            },
        ]);
        setAddUserId('');
    };

    const totalApprovedAmount = entries.reduce(
        (sum, row) =>
            row.status === 'cancelled'
                ? sum
                : sum + (Number(row.calculated_comission_amount) || 0),
        0,
    );

    const userOptions = (preview?.available_users || []).map((u) => ({
        label: u.commission_exempt
            ? `${u.name} (Exento)`
            : u.role_name
              ? `${u.name} · ${u.role_name}`
              : u.name,
        value: String(u.id),
    }));

    const pathologistEntries = entries
        .map((row, idx) => ({ row, idx }))
        .filter(({ row }) => row.participant_role !== 'collaborator');
    const collaboratorEntries = entries
        .map((row, idx) => ({ row, idx }))
        .filter(({ row }) => row.participant_role === 'collaborator');
    const participantGroups = [
        {
            key: 'pathologist',
            label: 'Patólogos',
            items: pathologistEntries,
        },
        {
            key: 'collaborator',
            label: 'Colaboradores',
            items: collaboratorEntries,
        },
    ].filter((group) => group.items.length > 0);

    const hasConfiguredCommissions = Boolean(
        preview?.has_configured_commissions,
    );
    const canCreate = Boolean(preview?.permissions?.can_create);
    const canEdit = Boolean(preview?.permissions?.can_edit);
    const canApprove = Boolean(preview?.permissions?.can_approve);
    const canModifyForm = hasConfiguredCommissions ? canEdit : canCreate;
    const approvalStatus =
        preview?.specimen?.commissions_approval_status || 'pending_approval';
    const approvedCount = preview?.specimen?.approved_entries_count ?? 0;
    const totalSavedCount = preview?.specimen?.total_entries_count ?? 0;

    const billableEntriesCount = entries.filter(
        (e) =>
            e.calculation_type !== 'none' &&
            (Number(e.calculated_comission_amount) || 0) > 0,
    ).length;
    const pendingApprovalEntriesCount = entries.filter(
        (e) =>
            e.status !== 'cancelled' &&
            e.status !== 'approved' &&
            e.calculation_type !== 'none' &&
            (Number(e.calculated_comission_amount) || 0) > 0,
    ).length;

    const buildEntriesPayload = () =>
        entries.map((e) => ({
            id: e.id ?? null,
            user_id: e.user_id,
            user_commission_rule_id: e.user_commission_rule_id ?? null,
            participant_role: e.participant_role,
            phase: e.phase,
            calculation_type: e.calculation_type,
            fixed_amount: Number(e.fixed_amount) || 0,
            percentage_value: Number(e.percentage_value) || 0,
            split_divisor: Math.max(1, Number(e.split_divisor) || 1),
            is_positive_cytology: Boolean(e.is_positive_cytology),
            paid_base_amount: parsedPaidBase,
            notes: e.notes || '',
            save_as_rule: Boolean(
                e.save_as_rule && !e.has_rule && e.calculation_type !== 'none',
            ),
        }));

    const handleSubmit = async () => {
        if (!specimenIdOrCode || !canModifyForm) {
            return;
        }

        setSubmitting(true);

        try {
            const response = await postJson<{
                success?: boolean;
                message?: string;
                specimen?: any;
                preview?: PreviewPayload;
            }>(approveCommissionsAndFinalize.url(specimenIdOrCode as number), {
                paid_base_amount:
                    preview?.paid_amount !== null &&
                    preview?.paid_amount !== undefined
                        ? parsedPaidBase
                        : null,
                invoiced_base_amount: preview?.invoiced_amount ?? null,
                is_positive_cytology: isPositiveCytology,
                finalize,
                approve_all: false,
                entries: buildEntriesPayload(),
            });

            toast.success(
                response?.message ||
                    (!hasConfiguredCommissions
                        ? 'Comisiones creadas en estado pendiente de aprobación.'
                        : 'Comisiones actualizadas correctamente.'),
            );

            if (response?.preview) {
                setPreview(response.preview);
                setEntries(response.preview.entries || []);
                setIsPositiveCytology(
                    Boolean(response.preview.is_positive_cytology),
                );
                setHasUnsavedChanges(false);
                onLoadedPreview?.(response.preview);
            } else {
                await loadPreview();
            }

            if (finalize) {
                onApproved?.(response?.specimen);
            } else {
                onSaved?.(response?.specimen);
            }
        } catch (err: any) {
            toast.error(err?.message || 'Error al guardar las comisiones.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleConfirmApproveSingle = async () => {
        if (!rowToApprove?.id || !canApprove) {
            return;
        }

        const targetId = rowToApprove.id;
        setApprovingRowId(targetId);

        try {
            const response = await postJson<{
                success?: boolean;
                message?: string;
            }>(approveSingleCommission.url(targetId), {});

            toast.success(response?.message || 'Comisión aprobada con éxito.');
            setRowToApprove(null);
            await loadPreview();
            onSaved?.(preview?.specimen);
        } catch (err: any) {
            toast.error(err?.message || 'Error al aprobar la comisión.');
        } finally {
            setApprovingRowId(null);
        }
    };

    const handleConfirmApproveAll = async () => {
        if (!specimenIdOrCode || !canApprove) {
            return;
        }

        setApprovingAll(true);

        try {
            const payload = canModifyForm
                ? {
                      paid_base_amount:
                          preview?.paid_amount !== null &&
                          preview?.paid_amount !== undefined
                              ? parsedPaidBase
                              : null,
                      invoiced_base_amount: preview?.invoiced_amount ?? null,
                      is_positive_cytology: isPositiveCytology,
                      entries: buildEntriesPayload(),
                  }
                : {};

            const response = await postJson<{
                success?: boolean;
                message?: string;
                specimen?: any;
                preview?: PreviewPayload;
            }>(approveAllCommissions.url(specimenIdOrCode as number), payload);

            toast.success(
                response?.message ||
                    'Todas las comisiones de la muestra fueron aprobadas.',
            );
            setShowApproveAllConfirm(false);

            if (response?.preview) {
                setPreview(response.preview);
                setEntries(response.preview.entries || []);
                setHasUnsavedChanges(false);
                onLoadedPreview?.(response.preview);
            }

            onApproved?.(response?.specimen);
        } catch (err: any) {
            toast.error(
                err?.message ||
                    'Error al aprobar las comisiones de la muestra.',
            );
        } finally {
            setApprovingAll(false);
        }
    };

    const shouldShowNotice = showFinalizationNotice ?? finalize;
    const resolvedSubmitLabel =
        submitLabel ??
        (!hasConfiguredCommissions
            ? 'Crear y Guardar Comisiones'
            : 'Guardar Cambios');
    const showApproveAllButton =
        canApprove &&
        (approvalStatus !== 'approved' ||
            pendingApprovalEntriesCount > 0 ||
            !hasConfiguredCommissions ||
            hasUnsavedChanges);

    return (
        <div className={cn('flex min-h-0 flex-1 flex-col', className)}>
            <div
                className={cn(
                    'min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4',
                    bodyClassName,
                )}
            >
                {shouldShowNotice && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <div className="space-y-0.5">
                            <p className="font-semibold">
                                Último paso para cerrar el reporte
                            </p>
                            <p className="text-amber-800/90 dark:text-amber-200/90">
                                Antes de finalizar el reporte de esta muestra,
                                por favor confirme que las comisiones asignadas
                                a los participantes son correctas. Al aprobarlas
                                se cerrará el reporte automáticamente.
                            </p>
                        </div>
                    </div>
                )}

                {isInitialLoading ? (
                    <CommissionApprovalSkeleton />
                ) : loadError ? (
                    <div className="flex items-center justify-between rounded-md border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
                        <div className="flex items-center gap-2">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            <span>{loadError}</span>
                        </div>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => loadPreview()}
                        >
                            Reintentar
                        </Button>
                    </div>
                ) : preview ? (
                    <div
                        className={
                            loading
                                ? 'pointer-events-none space-y-4 opacity-60 transition-opacity'
                                : 'space-y-4 transition-opacity'
                        }
                    >
                        {/* Creation / Approval Status Banner */}
                        {!hasConfiguredCommissions ? (
                            <div className="flex items-start gap-2.5 rounded-lg border border-primary/25 bg-primary/5 px-4 py-3 text-xs text-foreground">
                                <Plus className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                                <div className="space-y-0.5">
                                    <p className="font-semibold">
                                        Muestra sin comisiones configuradas
                                    </p>
                                    <p className="text-muted-foreground">
                                        {canModifyForm
                                            ? 'Esta muestra aún no tiene comisiones guardadas. Puede configurarlas y crearlas directamente aquí en estado pendiente de aprobación, o aprobarlas de inmediato si cuenta con permiso.'
                                            : 'Esta muestra aún no tiene comisiones configuradas.'}
                                    </p>
                                </div>
                            </div>
                        ) : approvalStatus === 'approved' &&
                          entries.every(
                              (e) =>
                                  e.status === 'cancelled' ||
                                  e.status === 'approved',
                          ) ? (
                            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <div className="space-y-0.5">
                                    <p className="font-semibold">
                                        Todas las comisiones están aprobadas
                                    </p>
                                    <p className="text-emerald-800/90 dark:text-emerald-200/80">
                                        {preview.specimen
                                            .commissions_approved_by_name
                                            ? `Aprobadas por ${preview.specimen.commissions_approved_by_name}.`
                                            : 'Las comisiones de esta muestra están listas para planilla.'}
                                    </p>
                                </div>
                            </div>
                        ) : approvalStatus === 'partially_approved' ? (
                            <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
                                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                                <div className="space-y-0.5">
                                    <p className="font-semibold">
                                        Aprobación parcial ({approvedCount} de{' '}
                                        {totalSavedCount} aprobadas)
                                    </p>
                                    <p className="text-sky-800/90 dark:text-sky-200/80">
                                        Puede aprobar las filas pendientes una
                                        por una o aprobar todas en conjunto.
                                    </p>
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                <div className="space-y-0.5">
                                    <p className="font-semibold">
                                        Comisiones pendientes de aprobación
                                    </p>
                                    <p className="text-amber-800/90 dark:text-amber-200/80">
                                        {canApprove
                                            ? 'Revise los montos y apruebe cada comisión individualmente o use "Aprobar Todas".'
                                            : 'Los cambios guardados permanecerán pendientes hasta que un usuario autorizado los apruebe.'}
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Summary / Context Card */}
                        <div className="grid grid-cols-1 items-center gap-4 rounded-lg border border-border bg-muted/20 p-4 md:grid-cols-12">
                            <div className="min-w-0 space-y-1 md:col-span-7">
                                <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
                                    <p className="truncate">
                                        <span className="font-medium text-muted-foreground">
                                            Paciente:{' '}
                                        </span>
                                        <span className="font-semibold">
                                            {preview.specimen.customer_name}
                                        </span>
                                    </p>
                                    {preview.specimen.sequence_code && (
                                        <Badge
                                            variant="secondary"
                                            className="shrink-0 font-mono text-[11px] font-bold text-primary"
                                        >
                                            {preview.specimen.sequence_code}
                                        </Badge>
                                    )}
                                </div>
                                <p className="truncate text-xs text-muted-foreground">
                                    {preview.specimen.specimen_type_name} ·{' '}
                                    {preview.specimen.examinations_label}
                                </p>
                            </div>

                            {canModifyForm && (
                                <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-5 md:justify-end">
                                    <div className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2">
                                        <Label
                                            htmlFor="positive-cytology-switch"
                                            className="cursor-pointer text-xs font-medium"
                                        >
                                            Citología Positiva
                                        </Label>
                                        <Switch
                                            id="positive-cytology-switch"
                                            checked={isPositiveCytology}
                                            onCheckedChange={(checked) => {
                                                setIsPositiveCytology(checked);
                                                void loadPreview({
                                                    isPositive: checked,
                                                    recalculate: true,
                                                });
                                            }}
                                        />
                                    </div>

                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() =>
                                            void loadPreview({
                                                isPositive: isPositiveCytology,
                                                recalculate: true,
                                            })
                                        }
                                        className="h-9 text-xs"
                                        title="Recargar reglas configuradas en Administración"
                                    >
                                        <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                        Reglas
                                    </Button>
                                </div>
                            )}
                        </div>

                        {/* Commission Rows */}
                        {entries.length === 0 ? (
                            <div className="rounded-md border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                                {canModifyForm
                                    ? 'No hay comisiones registradas aún para esta muestra. Agregue un patólogo o colaborador abajo para crearlas directamente.'
                                    : 'No hay participantes con comisión asignada en esta muestra.'}
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div className="hidden text-[11px] font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.85fr)_74px_64px_80px_86px_104px_90px_64px] md:gap-2 md:px-2.5">
                                    <span>Participante</span>
                                    <span>Fase</span>
                                    <span>Cálculo</span>
                                    <span>Fijo (L.)</span>
                                    <span>%</span>
                                    <span>División</span>
                                    <span title="Guardar esta configuración como regla permanente si el usuario aún no tiene regla en este examen">
                                        Guardar Regla
                                    </span>
                                    <span>Estado</span>
                                    <span className="text-right">Comisión</span>
                                    <span className="text-right">Acciones</span>
                                </div>

                                {participantGroups.map((group) => {
                                    const groupSubtotal = group.items.reduce(
                                        (sum, { row }) =>
                                            row.status === 'cancelled'
                                                ? sum
                                                : sum +
                                                  (Number(
                                                      row.calculated_comission_amount,
                                                  ) || 0),
                                        0,
                                    );

                                    return (
                                        <div
                                            key={group.key}
                                            className="space-y-2"
                                        >
                                            <div className="flex items-center justify-between border-b border-border/60 px-1 pb-1.5">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                                        {group.label}
                                                    </span>
                                                    <Badge
                                                        variant="secondary"
                                                        className="h-5 rounded-full px-2 text-[10px] font-semibold"
                                                    >
                                                        {group.items.length}
                                                    </Badge>
                                                </div>
                                                <span className="font-mono text-xs font-semibold whitespace-nowrap text-muted-foreground">
                                                    {formatMoney(groupSubtotal)}
                                                </span>
                                            </div>

                                            <div className="space-y-2">
                                                {group.items.map(
                                                    ({ row, idx }) => {
                                                        const isSplitEnabled =
                                                            row.split_divisor >
                                                            1;
                                                        const defaultSplitDiv =
                                                            Math.max(
                                                                2,
                                                                preview.specimen
                                                                    .non_exempt_pathologists_count ||
                                                                    2,
                                                            );
                                                        const canCreateRuleForRow =
                                                            !row.has_rule &&
                                                            !row.is_exempt &&
                                                            preview.can_save_rules !==
                                                                false &&
                                                            row.calculation_type !==
                                                                'none';

                                                        const isRowApproved =
                                                            row.status ===
                                                            'approved';
                                                        const isRowCancelled =
                                                            row.status ===
                                                            'cancelled';
                                                        const rowDisabled =
                                                            !canModifyForm ||
                                                            isRowCancelled;
                                                        const canApproveRowNow =
                                                            canApprove &&
                                                            Boolean(row.id) &&
                                                            !isRowApproved &&
                                                            !isRowCancelled;

                                                        return (
                                                            <div
                                                                key={`${row.user_id}-${row.phase}-${idx}`}
                                                                className="grid grid-cols-1 items-center gap-2 rounded-md border border-border bg-card p-2.5 sm:grid-cols-2 md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.85fr)_74px_64px_80px_86px_104px_90px_64px]"
                                                            >
                                                                <div className="min-w-0">
                                                                    <p className="truncate text-xs font-semibold text-foreground">
                                                                        {
                                                                            row.user_name
                                                                        }
                                                                    </p>
                                                                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                                                        <Badge
                                                                            variant="outline"
                                                                            className="rounded-full text-[10px]"
                                                                        >
                                                                            {row.participant_role ===
                                                                            'collaborator'
                                                                                ? 'Colaborador'
                                                                                : 'Patólogo'}
                                                                        </Badge>
                                                                        {row.is_exempt && (
                                                                            <Badge
                                                                                variant="secondary"
                                                                                className="rounded-full text-[10px]"
                                                                            >
                                                                                Exento
                                                                            </Badge>
                                                                        )}
                                                                    </div>
                                                                </div>

                                                                <div className="min-w-0">
                                                                    <Label className="text-[10px] text-muted-foreground md:hidden">
                                                                        Fase
                                                                    </Label>
                                                                    <Select
                                                                        disabled={
                                                                            rowDisabled
                                                                        }
                                                                        value={
                                                                            row.phase
                                                                        }
                                                                        onValueChange={(
                                                                            v,
                                                                        ) =>
                                                                            updateEntry(
                                                                                idx,
                                                                                {
                                                                                    phase: v,
                                                                                },
                                                                            )
                                                                        }
                                                                    >
                                                                        <SelectTrigger className="h-9 w-full min-w-0 text-xs [&>span]:truncate">
                                                                            <SelectValue />
                                                                        </SelectTrigger>
                                                                        <SelectContent>
                                                                            {Object.entries(
                                                                                PHASE_LABELS,
                                                                            ).map(
                                                                                ([
                                                                                    key,
                                                                                    label,
                                                                                ]) => (
                                                                                    <SelectItem
                                                                                        key={
                                                                                            key
                                                                                        }
                                                                                        value={
                                                                                            key
                                                                                        }
                                                                                    >
                                                                                        {
                                                                                            label
                                                                                        }
                                                                                    </SelectItem>
                                                                                ),
                                                                            )}
                                                                        </SelectContent>
                                                                    </Select>
                                                                </div>

                                                                <div className="min-w-0">
                                                                    <Label className="text-[10px] text-muted-foreground md:hidden">
                                                                        Cálculo
                                                                    </Label>
                                                                    <Select
                                                                        disabled={
                                                                            rowDisabled
                                                                        }
                                                                        value={
                                                                            row.calculation_type
                                                                        }
                                                                        onValueChange={(
                                                                            v,
                                                                        ) =>
                                                                            updateEntry(
                                                                                idx,
                                                                                {
                                                                                    calculation_type:
                                                                                        v as CommissionCalcType,
                                                                                },
                                                                            )
                                                                        }
                                                                    >
                                                                        <SelectTrigger className="h-9 w-full min-w-0 text-xs [&>span]:truncate">
                                                                            <SelectValue />
                                                                        </SelectTrigger>
                                                                        <SelectContent>
                                                                            <SelectItem value="none">
                                                                                Ninguno
                                                                                (0)
                                                                            </SelectItem>
                                                                            <SelectItem value="fixed">
                                                                                Fijo
                                                                                (L.)
                                                                            </SelectItem>
                                                                            <SelectItem value="percentage">
                                                                                Porcentaje
                                                                                (%)
                                                                            </SelectItem>
                                                                            <SelectItem value="mixed">
                                                                                Mixto
                                                                                (Fijo
                                                                                +
                                                                                %)
                                                                            </SelectItem>
                                                                        </SelectContent>
                                                                    </Select>
                                                                </div>

                                                                <div className="min-w-0">
                                                                    <Label className="text-[10px] text-muted-foreground md:hidden">
                                                                        Fijo
                                                                        (L.)
                                                                    </Label>
                                                                    <Input
                                                                        type="number"
                                                                        step="0.01"
                                                                        min="0"
                                                                        disabled={
                                                                            rowDisabled ||
                                                                            ![
                                                                                'fixed',
                                                                                'mixed',
                                                                            ].includes(
                                                                                row.calculation_type,
                                                                            )
                                                                        }
                                                                        value={
                                                                            row.fixed_amount
                                                                        }
                                                                        onChange={(
                                                                            e,
                                                                        ) =>
                                                                            updateEntry(
                                                                                idx,
                                                                                {
                                                                                    fixed_amount:
                                                                                        parseFloat(
                                                                                            e
                                                                                                .target
                                                                                                .value,
                                                                                        ) ||
                                                                                        0,
                                                                                },
                                                                            )
                                                                        }
                                                                        className="h-9 w-full min-w-0 font-mono text-xs"
                                                                    />
                                                                </div>

                                                                <div className="min-w-0">
                                                                    <Label className="text-[10px] text-muted-foreground md:hidden">
                                                                        Porcentaje
                                                                        (%)
                                                                    </Label>
                                                                    <Input
                                                                        type="number"
                                                                        step="0.01"
                                                                        min="0"
                                                                        max="100"
                                                                        disabled={
                                                                            rowDisabled ||
                                                                            ![
                                                                                'percentage',
                                                                                'mixed',
                                                                            ].includes(
                                                                                row.calculation_type,
                                                                            )
                                                                        }
                                                                        value={
                                                                            row.percentage_value
                                                                        }
                                                                        onChange={(
                                                                            e,
                                                                        ) =>
                                                                            updateEntry(
                                                                                idx,
                                                                                {
                                                                                    percentage_value:
                                                                                        parseFloat(
                                                                                            e
                                                                                                .target
                                                                                                .value,
                                                                                        ) ||
                                                                                        0,
                                                                                },
                                                                            )
                                                                        }
                                                                        className="h-9 w-full min-w-0 font-mono text-xs"
                                                                    />
                                                                </div>

                                                                <div className="flex min-w-0 items-center gap-1.5">
                                                                    <Switch
                                                                        disabled={
                                                                            rowDisabled ||
                                                                            ![
                                                                                'percentage',
                                                                                'mixed',
                                                                            ].includes(
                                                                                row.calculation_type,
                                                                            )
                                                                        }
                                                                        checked={
                                                                            isSplitEnabled
                                                                        }
                                                                        onCheckedChange={(
                                                                            checked,
                                                                        ) =>
                                                                            updateEntry(
                                                                                idx,
                                                                                {
                                                                                    split_divisor:
                                                                                        checked
                                                                                            ? defaultSplitDiv
                                                                                            : 1,
                                                                                },
                                                                            )
                                                                        }
                                                                        title="Dividir % entre patólogos"
                                                                    />
                                                                    <Input
                                                                        type="number"
                                                                        min="1"
                                                                        max="20"
                                                                        disabled={
                                                                            rowDisabled ||
                                                                            ![
                                                                                'percentage',
                                                                                'mixed',
                                                                            ].includes(
                                                                                row.calculation_type,
                                                                            )
                                                                        }
                                                                        value={
                                                                            row.split_divisor
                                                                        }
                                                                        onChange={(
                                                                            e,
                                                                        ) =>
                                                                            updateEntry(
                                                                                idx,
                                                                                {
                                                                                    split_divisor:
                                                                                        Math.max(
                                                                                            1,
                                                                                            parseInt(
                                                                                                e
                                                                                                    .target
                                                                                                    .value,
                                                                                                10,
                                                                                            ) ||
                                                                                                1,
                                                                                        ),
                                                                                },
                                                                            )
                                                                        }
                                                                        className="h-8 w-12 min-w-0 px-1.5 text-center font-mono text-xs"
                                                                        title="Divisor entre patólogos"
                                                                    />
                                                                </div>

                                                                <div className="flex min-w-0 items-center gap-1.5">
                                                                    <Label className="text-[10px] text-muted-foreground md:hidden">
                                                                        Guardar
                                                                        Regla
                                                                    </Label>
                                                                    {row.has_rule ? (
                                                                        <div
                                                                            className="flex items-center gap-1.5"
                                                                            title="Ya existe una regla de comisión para este usuario en este estudio"
                                                                        >
                                                                            <Switch
                                                                                disabled
                                                                                checked={
                                                                                    true
                                                                                }
                                                                            />
                                                                            <span className="text-[10px] font-medium text-muted-foreground">
                                                                                Existente
                                                                            </span>
                                                                        </div>
                                                                    ) : (
                                                                        <div
                                                                            className="flex items-center gap-1.5"
                                                                            title={
                                                                                row.is_exempt
                                                                                    ? 'Usuario exento de comisiones'
                                                                                    : preview.can_save_rules ===
                                                                                        false
                                                                                      ? 'La muestra no tiene examen asociado para guardar regla'
                                                                                      : row.calculation_type ===
                                                                                          'none'
                                                                                        ? 'Seleccione Fijo, Porcentaje o Mixto para guardar como regla'
                                                                                        : 'Guardar esta configuración como regla de comisión para este usuario'
                                                                            }
                                                                        >
                                                                            <Switch
                                                                                disabled={
                                                                                    rowDisabled ||
                                                                                    !canCreateRuleForRow
                                                                                }
                                                                                checked={
                                                                                    canCreateRuleForRow &&
                                                                                    Boolean(
                                                                                        row.save_as_rule,
                                                                                    )
                                                                                }
                                                                                onCheckedChange={(
                                                                                    checked,
                                                                                ) =>
                                                                                    updateEntry(
                                                                                        idx,
                                                                                        {
                                                                                            save_as_rule:
                                                                                                checked,
                                                                                        },
                                                                                    )
                                                                                }
                                                                            />
                                                                            <span className="text-[10px] text-muted-foreground">
                                                                                Guardar
                                                                            </span>
                                                                        </div>
                                                                    )}
                                                                </div>

                                                                <div className="flex min-w-0 items-center">
                                                                    <Label className="mr-2 text-[10px] text-muted-foreground md:hidden">
                                                                        Estado
                                                                    </Label>
                                                                    {isRowApproved ? (
                                                                        <Badge
                                                                            className="gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                                                                            title={
                                                                                row.approved_by_name
                                                                                    ? `Aprobada por ${row.approved_by_name}`
                                                                                    : 'Comisión aprobada'
                                                                            }
                                                                        >
                                                                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                                                                            Aprobada
                                                                        </Badge>
                                                                    ) : isRowCancelled ? (
                                                                        <Badge
                                                                            variant="outline"
                                                                            className="gap-1 rounded-full border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                                                                            title="Comisión anulada"
                                                                        >
                                                                            <XCircle className="h-3 w-3 shrink-0" />
                                                                            Anulada
                                                                        </Badge>
                                                                    ) : (
                                                                        <Badge
                                                                            variant="outline"
                                                                            className="gap-1 rounded-full border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                                                            title={
                                                                                row.id
                                                                                    ? 'Pendiente de aprobación'
                                                                                    : 'Pendiente de guardar y aprobar'
                                                                            }
                                                                        >
                                                                            <Clock className="h-3 w-3 shrink-0" />
                                                                            Por
                                                                            aprobar
                                                                        </Badge>
                                                                    )}
                                                                </div>

                                                                <div className="min-w-0 text-right font-mono text-xs font-bold whitespace-nowrap text-primary">
                                                                    {formatMoney(
                                                                        Number(
                                                                            row.calculated_comission_amount,
                                                                        ) || 0,
                                                                    )}
                                                                </div>

                                                                <div className="flex items-center justify-end gap-1">
                                                                    {canApproveRowNow && (
                                                                        <Button
                                                                            type="button"
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            disabled={
                                                                                hasUnsavedChanges ||
                                                                                approvingRowId ===
                                                                                    row.id
                                                                            }
                                                                            className="h-8 w-8 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                                                                            onClick={() =>
                                                                                setRowToApprove(
                                                                                    row,
                                                                                )
                                                                            }
                                                                            title={
                                                                                hasUnsavedChanges
                                                                                    ? 'Guarde los cambios antes de aprobar individualmente'
                                                                                    : 'Aprobar esta comisión'
                                                                            }
                                                                        >
                                                                            {approvingRowId ===
                                                                            row.id ? (
                                                                                <Spinner className="h-3.5 w-3.5" />
                                                                            ) : (
                                                                                <CheckCircle2 className="h-4 w-4" />
                                                                            )}
                                                                        </Button>
                                                                    )}
                                                                    {canModifyForm && (
                                                                        <Button
                                                                            type="button"
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            className="h-8 w-8 text-destructive hover:text-destructive"
                                                                            onClick={() =>
                                                                                removeEntry(
                                                                                    idx,
                                                                                )
                                                                            }
                                                                            title="Quitar fila"
                                                                        >
                                                                            <Trash2 className="h-4 w-4" />
                                                                        </Button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    },
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {/* Add Extra Participant Row */}
                        {canModifyForm && userOptions.length > 0 && (
                            <div className="grid grid-cols-1 items-end gap-2 rounded-lg border border-dashed border-border bg-muted/10 p-3 md:grid-cols-12">
                                <div className="min-w-0 space-y-1 md:col-span-6">
                                    <Label className="text-xs">
                                        {!hasConfiguredCommissions
                                            ? 'Agregar Patólogo / Colaborador para Crear Comisión'
                                            : 'Agregar Patólogo / Colaborador Manual'}
                                    </Label>
                                    <FormCombobox
                                        options={userOptions}
                                        value={addUserId}
                                        onChange={setAddUserId}
                                        placeholder="Seleccionar colaborador o patólogo..."
                                        className="h-9 w-full min-w-0"
                                    />
                                </div>
                                <div className="min-w-0 space-y-1 md:col-span-3">
                                    <Label className="text-xs">Rol</Label>
                                    <Select
                                        value={addRole}
                                        onValueChange={(v) =>
                                            setAddRole(
                                                v as CommissionParticipantRole,
                                            )
                                        }
                                    >
                                        <SelectTrigger className="h-9 w-full min-w-0 text-xs [&>span]:truncate">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="collaborator">
                                                Colaborador / Citotecnólogo
                                            </SelectItem>
                                            <SelectItem value="pathologist">
                                                Patólogo
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="md:col-span-3">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={handleAddParticipant}
                                        disabled={!addUserId}
                                        className="h-9 w-full text-xs"
                                    >
                                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                                        Agregar Participante
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                ) : null}
            </div>

            <div
                className={cn(
                    'flex flex-none flex-col gap-3 border-t border-border bg-muted/20 px-6 py-4 sm:flex-row sm:items-center sm:justify-between',
                    footerClassName,
                )}
            >
                <div className="text-xs">
                    <span className="text-muted-foreground">
                        Total Comisiones:{' '}
                    </span>
                    <span className="font-mono text-sm font-bold whitespace-nowrap text-primary">
                        {formatMoney(totalApprovedAmount)}
                    </span>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                    {onCancel && (
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onCancel}
                            disabled={submitting || approvingAll}
                        >
                            {cancelLabel}
                        </Button>
                    )}
                    {canModifyForm && (
                        <Button
                            type="button"
                            variant={
                                showApproveAllButton ? 'outline' : 'default'
                            }
                            onClick={handleSubmit}
                            disabled={
                                isInitialLoading ||
                                loading ||
                                !!loadError ||
                                submitting ||
                                approvingAll
                            }
                        >
                            {submitting ? (
                                <Spinner className="mr-2" />
                            ) : (
                                <Save className="mr-2 h-4 w-4" />
                            )}
                            {resolvedSubmitLabel}
                        </Button>
                    )}
                    {showApproveAllButton && (
                        <Button
                            type="button"
                            onClick={() => setShowApproveAllConfirm(true)}
                            disabled={
                                isInitialLoading ||
                                loading ||
                                !!loadError ||
                                submitting ||
                                approvingAll
                            }
                            className="bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                            {approvingAll ? (
                                <Spinner className="mr-2" />
                            ) : (
                                <ShieldCheck className="mr-2 h-4 w-4" />
                            )}
                            {!hasConfiguredCommissions
                                ? 'Crear y Aprobar Todas'
                                : 'Aprobar Todas'}
                        </Button>
                    )}
                </div>
            </div>

            {/* Single-row Approval Confirmation */}
            <AlertDialog
                open={rowToApprove !== null}
                onOpenChange={(open) => {
                    if (!open && approvingRowId === null) {
                        setRowToApprove(null);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Aprobar esta comisión?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se aprobará la comisión de{' '}
                            <strong className="text-foreground">
                                {rowToApprove?.user_name}
                            </strong>{' '}
                            por{' '}
                            <strong className="font-mono text-foreground">
                                {formatMoney(
                                    Number(
                                        rowToApprove?.calculated_comission_amount,
                                    ) || 0,
                                )}
                            </strong>
                            . Una vez aprobada, quedará habilitada para
                            liquidación en planilla.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={approvingRowId !== null}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                void handleConfirmApproveSingle();
                            }}
                            disabled={approvingRowId !== null}
                            className="bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                            {approvingRowId !== null ? (
                                <Spinner className="mr-2" />
                            ) : (
                                <CheckCircle2 className="mr-2 h-4 w-4" />
                            )}
                            Confirmar Aprobación
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Approve All Confirmation */}
            <AlertDialog
                open={showApproveAllConfirm}
                onOpenChange={(open) => {
                    if (!open && !approvingAll) {
                        setShowApproveAllConfirm(false);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Aprobar todas las comisiones de la muestra?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se aprobarán{' '}
                            <strong className="text-foreground">
                                {billableEntriesCount}
                            </strong>{' '}
                            comisión(es) con un total de{' '}
                            <strong className="font-mono text-foreground">
                                {formatMoney(totalApprovedAmount)}
                            </strong>{' '}
                            para la muestra{' '}
                            <strong className="font-mono text-foreground">
                                {preview?.specimen.sequence_code}
                            </strong>
                            . Quedarán listas para planilla.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={approvingAll}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                void handleConfirmApproveAll();
                            }}
                            disabled={approvingAll}
                            className="bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                            {approvingAll ? (
                                <Spinner className="mr-2" />
                            ) : (
                                <ShieldCheck className="mr-2 h-4 w-4" />
                            )}
                            Sí, Aprobar Todas
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
