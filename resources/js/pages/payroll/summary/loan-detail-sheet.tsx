import { router } from '@inertiajs/react';
import {
    CalendarClock,
    CheckCircle2,
    Clock,
    Coins,
    PauseCircle,
    PlayCircle,
    Receipt,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
    show as showUserDeduction,
    update as updateUserDeduction,
} from '@/actions/App/Http/Controllers/UserDeductionController';
import HeadingSheet from '@/components/heading-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';

export interface LoanInstallmentHistoryItem {
    payroll_entry_id: number;
    payroll_period_id: number;
    period_name: string;
    start_date?: string | null;
    end_date?: string | null;
    period_status: string;
    paid_at?: string | null;
    paid_by_name?: string | null;
    amount_applied: number;
}

export interface LoanDetailPayload {
    deduction: {
        id: number;
        user_id: number;
        type: 'ihss' | 'isr' | 'rap' | 'loan' | 'advance' | 'other';
        name: string;
        calculation_type?: 'fixed' | 'percentage';
        percentage?: string | null;
        description?: string | null;
        deduction_date?: string | null;
        total_amount: string;
        remaining_amount: string;
        installment_amount: string;
        is_recurring: boolean;
        start_date?: string | null;
        end_date?: string | null;
        status: 'active' | 'paused' | 'completed';
        notes?: string | null;
        user?: {
            id: number;
            name: string;
            employee_code?: string | null;
            monthly_salary?: string | number | null;
        } | null;
        created_by?: {
            id: number;
            name: string;
        } | null;
    };
    metrics: {
        total_amount: number;
        paid_amount: number;
        remaining_amount: number;
        progress_percent: number;
        installment_amount: number;
        monthly_amount: number;
        remaining_installments: number;
        is_installment_plan: boolean;
    };
    installment_history: LoanInstallmentHistoryItem[];
}

interface LoanDetailSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    deductionId: number | null;
    canManage?: boolean;
    onUpdated?: () => void;
}

const formatMoney = (value: number) =>
    `L. ${value.toLocaleString('es-HN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;

const getTypeLabel = (type?: string) => {
    switch (type) {
        case 'loan':
            return 'Préstamo';
        case 'advance':
            return 'Anticipo';
        case 'ihss':
            return 'IHSS';
        case 'isr':
            return 'I.S.R.';
        case 'rap':
            return 'RAP';
        default:
            return 'Personalizada';
    }
};

export function getLoanStatusBadge(status?: string) {
    switch (status) {
        case 'completed':
            return (
                <Badge className="gap-1 border-emerald-500/20 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" />
                    Liquidado
                </Badge>
            );
        case 'paused':
            return (
                <Badge
                    variant="outline"
                    className="gap-1 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                >
                    <PauseCircle className="h-3 w-3" />
                    Pausado
                </Badge>
            );
        case 'active':
        default:
            return (
                <Badge
                    variant="outline"
                    className="gap-1 border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400"
                >
                    <Clock className="h-3 w-3" />
                    Activo / Pendiente
                </Badge>
            );
    }
}

export function LoanDetailSheet({
    open,
    onOpenChange,
    deductionId,
    canManage = false,
    onUpdated,
}: LoanDetailSheetProps) {
    const [refreshTick, setRefreshTick] = useState(0);
    const [fetchedKey, setFetchedKey] = useState<string | null>(null);
    const [payload, setPayload] = useState<LoanDetailPayload | null>(null);
    const [updatingStatus, setUpdatingStatus] = useState(false);
    const [manualPaymentAmount, setManualPaymentAmount] = useState('');

    const requestKey =
        open && deductionId ? `${deductionId}:${refreshTick}` : null;
    const loading = requestKey !== null && fetchedKey !== requestKey;

    useEffect(() => {
        if (!open || !deductionId || !requestKey) {
            return;
        }

        let cancelled = false;

        fetch(showUserDeduction.url(deductionId), {
            headers: { Accept: 'application/json' },
        })
            .then((res) => {
                if (!res.ok) {
                    throw new Error('Error al cargar detalle del préstamo');
                }

                return res.json();
            })
            .then((json: LoanDetailPayload) => {
                if (cancelled) {
                    return;
                }

                setPayload(json);
                const suggestedPayment =
                    !json.deduction.is_recurring &&
                    json.metrics.remaining_amount > 0
                        ? Math.min(
                              json.metrics.installment_amount ||
                                  json.metrics.remaining_amount,
                              json.metrics.remaining_amount,
                          )
                        : 0;
                setManualPaymentAmount(
                    suggestedPayment > 0 ? suggestedPayment.toFixed(2) : '',
                );
                setFetchedKey(requestKey);
            })
            .catch(() => {
                if (cancelled) {
                    return;
                }

                setPayload(null);
                setFetchedKey(requestKey);
            });

        return () => {
            cancelled = true;
        };
    }, [open, deductionId, requestKey]);

    const handleChangeStatus = (
        nextStatus: 'active' | 'paused' | 'completed',
    ) => {
        if (!deductionId) {
            return;
        }

        setUpdatingStatus(true);
        router.put(
            updateUserDeduction(deductionId).url,
            {
                status: nextStatus,
                ...(nextStatus === 'completed' ? { remaining_amount: 0 } : {}),
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Estado actualizado correctamente');
                    setRefreshTick((t) => t + 1);
                    onUpdated?.();
                },
                onError: () => {
                    toast.error('No se pudo actualizar el estado');
                },
                onFinish: () => setUpdatingStatus(false),
            },
        );
    };

    const handleRecordManualPayment = () => {
        if (!deductionId || !payload) {
            return;
        }

        const amount = parseFloat(manualPaymentAmount);

        if (!Number.isFinite(amount) || amount <= 0) {
            toast.error('Ingrese un monto de abono válido mayor a 0');

            return;
        }

        const newRemaining = Math.max(
            0,
            Math.round((payload.metrics.remaining_amount - amount) * 100) / 100,
        );
        const nextStatus = newRemaining <= 0 ? 'completed' : 'active';

        setUpdatingStatus(true);
        router.put(
            updateUserDeduction(deductionId).url,
            {
                status: nextStatus,
                remaining_amount: newRemaining,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Abono registrado correctamente');
                    setRefreshTick((t) => t + 1);
                    onUpdated?.();
                },
                onError: () => {
                    toast.error('No se pudo registrar el abono');
                },
                onFinish: () => setUpdatingStatus(false),
            },
        );
    };

    const deduction = payload?.deduction;
    const metrics = payload?.metrics;
    const history = payload?.installment_history || [];

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-xl">
                <HeadingSheet
                    title={
                        <div className="flex flex-wrap items-center gap-2">
                            <Coins className="h-5 w-5 text-primary" />
                            <span>
                                {deduction
                                    ? deduction.name
                                    : 'Estado del Préstamo / Deducción'}
                            </span>
                            {deduction && (
                                <Badge variant="secondary" className="text-xs">
                                    {getTypeLabel(deduction.type)}
                                </Badge>
                            )}
                        </div>
                    }
                    description={
                        deduction?.user
                            ? `Colaborador: ${deduction.user.name}${
                                  deduction.user.employee_code
                                      ? ` (${deduction.user.employee_code})`
                                      : ''
                              }`
                            : 'Detalle del estado de pago y abonos descontados en planilla.'
                    }
                />

                <div className="flex flex-col gap-5 p-5">
                    {loading ? (
                        <div className="flex items-center justify-center py-12">
                            <Spinner className="h-6 w-6" />
                        </div>
                    ) : !deduction || !metrics ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">
                            No se encontró información del préstamo o deducción.
                        </p>
                    ) : (
                        <>
                            {/* Status & Balance Overview */}
                            <div className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="space-y-0.5">
                                        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                                            Estado Actual
                                        </span>
                                        <div className="flex items-center gap-2">
                                            {getLoanStatusBadge(
                                                deduction.status,
                                            )}
                                            {deduction.is_recurring && (
                                                <Badge
                                                    variant="outline"
                                                    className="text-[10px]"
                                                >
                                                    Recurrente indefinida
                                                </Badge>
                                            )}
                                        </div>
                                    </div>
                                    {!deduction.is_recurring && (
                                        <div className="text-right">
                                            <span className="block text-[11px] text-muted-foreground">
                                                Avance de Pago
                                            </span>
                                            <span className="font-mono text-lg font-bold text-primary">
                                                {metrics.progress_percent}%
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {!deduction.is_recurring && (
                                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                                        <div
                                            className="h-full rounded-full bg-primary transition-all"
                                            style={{
                                                width: `${metrics.progress_percent}%`,
                                            }}
                                        />
                                    </div>
                                )}

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                    <div className="rounded-md border bg-muted/20 p-2.5">
                                        <span className="text-[11px] text-muted-foreground">
                                            Monto Total
                                        </span>
                                        <p className="font-mono text-sm font-bold text-foreground">
                                            {formatMoney(metrics.total_amount)}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-emerald-500/5 p-2.5">
                                        <span className="text-[11px] text-muted-foreground">
                                            Total Abonado
                                        </span>
                                        <p className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                                            {formatMoney(metrics.paid_amount)}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-amber-500/5 p-2.5">
                                        <span className="text-[11px] text-muted-foreground">
                                            Saldo Pendiente
                                        </span>
                                        <p className="font-mono text-sm font-bold text-amber-700 dark:text-amber-400">
                                            {deduction.is_recurring
                                                ? 'N/A (Recurrente)'
                                                : formatMoney(
                                                      metrics.remaining_amount,
                                                  )}
                                        </p>
                                    </div>
                                </div>

                                {canManage &&
                                    ((!deduction.is_recurring &&
                                        deduction.status !== 'completed') ||
                                        deduction.status === 'paused') && (
                                        <div className="space-y-3 border-t pt-3">
                                            {!deduction.is_recurring && (
                                                <div className="flex flex-col gap-2 rounded-md border bg-muted/20 p-3 sm:flex-row sm:items-end">
                                                    <div className="grid flex-1 gap-1.5">
                                                        <Label
                                                            htmlFor="manual-loan-payment"
                                                            className="text-xs font-medium"
                                                        >
                                                            Registrar Abono
                                                            Manual (L.)
                                                        </Label>
                                                        <Input
                                                            id="manual-loan-payment"
                                                            type="number"
                                                            step="0.01"
                                                            min="0.01"
                                                            max={
                                                                metrics.remaining_amount
                                                            }
                                                            className="w-full"
                                                            value={
                                                                manualPaymentAmount
                                                            }
                                                            onChange={(e) =>
                                                                setManualPaymentAmount(
                                                                    e.target
                                                                        .value,
                                                                )
                                                            }
                                                            placeholder="0.00"
                                                        />
                                                    </div>
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        className="h-10 shrink-0"
                                                        disabled={
                                                            updatingStatus
                                                        }
                                                        onClick={
                                                            handleRecordManualPayment
                                                        }
                                                    >
                                                        Aplicar Abono
                                                    </Button>
                                                </div>
                                            )}

                                            <div className="flex flex-wrap justify-end gap-2">
                                                {deduction.status ===
                                                    'paused' && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        disabled={
                                                            updatingStatus
                                                        }
                                                        onClick={() =>
                                                            handleChangeStatus(
                                                                'active',
                                                            )
                                                        }
                                                    >
                                                        <PlayCircle className="mr-1.5 h-3.5 w-3.5" />
                                                        Reactivar
                                                    </Button>
                                                )}
                                                {!deduction.is_recurring && (
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        disabled={
                                                            updatingStatus
                                                        }
                                                        onClick={() =>
                                                            handleChangeStatus(
                                                                'completed',
                                                            )
                                                        }
                                                    >
                                                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                                                        Marcar como Liquidado
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                    )}
                            </div>

                            {/* Installment & Validity Details */}
                            <div className="space-y-3 rounded-lg border border-border bg-card p-4 text-xs shadow-xs">
                                <h3 className="flex items-center gap-2 font-bold tracking-wider text-muted-foreground uppercase">
                                    <CalendarClock className="h-4 w-4 text-primary" />
                                    Plan de Pago y Vigencia
                                </h3>
                                <Separator />
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <span className="text-muted-foreground">
                                            Modalidad:
                                        </span>
                                        <p className="font-semibold text-foreground">
                                            {deduction.is_recurring
                                                ? 'Recurrente indefinida'
                                                : metrics.is_installment_plan
                                                  ? 'Pago a plazos'
                                                  : 'Pago único'}
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">
                                            Cuota Quincenal (Planilla):
                                        </span>
                                        <p className="font-mono font-semibold text-foreground">
                                            {formatMoney(
                                                metrics.installment_amount,
                                            )}
                                            {deduction.calculation_type ===
                                                'percentage' &&
                                            deduction.percentage
                                                ? ` (${parseFloat(deduction.percentage).toFixed(2)}%)`
                                                : ''}
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">
                                            Pago Mensual Equivalente:
                                        </span>
                                        <p className="font-mono font-semibold text-foreground">
                                            {formatMoney(
                                                metrics.monthly_amount,
                                            )}
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">
                                            Cuotas Restantes Estimadas:
                                        </span>
                                        <p className="font-semibold text-foreground">
                                            {deduction.is_recurring
                                                ? 'Indefinidas'
                                                : metrics.remaining_installments >
                                                    0
                                                  ? `${metrics.remaining_installments} quincena(s)`
                                                  : '0 (Saldado)'}
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">
                                            Fecha de Registro:
                                        </span>
                                        <p className="font-medium text-foreground">
                                            {deduction.deduction_date || '—'}
                                        </p>
                                    </div>
                                    <div>
                                        <span className="text-muted-foreground">
                                            Vigencia / Fin Tentativo:
                                        </span>
                                        <p className="font-medium text-foreground">
                                            {deduction.start_date || '—'} al{' '}
                                            {deduction.end_date || 'Sin límite'}
                                        </p>
                                    </div>
                                </div>
                                {deduction.notes && (
                                    <div className="rounded bg-muted/40 p-2 text-muted-foreground">
                                        <strong>Notas:</strong>{' '}
                                        {deduction.notes}
                                    </div>
                                )}
                                {deduction.created_by?.name && (
                                    <p className="text-[11px] text-muted-foreground">
                                        Registrado por:{' '}
                                        {deduction.created_by.name}
                                    </p>
                                )}
                            </div>

                            {/* Payroll Application History */}
                            <div className="space-y-3 rounded-lg border border-border bg-card p-4 text-xs shadow-xs">
                                <h3 className="flex items-center gap-2 font-bold tracking-wider text-muted-foreground uppercase">
                                    <Receipt className="h-4 w-4 text-primary" />
                                    Historial de Abonos en Planilla (
                                    {history.length})
                                </h3>
                                <Separator />
                                {history.length === 0 ? (
                                    <p className="py-4 text-center text-muted-foreground">
                                        Aún no se han aplicado abonos en cierres
                                        de planilla.
                                    </p>
                                ) : (
                                    <div className="space-y-2">
                                        {history.map((item) => (
                                            <div
                                                key={item.payroll_entry_id}
                                                className="flex items-center justify-between gap-2 rounded-md border bg-muted/20 px-3 py-2"
                                            >
                                                <div className="min-w-0 space-y-0.5">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="font-semibold text-foreground">
                                                            {item.period_name}
                                                        </span>
                                                        <Badge
                                                            variant={
                                                                item.period_status ===
                                                                'paid'
                                                                    ? 'default'
                                                                    : 'outline'
                                                            }
                                                            className="px-1.5 py-0 text-[10px]"
                                                        >
                                                            {item.period_status ===
                                                            'paid'
                                                                ? 'Pagada'
                                                                : 'Cerrada / Borrador'}
                                                        </Badge>
                                                    </div>
                                                    <p className="text-[11px] text-muted-foreground">
                                                        {item.start_date} al{' '}
                                                        {item.end_date}
                                                        {item.paid_at
                                                            ? ` · Pagado el ${item.paid_at.slice(0, 10)}`
                                                            : ''}
                                                    </p>
                                                </div>
                                                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                                    -{' '}
                                                    {formatMoney(
                                                        item.amount_applied,
                                                    )}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}
