import {
    AlertCircle,
    CheckCircle2,
    Clock,
    Coins,
    Lock,
    UserRound,
    XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { commissionsPreview } from '@/actions/App/Http/Controllers/SpecimenController';
import type {
    CommissionCalcType,
    PreviewCommissionEntry,
    PreviewPayload,
} from '@/components/commissions/specimen-commission-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export interface SpecimenCommissionReadOnlySummaryProps {
    active: boolean;
    specimenIdOrCode: number | string | null;
    cancelLabel?: string;
    confirmLabel?: string;
    canFinalize?: boolean;
    onCancel?: () => void;
    onConfirmFinalize?: () => void;
    onLoadedPreview?: (payload: PreviewPayload) => void;
    className?: string;
    bodyClassName?: string;
    footerClassName?: string;
}

const PHASE_LABELS: Record<string, string> = {
    macroscopy: 'Macroscopía',
    microscopy: 'Microscopía',
    collaborator: 'Colaborador / Citotecnólogo',
    positive_cytology: 'Citología Positiva',
    manual: 'Honorario Manual',
};

function formatMoney(val: number): string {
    return `L. ${val.toLocaleString('es-HN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
}

function formatFormulaSummary(row: PreviewCommissionEntry): string {
    const calcType: CommissionCalcType = row.calculation_type || 'none';
    const fixed = Number(row.fixed_amount) || 0;
    const pct = Number(row.percentage_value) || 0;
    const divisor = Math.max(1, Number(row.split_divisor) || 1);
    const splitSuffix = divisor > 1 ? ` ÷ ${divisor}` : '';

    if (calcType === 'fixed') {
        return `Fijo: ${formatMoney(fixed)}`;
    }

    if (calcType === 'percentage') {
        return `${pct.toFixed(2)}%${splitSuffix}`;
    }

    if (calcType === 'mixed') {
        return `${formatMoney(fixed)} + ${pct.toFixed(2)}%${splitSuffix}`;
    }

    return 'Sin monto asignado';
}

function CommissionReadOnlySkeleton() {
    return (
        <div className="space-y-4">
            <Skeleton className="h-16 w-full rounded-lg" />
            <div className="rounded-lg border border-border bg-muted/20 p-4">
                <Skeleton className="h-4 w-56" />
                <Skeleton className="mt-2 h-3.5 w-72" />
            </div>
            <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, idx) => (
                    <div
                        key={idx}
                        className="flex items-center justify-between gap-4 rounded-md border border-border bg-card p-3"
                    >
                        <div className="space-y-1.5">
                            <Skeleton className="h-4 w-44" />
                            <Skeleton className="h-3.5 w-28" />
                        </div>
                        <div className="flex items-center gap-3">
                            <Skeleton className="h-5 w-28 rounded-full" />
                            <Skeleton className="h-5 w-20" />
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function SpecimenCommissionReadOnlySummary({
    active,
    specimenIdOrCode,
    cancelLabel = 'Volver al Reporte',
    confirmLabel = 'Finalizar Reporte',
    canFinalize = true,
    onCancel,
    onConfirmFinalize,
    onLoadedPreview,
    className,
    bodyClassName,
    footerClassName,
}: SpecimenCommissionReadOnlySummaryProps) {
    const [loading, setLoading] = useState(false);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [preview, setPreview] = useState<PreviewPayload | null>(null);

    const targetKey =
        active && specimenIdOrCode ? String(specimenIdOrCode) : null;

    const loadPreview = async (isCancelled?: () => boolean) => {
        if (!specimenIdOrCode) {
            return;
        }

        const requestKey = String(specimenIdOrCode);
        setLoading(true);
        setLoadError(null);

        try {
            const url = commissionsPreview.url(specimenIdOrCode as number);
            const res = await fetch(url, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
                credentials: 'same-origin',
            });

            if (isCancelled?.()) {
                return;
            }

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));

                throw new Error(
                    err.message ||
                        'No se pudo cargar el estado de las comisiones.',
                );
            }

            const data: PreviewPayload = await res.json();

            if (isCancelled?.()) {
                return;
            }

            setPreview(data);
            setLoadedKey(requestKey);
            onLoadedPreview?.(data);
        } catch (err: any) {
            if (isCancelled?.()) {
                return;
            }

            setLoadError(
                err.message ||
                    'Error al consultar las comisiones de la muestra.',
            );
            setLoadedKey(requestKey);
        } finally {
            if (!isCancelled?.()) {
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
            void loadPreview(() => cancelled);
        }, 0);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active, specimenIdOrCode]);

    const entries = preview?.entries || [];
    const canViewAll = Boolean(preview?.permissions?.can_view_all);
    const approvalStatus =
        preview?.specimen?.commissions_approval_status || 'pending_approval';
    const approvedCount = preview?.specimen?.approved_entries_count ?? 0;
    const totalCount = preview?.specimen?.total_entries_count ?? 0;

    const totalVisibleAmount = entries.reduce(
        (sum, row) =>
            row.status === 'cancelled'
                ? sum
                : sum + (Number(row.calculated_comission_amount) || 0),
        0,
    );

    const renderRowStatusBadge = (
        status?: PreviewCommissionEntry['status'],
    ) => {
        if (status === 'approved') {
            return (
                <Badge className="gap-1 rounded-full bg-emerald-100 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Aprobada
                </Badge>
            );
        }

        if (status === 'cancelled') {
            return (
                <Badge
                    variant="outline"
                    className="gap-1 rounded-full border-rose-300 bg-rose-50 text-[11px] font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                >
                    <XCircle className="h-3 w-3" />
                    Anulada
                </Badge>
            );
        }

        return (
            <Badge
                variant="outline"
                className="gap-1 rounded-full border-amber-300 bg-amber-50 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
            >
                <Clock className="h-3 w-3" />
                Por aprobar
            </Badge>
        );
    };

    const pathologistRows = entries.filter(
        (row) => row.participant_role !== 'collaborator',
    );
    const collaboratorRows = entries.filter(
        (row) => row.participant_role === 'collaborator',
    );

    const participantGroups = [
        {
            key: 'pathologist' as const,
            label: 'Patólogos',
            items: pathologistRows,
        },
        {
            key: 'collaborator' as const,
            label: 'Colaboradores',
            items: collaboratorRows,
        },
    ].filter((group) => group.items.length > 0);

    const isInitialLoading =
        targetKey !== null &&
        (loadedKey !== targetKey || (loading && !preview));

    return (
        <div
            className={cn(
                'flex min-h-0 flex-1 flex-col overflow-hidden',
                className,
            )}
        >
            <div
                className={cn(
                    'min-h-0 flex-1 overflow-y-auto px-6 py-4',
                    bodyClassName,
                )}
            >
                {isInitialLoading || loading ? (
                    <CommissionReadOnlySkeleton />
                ) : loadError ? (
                    <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                        <AlertCircle className="h-8 w-8 text-destructive" />
                        <p className="text-sm font-medium text-destructive">
                            {loadError}
                        </p>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void loadPreview()}
                        >
                            Reintentar
                        </Button>
                    </div>
                ) : preview ? (
                    <div className="space-y-4">
                        {/* Approval Status Banner */}
                        {approvalStatus === 'approved' ? (
                            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                <div className="space-y-0.5">
                                    <p className="font-semibold">
                                        Comisiones aprobadas
                                    </p>
                                    <p className="text-emerald-800/90 dark:text-emerald-200/80">
                                        Las comisiones de esta muestra ya fueron
                                        aprobadas
                                        {preview.specimen
                                            .commissions_approved_by_name
                                            ? ` por ${preview.specimen.commissions_approved_by_name}`
                                            : ''}
                                        . Puede finalizar el reporte.
                                    </p>
                                </div>
                            </div>
                        ) : approvalStatus === 'partially_approved' ? (
                            <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
                                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                                <div className="space-y-0.5">
                                    <p className="font-semibold">
                                        Aprobación parcial ({approvedCount} de{' '}
                                        {totalCount} aprobadas)
                                    </p>
                                    <p className="text-sky-800/90 dark:text-sky-200/80">
                                        Algunas comisiones de esta muestra aún
                                        están pendientes de aprobación por
                                        administración. Puede finalizar el
                                        reporte sin esperar.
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
                                        Las comisiones de esta muestra aún no
                                        han sido aprobadas por administración.
                                        Puede finalizar el reporte igualmente y
                                        administración las revisará
                                        posteriormente.
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Specimen Context Strip */}
                        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <p className="truncate text-sm font-semibold text-foreground">
                                        <span className="font-normal text-muted-foreground">
                                            Paciente:{' '}
                                        </span>
                                        {preview.specimen.customer_name}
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
                            <div className="flex shrink-0 items-center gap-2">
                                <Badge
                                    variant="outline"
                                    className="gap-1 rounded-full text-[11px]"
                                >
                                    <Lock className="h-3 w-3 text-muted-foreground" />
                                    Solo lectura
                                </Badge>
                            </div>
                        </div>

                        {/* Read-only Commission List */}
                        {entries.length === 0 ? (
                            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border py-10 text-center">
                                <Coins className="h-7 w-7 text-muted-foreground/50" />
                                <p className="text-sm font-medium text-foreground">
                                    {canViewAll
                                        ? 'Sin comisiones registradas todavía'
                                        : 'No tiene una comisión registrada en esta muestra todavía'}
                                </p>
                                <p className="max-w-md text-xs text-muted-foreground">
                                    {canViewAll
                                        ? 'Administración puede configurar y aprobar las comisiones desde el menú de comisiones del editor o desde Comisiones Otorgadas.'
                                        : 'Si aplica comisión para este análisis, administración la configurará y aprobará en el módulo de Comisiones Otorgadas.'}
                                </p>
                            </div>
                        ) : canViewAll ? (
                            <div className="space-y-4">
                                {participantGroups.map((group) => {
                                    const groupSubtotal = group.items.reduce(
                                        (sum, row) =>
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
                                                {group.items.map((row, idx) => {
                                                    const isRowApproved =
                                                        row.status ===
                                                        'approved';

                                                    return (
                                                        <div
                                                            key={`${row.user_id}-${row.phase}-${idx}`}
                                                            className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
                                                        >
                                                            <div className="min-w-0 space-y-1">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <span className="truncate text-sm font-medium text-foreground">
                                                                        {
                                                                            row.user_name
                                                                        }
                                                                    </span>
                                                                    <Badge
                                                                        variant="outline"
                                                                        className="rounded-full text-[10px]"
                                                                    >
                                                                        {PHASE_LABELS[
                                                                            row
                                                                                .phase
                                                                        ] ||
                                                                            row.phase}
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
                                                                <p className="text-xs text-muted-foreground">
                                                                    {formatFormulaSummary(
                                                                        row,
                                                                    )}
                                                                    {isRowApproved &&
                                                                        row.approved_by_name && (
                                                                            <>
                                                                                {' '}
                                                                                ·
                                                                                Aprobó:{' '}
                                                                                {
                                                                                    row.approved_by_name
                                                                                }
                                                                            </>
                                                                        )}
                                                                </p>
                                                            </div>

                                                            <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                                                                {renderRowStatusBadge(
                                                                    row.status,
                                                                )}
                                                                <span className="min-w-[84px] text-right font-mono text-sm font-bold whitespace-nowrap text-primary">
                                                                    {formatMoney(
                                                                        Number(
                                                                            row.calculated_comission_amount,
                                                                        ) || 0,
                                                                    )}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="space-y-2">
                                <div className="flex items-center gap-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                                    <UserRound className="h-3.5 w-3.5 text-primary" />
                                    <span>Tu Comisión en esta Muestra</span>
                                </div>
                                {entries.map((row, idx) => {
                                    const isRowApproved =
                                        row.status === 'approved';

                                    return (
                                        <div
                                            key={`${row.user_id}-${row.phase}-${idx}`}
                                            className="flex flex-col gap-2 rounded-md border border-border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between"
                                        >
                                            <div className="min-w-0 space-y-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-sm font-medium text-foreground">
                                                        {row.user_name}
                                                    </span>
                                                    <Badge
                                                        variant="outline"
                                                        className="rounded-full text-[10px]"
                                                    >
                                                        {PHASE_LABELS[
                                                            row.phase
                                                        ] || row.phase}
                                                    </Badge>
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                    {formatFormulaSummary(row)}
                                                    {isRowApproved &&
                                                        row.approved_by_name && (
                                                            <>
                                                                {' '}
                                                                · Aprobó:{' '}
                                                                {
                                                                    row.approved_by_name
                                                                }
                                                            </>
                                                        )}
                                                </p>
                                            </div>
                                            <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                                                {renderRowStatusBadge(
                                                    row.status,
                                                )}
                                                <span className="min-w-[84px] text-right font-mono text-sm font-bold whitespace-nowrap text-primary">
                                                    {formatMoney(
                                                        Number(
                                                            row.calculated_comission_amount,
                                                        ) || 0,
                                                    )}
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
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
                        {canViewAll ? 'Total Comisiones: ' : 'Tu Comisión: '}
                    </span>
                    <span className="font-mono text-sm font-bold whitespace-nowrap text-primary">
                        {formatMoney(totalVisibleAmount)}
                    </span>
                </div>

                <div className="flex items-center justify-end gap-2">
                    {onCancel && (
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onCancel}
                        >
                            {cancelLabel}
                        </Button>
                    )}
                    {onConfirmFinalize && (
                        <Button
                            type="button"
                            onClick={onConfirmFinalize}
                            disabled={
                                !canFinalize || isInitialLoading || loading
                            }
                            className="cursor-pointer gap-2"
                        >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>{confirmLabel}</span>
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}
