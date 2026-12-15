import { Link } from '@inertiajs/react';
import { ExternalLink, Eye, FileDown, Landmark, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
    payslipPdf,
    userDetails,
} from '@/actions/App/Http/Controllers/PayrollSummaryController';
import { index as userCommissionsIndex } from '@/actions/App/Http/Controllers/UserCommissionController';
import { SpecimenCommissionsSheet } from '@/components/commissions/specimen-commissions-sheet';
import HeadingSheet from '@/components/heading-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { LoanDetailSheet } from './loan-detail-sheet';

export interface PayrollRowItem {
    row_number: number;
    entry_id?: number | null;
    user_id: number;
    name: string;
    email: string;
    employee_code?: string | null;
    role_name?: string | null;
    pay_full_biweekly?: boolean;
    biweekly_salary: number;
    hourly_rate: number;
    regular_hours: number;
    overtime_25_hours: number;
    overtime_50_hours: number;
    overtime_75_hours: number;
    overtime_100_hours: number;
    total_overtime_hours: number;
    overtime_breakdown: {
        ot_25: number;
        ot_50: number;
        ot_75: number;
        ot_100: number;
    };
    overtime_amount: number;
    vacation_hours: number;
    unpaid_vacation_hours: number;
    vacation_amount: number;
    commissions_amount: number;
    commissions_count: number;
    subtotal: number;
    ihss_deduction: number;
    isr_deduction: number;
    rap_deduction: number;
    loan_advance_deduction: number;
    other_deductions: number;
    unmapped_other_deductions?: number;
    preset_deductions?: Record<string, number>;
    late_deduction: number;
    penalized_late_minutes: number;
    pending_late_count: number;
    total_deductions: number;
    net_pay: number;
    bank_name?: string | null;
    bank_account_type?: string | null;
    bank_account_number?: string | null;
    deduction_items?: Array<{
        id: number;
        type: string;
        name: string;
        calculation_type?: 'fixed' | 'percentage';
        percentage?: number | null;
        description: string;
        date_formatted?: string;
        amount: number;
        total_amount?: number;
        remaining_amount?: number;
        installment_amount?: number;
        status?: 'active' | 'paused' | 'completed';
        is_recurring?: boolean;
    }>;
}

type SheetTab = 'hours' | 'deductions' | 'commissions';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    row: PayrollRowItem | null;
    dateFrom: string;
    dateTo: string;
    customerId?: string;
    canManage: boolean;
    canEditCommissions?: boolean;
    initialTab?: SheetTab;
    onCommissionUpdated?: () => void;
}

export function PayrollEmployeeDetailSheet({
    open,
    onOpenChange,
    row,
    dateFrom,
    dateTo,
    customerId,
    canManage,
    canEditCommissions = false,
    initialTab = 'hours',
    onCommissionUpdated,
}: Props) {
    const [tabOverride, setTabOverride] = useState<{
        key: string;
        tab: SheetTab;
    } | null>(null);
    const [refreshTick, setRefreshTick] = useState(0);
    const [fetchedKey, setFetchedKey] = useState<string | null>(null);
    const [attendanceList, setAttendanceList] = useState<any[]>([]);
    const [commissionsList, setCommissionsList] = useState<any[]>([]);
    const [approvalSpecimenId, setApprovalSpecimenId] = useState<
        number | string | null
    >(null);
    const [isApprovalDialogOpen, setIsApprovalDialogOpen] = useState(false);
    const [selectedDeductionId, setSelectedDeductionId] = useState<
        number | null
    >(null);
    const [isLoanDetailOpen, setIsLoanDetailOpen] = useState(false);

    const tabScopeKey = `${row?.user_id ?? ''}:${initialTab}:${open ? '1' : '0'}`;
    const activeTab: SheetTab =
        tabOverride?.key === tabScopeKey ? tabOverride.tab : initialTab;

    const currentDetailKey =
        open && row
            ? `${row.user_id}:${dateFrom}:${dateTo}:${customerId || ''}:${refreshTick}`
            : null;
    const loadingDetails =
        currentDetailKey !== null && fetchedKey !== currentDetailKey;

    useEffect(() => {
        if (!open || !row || !currentDetailKey) {
            return;
        }

        let cancelled = false;

        const query: Record<string, string> = {
            date_from: dateFrom,
            date_to: dateTo,
        };

        if (customerId) {
            query.customer_id = customerId;
        }

        fetch(userDetails.url(row.user_id, { query }), {
            headers: { Accept: 'application/json' },
        })
            .then((res) => res.json())
            .then((json) => {
                if (cancelled) {
                    return;
                }

                setAttendanceList(json.attendance || []);
                setCommissionsList(json.commissions || []);
                setFetchedKey(currentDetailKey);
            })
            .catch(() => {
                if (cancelled) {
                    return;
                }

                setAttendanceList([]);
                setCommissionsList([]);
                setFetchedKey(currentDetailKey);
            });

        return () => {
            cancelled = true;
        };
    }, [open, row, dateFrom, dateTo, customerId, currentDetailKey]);

    if (!row) {
        return null;
    }

    const formatMoney = (val: number) =>
        `L. ${val.toLocaleString('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    return (
        <>
            <Sheet open={open} onOpenChange={onOpenChange}>
                <SheetContent className="overflow-y-auto p-0 sm:max-w-[640px]">
                    <HeadingSheet
                        title={
                            <div className="flex items-center gap-2">
                                <span>{row.name}</span>
                                {row.employee_code && (
                                    <span className="rounded border border-primary/20 bg-primary/5 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                                        {row.employee_code}
                                    </span>
                                )}
                            </div>
                        }
                        description={`Detalle de planilla y honorarios del ${dateFrom} al ${dateTo}`}
                    />

                    <div className="flex flex-col gap-4 p-5">
                        {/* Summary & Bank Card */}
                        <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
                            <div>
                                <p className="text-xs text-muted-foreground">
                                    Neto a Depositar
                                </p>
                                <p className="font-mono text-xl font-bold text-primary">
                                    {formatMoney(row.net_pay)}
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                    Subtotal: {formatMoney(row.subtotal)} ·
                                    Ded.: {formatMoney(row.total_deductions)}
                                </p>
                            </div>

                            <div className="flex flex-col justify-between">
                                <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                                    <Landmark className="h-3.5 w-3.5 text-primary" />
                                    <span>
                                        {row.bank_name || 'Sin banco'} ·{' '}
                                        {row.bank_account_type || 'N/A'}
                                    </span>
                                </div>
                                <p className="font-mono text-xs text-muted-foreground">
                                    Cuenta:{' '}
                                    {row.bank_account_number || 'No registrada'}
                                </p>
                                <a
                                    href={payslipPdf.url(row.user_id, {
                                        query: {
                                            date_from: dateFrom,
                                            date_to: dateTo,
                                            ...(customerId
                                                ? { customer_id: customerId }
                                                : {}),
                                        },
                                    })}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-medium hover:bg-accent"
                                >
                                    <FileDown className="h-3.5 w-3.5 text-primary" />
                                    Boleta Individual PDF
                                </a>
                            </div>
                        </div>

                        <Tabs
                            value={activeTab}
                            onValueChange={(val) =>
                                setTabOverride({
                                    key: tabScopeKey,
                                    tab: val as SheetTab,
                                })
                            }
                        >
                            <TabsList className="w-full">
                                <TabsTrigger value="hours" className="flex-1">
                                    Horas y Asistencia
                                </TabsTrigger>
                                <TabsTrigger
                                    value="deductions"
                                    className="flex-1"
                                >
                                    Deducciones (
                                    {row.deduction_items?.length || 0})
                                </TabsTrigger>
                                <TabsTrigger
                                    value="commissions"
                                    className="flex-1"
                                >
                                    Honorarios ({row.commissions_count})
                                </TabsTrigger>
                            </TabsList>

                            <TabsContent
                                value="hours"
                                className="mt-3 space-y-3"
                            >
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    <div className="rounded-md border bg-card p-2.5 text-xs">
                                        <span className="text-muted-foreground">
                                            Extras +25%
                                        </span>
                                        <p className="font-mono font-semibold">
                                            {row.overtime_25_hours}h ·{' '}
                                            {formatMoney(
                                                row.overtime_breakdown.ot_25,
                                            )}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-card p-2.5 text-xs">
                                        <span className="text-muted-foreground">
                                            Extras +50%
                                        </span>
                                        <p className="font-mono font-semibold">
                                            {row.overtime_50_hours}h ·{' '}
                                            {formatMoney(
                                                row.overtime_breakdown.ot_50,
                                            )}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-card p-2.5 text-xs">
                                        <span className="text-muted-foreground">
                                            Extras +75%
                                        </span>
                                        <p className="font-mono font-semibold">
                                            {row.overtime_75_hours}h ·{' '}
                                            {formatMoney(
                                                row.overtime_breakdown.ot_75,
                                            )}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-card p-2.5 text-xs">
                                        <span className="text-muted-foreground">
                                            Extras +100%
                                        </span>
                                        <p className="font-mono font-semibold">
                                            {row.overtime_100_hours}h ·{' '}
                                            {formatMoney(
                                                row.overtime_breakdown.ot_100,
                                            )}
                                        </p>
                                    </div>
                                </div>

                                {loadingDetails ? (
                                    <div className="flex justify-center py-6">
                                        <Spinner />
                                    </div>
                                ) : attendanceList.length === 0 ? (
                                    <p className="py-6 text-center text-xs text-muted-foreground">
                                        Sin registros de asistencia en este
                                        rango.
                                    </p>
                                ) : (
                                    <div className="space-y-1.5">
                                        {attendanceList.map((att) => (
                                            <div
                                                key={att.id}
                                                className="flex items-center justify-between rounded-md border bg-card px-3 py-2 text-xs"
                                            >
                                                <div>
                                                    <span className="font-mono font-semibold">
                                                        {att.work_date}
                                                    </span>{' '}
                                                    <Badge
                                                        variant="secondary"
                                                        className="ml-1 rounded-full text-[10px]"
                                                    >
                                                        {att.entry_type ===
                                                        'vacation'
                                                            ? 'Vacaciones'
                                                            : 'Trabajo'}
                                                    </Badge>
                                                    {att.is_late && (
                                                        <Badge
                                                            variant="outline"
                                                            className="ml-1 rounded-full text-[10px] text-amber-600"
                                                        >
                                                            Tarde (
                                                            {att.late_minutes}m
                                                            · {att.late_status})
                                                        </Badge>
                                                    )}
                                                </div>
                                                <div className="font-mono text-[11px] text-muted-foreground">
                                                    {att.entry_type ===
                                                    'vacation'
                                                        ? `${att.vacation_hours}h vac.`
                                                        : `${att.regular_hours}h norm. / +${(
                                                              Number(
                                                                  att.overtime_25_hours,
                                                              ) +
                                                              Number(
                                                                  att.overtime_50_hours,
                                                              ) +
                                                              Number(
                                                                  att.overtime_75_hours,
                                                              ) +
                                                              Number(
                                                                  att.overtime_100_hours,
                                                              )
                                                          ).toFixed(2)}h ext.`}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </TabsContent>

                            <TabsContent
                                value="deductions"
                                className="mt-3 space-y-2"
                            >
                                {!row.deduction_items ||
                                row.deduction_items.length === 0 ? (
                                    <p className="py-6 text-center text-xs text-muted-foreground">
                                        Sin deducciones aplicadas en este
                                        período.
                                    </p>
                                ) : (
                                    row.deduction_items.map((item) => (
                                        <div
                                            key={item.id}
                                            className="flex items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <Badge
                                                    variant="secondary"
                                                    className="mr-2 rounded-full text-[10px] uppercase"
                                                >
                                                    {item.type}
                                                </Badge>
                                                <span className="font-medium text-foreground">
                                                    {item.description ||
                                                        item.name}
                                                </span>
                                                {item.calculation_type ===
                                                    'percentage' &&
                                                    item.percentage !== null &&
                                                    item.percentage !==
                                                        undefined && (
                                                        <Badge
                                                            variant="outline"
                                                            className="ml-2 rounded-full text-[10px]"
                                                        >
                                                            % Salario
                                                        </Badge>
                                                    )}
                                                {item.date_formatted && (
                                                    <span className="ml-2 text-muted-foreground">
                                                        ({item.date_formatted})
                                                    </span>
                                                )}
                                                {!item.is_recurring &&
                                                    item.remaining_amount !==
                                                        undefined &&
                                                    item.total_amount !==
                                                        undefined &&
                                                    (item.type === 'loan' ||
                                                        item.type ===
                                                            'advance' ||
                                                        item.total_amount >
                                                            item.amount) && (
                                                        <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                                                            · Rest.:{' '}
                                                            {formatMoney(
                                                                item.remaining_amount,
                                                            )}
                                                        </span>
                                                    )}
                                            </div>
                                            <div className="flex shrink-0 items-center gap-2">
                                                <span className="font-mono font-semibold text-destructive">
                                                    - {formatMoney(item.amount)}
                                                </span>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-7 w-7"
                                                    title="Ver estado de pago"
                                                    onClick={() => {
                                                        setSelectedDeductionId(
                                                            item.id,
                                                        );
                                                        setIsLoanDetailOpen(
                                                            true,
                                                        );
                                                    }}
                                                >
                                                    <Eye className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                                                </Button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </TabsContent>

                            <TabsContent
                                value="commissions"
                                className="mt-3 space-y-3"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs">
                                    <div>
                                        <span className="font-semibold text-foreground">
                                            {commissionsList.length}{' '}
                                            comisión(es)
                                        </span>
                                        <span className="ml-2 text-muted-foreground">
                                            Total:{' '}
                                            <strong className="font-mono text-primary">
                                                {formatMoney(
                                                    commissionsList.reduce(
                                                        (acc, c) =>
                                                            acc +
                                                            (parseFloat(
                                                                c.calculated_comission_amount,
                                                            ) || 0),
                                                        0,
                                                    ),
                                                )}
                                            </strong>
                                        </span>
                                    </div>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-7 gap-1 px-2 text-xs"
                                        asChild
                                    >
                                        <Link
                                            href={
                                                userCommissionsIndex({
                                                    query: {
                                                        user_id: String(
                                                            row.user_id,
                                                        ),
                                                        date_from: dateFrom,
                                                        date_to: dateTo,
                                                    },
                                                }).url
                                            }
                                        >
                                            Ver en Comisiones Otorgadas
                                            <ExternalLink className="h-3 w-3" />
                                        </Link>
                                    </Button>
                                </div>

                                {loadingDetails ? (
                                    <div className="flex justify-center py-6">
                                        <Spinner />
                                    </div>
                                ) : commissionsList.length === 0 ? (
                                    <p className="py-6 text-center text-xs text-muted-foreground">
                                        Sin honorarios/comisiones en este rango.
                                    </p>
                                ) : (
                                    commissionsList.map((c) => {
                                        const calcType =
                                            c.calculation_type || 'fixed';
                                        const fixed =
                                            parseFloat(c.fixed_amount || '0') ||
                                            0;
                                        const pct =
                                            parseFloat(
                                                c.percentage_value || '0',
                                            ) || 0;
                                        const divisor = Math.max(
                                            1,
                                            Number(c.split_divisor || 1),
                                        );
                                        const paidBase =
                                            parseFloat(
                                                c.paid_base_amount ??
                                                    c.specimen_base_amount ??
                                                    '0',
                                            ) || 0;

                                        let formulaText = 'Exento / L. 0.00';

                                        if (calcType === 'fixed') {
                                            formulaText = `Fijo: ${formatMoney(fixed)}`;
                                        } else if (calcType === 'percentage') {
                                            formulaText =
                                                divisor > 1
                                                    ? `${pct}% de ${formatMoney(paidBase)} ÷ ${divisor}`
                                                    : `${pct}% de ${formatMoney(paidBase)}`;
                                        } else if (calcType === 'mixed') {
                                            formulaText = `Mixto: ${formatMoney(fixed)} + ${pct}%${divisor > 1 ? ` ÷ ${divisor}` : ''}`;
                                        }

                                        const phaseLabel =
                                            c.phase === 'macroscopy'
                                                ? 'Macroscopía'
                                                : c.phase === 'collaborator'
                                                  ? 'Colaborador'
                                                  : c.phase ===
                                                      'positive_cytology'
                                                    ? 'Citología +'
                                                    : 'Microscopía';

                                        return (
                                            <div
                                                key={c.id}
                                                className="flex flex-col gap-2 rounded-md border bg-card p-3 text-xs"
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0 space-y-1">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            {c.specimen
                                                                ?.sequence_code ? (
                                                                <a
                                                                    href={`/specimens/${c.specimen.sequence_code}/report-editor`}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="inline-flex items-center gap-1 font-mono font-bold text-primary hover:underline"
                                                                >
                                                                    {
                                                                        c
                                                                            .specimen
                                                                            .sequence_code
                                                                    }
                                                                    <ExternalLink className="h-3 w-3" />
                                                                </a>
                                                            ) : (
                                                                <span className="font-mono font-bold text-primary">
                                                                    Muestra
                                                                </span>
                                                            )}
                                                            <Badge
                                                                variant="outline"
                                                                className="px-1.5 py-0 text-[10px]"
                                                            >
                                                                {c.participant_role ===
                                                                'collaborator'
                                                                    ? 'Colaborador'
                                                                    : 'Patólogo'}
                                                            </Badge>
                                                            <Badge
                                                                variant="secondary"
                                                                className="px-1.5 py-0 text-[10px]"
                                                            >
                                                                {phaseLabel}
                                                            </Badge>
                                                            {c.is_positive_cytology && (
                                                                <Badge
                                                                    variant="outline"
                                                                    className="border-rose-500/30 bg-rose-500/10 px-1.5 py-0 text-[10px] text-rose-700 dark:text-rose-400"
                                                                >
                                                                    Citología +
                                                                </Badge>
                                                            )}
                                                            <Badge
                                                                variant={
                                                                    c.status ===
                                                                    'approved'
                                                                        ? 'default'
                                                                        : 'outline'
                                                                }
                                                                className="px-1.5 py-0 text-[10px]"
                                                            >
                                                                {c.status ===
                                                                'approved'
                                                                    ? 'Aprobada'
                                                                    : c.status ===
                                                                        'cancelled'
                                                                      ? 'Anulada'
                                                                      : 'Por aprobar'}
                                                            </Badge>
                                                        </div>
                                                        <p className="truncate text-muted-foreground">
                                                            {c.specimen
                                                                ?.customer_relation
                                                                ?.name ||
                                                                'Sin cliente'}
                                                            {c.specimen?.type
                                                                ?.name
                                                                ? ` · ${c.specimen.type.name}`
                                                                : ''}
                                                            {c.specimen
                                                                ?.examination
                                                                ?.name
                                                                ? ` (${c.specimen.examination.name})`
                                                                : ''}
                                                        </p>
                                                    </div>

                                                    <div className="flex shrink-0 items-center gap-2">
                                                        <span className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                                                            {formatMoney(
                                                                parseFloat(
                                                                    c.calculated_comission_amount,
                                                                ) || 0,
                                                            )}
                                                        </span>
                                                        {canEditCommissions &&
                                                            c.specimen_id && (
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    className="h-7 w-7"
                                                                    title="Editar comisiones de esta muestra"
                                                                    onClick={() => {
                                                                        setApprovalSpecimenId(
                                                                            c.specimen_id,
                                                                        );
                                                                        setIsApprovalDialogOpen(
                                                                            true,
                                                                        );
                                                                    }}
                                                                >
                                                                    <Pencil className="h-3.5 w-3.5" />
                                                                </Button>
                                                            )}
                                                    </div>
                                                </div>

                                                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-1.5 text-[11px] text-muted-foreground">
                                                    <span className="font-mono">
                                                        {formulaText}
                                                    </span>
                                                    {c.approved_by?.name && (
                                                        <span>
                                                            Aprobó:{' '}
                                                            {c.approved_by.name}
                                                        </span>
                                                    )}
                                                </div>

                                                {c.notes && (
                                                    <p className="rounded bg-muted/40 px-2 py-1 text-[11px] text-muted-foreground">
                                                        {c.notes}
                                                    </p>
                                                )}
                                            </div>
                                        );
                                    })
                                )}
                            </TabsContent>
                        </Tabs>
                    </div>
                </SheetContent>

                <SpecimenCommissionsSheet
                    open={isApprovalDialogOpen}
                    onOpenChange={setIsApprovalDialogOpen}
                    specimenIdOrCode={approvalSpecimenId}
                    onSaved={() => {
                        setRefreshTick((t) => t + 1);
                        onCommissionUpdated?.();
                    }}
                    onApproved={() => {
                        setRefreshTick((t) => t + 1);
                        onCommissionUpdated?.();
                    }}
                />
            </Sheet>

            <LoanDetailSheet
                open={isLoanDetailOpen}
                onOpenChange={setIsLoanDetailOpen}
                deductionId={selectedDeductionId}
                canManage={canManage}
                onUpdated={() => {
                    setRefreshTick((t) => t + 1);
                    onCommissionUpdated?.();
                }}
            />
        </>
    );
}
