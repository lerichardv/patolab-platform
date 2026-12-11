import { router, useForm } from '@inertiajs/react';
import { addMonths, endOfMonth, format, parseISO } from 'date-fns';
import { CalendarClock, Coins, Eye, Plus, Trash2 } from 'lucide-react';
import type { FormEventHandler } from 'react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
    destroy as destroyUserDeduction,
    store as storeUserDeduction,
} from '@/actions/App/Http/Controllers/UserDeductionController';
import { FormCombobox } from '@/components/form-combobox';
import HeadingSheet from '@/components/heading-sheet';
import InputError from '@/components/input-error';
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
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { LoanDetailSheet } from './loan-detail-sheet';

export interface UserDeductionRecord {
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
    user?: {
        id: number;
        name: string;
        employee_code?: string | null;
        monthly_salary?: string | number | null;
    };
}

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    users: Array<{
        id: number;
        name: string;
        employee_code?: string | null;
        monthly_salary?: string | number | null;
    }>;
    deductions: UserDeductionRecord[];
    defaultStartDate: string;
    defaultEndDate: string;
}

interface InstallmentProjection {
    quincenas: number;
    months: number;
    monthlyAmount: number;
    biweeklyAmount: number;
    finalInstallmentAmount: number;
    tentativeEndDate: string;
    tentativeEndDateFormatted: string;
}

function computeInstallmentProjection(
    startDateStr: string,
    totalAmount: number,
    biweeklyInstallment: number,
): InstallmentProjection | null {
    if (
        !startDateStr ||
        !Number.isFinite(totalAmount) ||
        !Number.isFinite(biweeklyInstallment) ||
        totalAmount <= 0 ||
        biweeklyInstallment <= 0
    ) {
        return null;
    }

    const parsed = parseISO(`${startDateStr}T12:00:00`);

    if (Number.isNaN(parsed.getTime())) {
        return null;
    }

    const quincenas = Math.max(1, Math.ceil(totalAmount / biweeklyInstallment));
    const remainder =
        Math.round(
            (totalAmount - biweeklyInstallment * (quincenas - 1)) * 100,
        ) / 100;
    const finalInstallmentAmount =
        remainder > 0 ? remainder : Math.round(biweeklyInstallment * 100) / 100;

    let year = parsed.getFullYear();
    let month = parsed.getMonth();
    let half: 1 | 2 = parsed.getDate() <= 15 ? 1 : 2;

    for (let i = 1; i < quincenas; i++) {
        if (half === 1) {
            half = 2;
        } else {
            half = 1;
            const nextMonth = addMonths(new Date(year, month, 1), 1);
            year = nextMonth.getFullYear();
            month = nextMonth.getMonth();
        }
    }

    const endDateObj =
        half === 1
            ? new Date(year, month, 15)
            : endOfMonth(new Date(year, month, 1));

    return {
        quincenas,
        months: Math.round((quincenas / 2) * 10) / 10,
        monthlyAmount: Math.round(biweeklyInstallment * 2 * 100) / 100,
        biweeklyAmount: Math.round(biweeklyInstallment * 100) / 100,
        finalInstallmentAmount,
        tentativeEndDate: format(endDateObj, 'yyyy-MM-dd'),
        tentativeEndDateFormatted: format(endDateObj, 'dd/MM/yyyy'),
    };
}

export function UserDeductionsSheet({
    open,
    onOpenChange,
    users,
    deductions,
    defaultStartDate,
    defaultEndDate,
}: Props) {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const [deleteTarget, setDeleteTarget] =
        useState<UserDeductionRecord | null>(null);
    const [selectedDeductionId, setSelectedDeductionId] = useState<
        number | null
    >(null);
    const [isLoanDetailOpen, setIsLoanDetailOpen] = useState(false);
    const [payInInstallments, setPayInInstallments] = useState(false);
    const [monthlyPaymentInput, setMonthlyPaymentInput] = useState('');
    const [endDateManuallyEdited, setEndDateManuallyEdited] = useState(false);

    const { data, setData, post, processing, errors, reset } = useForm({
        user_id: '',
        type: 'advance' as UserDeductionRecord['type'],
        name: '',
        calculation_type: 'fixed' as 'fixed' | 'percentage',
        percentage: '',
        description: '',
        deduction_date: todayStr,
        total_amount: '',
        installment_amount: '',
        is_recurring: false,
        start_date: defaultStartDate || todayStr,
        end_date: defaultEndDate || '',
        notes: '',
    });

    const selectedUser = useMemo(
        () => users.find((u) => String(u.id) === data.user_id),
        [users, data.user_id],
    );
    const selectedBiweeklySalary = selectedUser?.monthly_salary
        ? parseFloat(String(selectedUser.monthly_salary)) / 2
        : 0;

    const effectiveBiweeklyQuota = useMemo(() => {
        if (data.calculation_type === 'percentage') {
            const pct = parseFloat(data.percentage) || 0;

            return selectedBiweeklySalary > 0 && pct > 0
                ? Math.round(selectedBiweeklySalary * (pct / 100) * 100) / 100
                : 0;
        }

        return parseFloat(data.installment_amount) || 0;
    }, [
        data.calculation_type,
        data.percentage,
        data.installment_amount,
        selectedBiweeklySalary,
    ]);

    const installmentProjection = useMemo(() => {
        if (!payInInstallments) {
            return null;
        }

        const total = parseFloat(data.total_amount) || 0;

        return computeInstallmentProjection(
            data.start_date,
            total,
            effectiveBiweeklyQuota,
        );
    }, [
        payInInstallments,
        data.start_date,
        data.total_amount,
        effectiveBiweeklyQuota,
    ]);

    const applyAutoEndDateIfNeeded = (
        nextStartDate: string,
        nextTotal: string,
        nextBiweeklyQuota: number,
        nextPayInInstallments: boolean,
        isManualEnd: boolean,
        fallbackEndDate: string,
    ): string => {
        if (!nextPayInInstallments || isManualEnd) {
            return fallbackEndDate;
        }

        const proj = computeInstallmentProjection(
            nextStartDate,
            parseFloat(nextTotal) || 0,
            nextBiweeklyQuota,
        );

        return proj ? proj.tentativeEndDate : fallbackEndDate;
    };

    const handleTogglePayInInstallments = (checked: boolean) => {
        setPayInInstallments(checked);

        if (checked) {
            setEndDateManuallyEdited(false);
            const currentTotal = parseFloat(data.total_amount) || 0;
            const currentInstallment = parseFloat(data.installment_amount) || 0;
            const nextInstallmentStr =
                currentInstallment > 0 && currentInstallment !== currentTotal
                    ? String(currentInstallment)
                    : currentTotal > 0
                      ? String(Math.round((currentTotal / 2) * 100) / 100)
                      : '';
            const nextQuota = parseFloat(nextInstallmentStr) || 0;
            setMonthlyPaymentInput(
                nextQuota > 0
                    ? String(Math.round(nextQuota * 2 * 100) / 100)
                    : '',
            );
            const quotaForProjection =
                data.calculation_type === 'percentage'
                    ? effectiveBiweeklyQuota
                    : nextQuota;

            setData((prev) => ({
                ...prev,
                is_recurring: false,
                installment_amount: nextInstallmentStr,
                end_date: applyAutoEndDateIfNeeded(
                    prev.start_date,
                    prev.total_amount,
                    quotaForProjection,
                    true,
                    false,
                    prev.end_date,
                ),
            }));
        } else {
            setMonthlyPaymentInput('');
            setEndDateManuallyEdited(false);
            setData((prev) => ({
                ...prev,
                installment_amount:
                    prev.calculation_type === 'fixed' ? prev.total_amount : '',
                end_date: defaultEndDate || '',
            }));
        }
    };

    const handleTotalAmountChange = (value: string) => {
        setData((prev) => {
            const nextInstallment = payInInstallments
                ? prev.installment_amount
                : value;
            const quota =
                prev.calculation_type === 'percentage'
                    ? effectiveBiweeklyQuota
                    : parseFloat(nextInstallment) || 0;

            return {
                ...prev,
                total_amount: value,
                installment_amount: nextInstallment,
                end_date: applyAutoEndDateIfNeeded(
                    prev.start_date,
                    value,
                    quota,
                    payInInstallments,
                    endDateManuallyEdited,
                    prev.end_date,
                ),
            };
        });
    };

    const handleMonthlyPaymentChange = (value: string) => {
        setMonthlyPaymentInput(value);
        const monthly = parseFloat(value);
        const nextBiweekly =
            Number.isFinite(monthly) && monthly > 0
                ? Math.round((monthly / 2) * 100) / 100
                : 0;
        const nextInstallmentStr =
            nextBiweekly > 0 ? nextBiweekly.toFixed(2) : '';

        setData((prev) => ({
            ...prev,
            installment_amount: nextInstallmentStr,
            end_date: applyAutoEndDateIfNeeded(
                prev.start_date,
                prev.total_amount,
                nextBiweekly,
                payInInstallments,
                endDateManuallyEdited,
                prev.end_date,
            ),
        }));
    };

    const handleBiweeklyInstallmentChange = (value: string) => {
        const biweekly = parseFloat(value);
        setMonthlyPaymentInput(
            Number.isFinite(biweekly) && biweekly > 0
                ? (Math.round(biweekly * 2 * 100) / 100).toFixed(2)
                : '',
        );

        setData((prev) => ({
            ...prev,
            installment_amount: value,
            end_date: applyAutoEndDateIfNeeded(
                prev.start_date,
                prev.total_amount,
                Number.isFinite(biweekly) ? biweekly : 0,
                payInInstallments,
                endDateManuallyEdited,
                prev.end_date,
            ),
        }));
    };

    const handleStartDateChange = (value: string) => {
        setData((prev) => ({
            ...prev,
            start_date: value,
            end_date: applyAutoEndDateIfNeeded(
                value,
                prev.total_amount,
                effectiveBiweeklyQuota,
                payInInstallments,
                endDateManuallyEdited,
                prev.end_date,
            ),
        }));
    };

    const userOptions = useMemo(
        () =>
            users.map((u) => ({
                label: u.employee_code
                    ? `${u.name} (${u.employee_code})`
                    : u.name,
                value: String(u.id),
            })),
        [users],
    );

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        post(storeUserDeduction().url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Deducción registrada correctamente');
                reset();
                setPayInInstallments(false);
                setMonthlyPaymentInput('');
                setEndDateManuallyEdited(false);
            },
            onError: () => {
                toast.error('Por favor revise los campos marcados con error.');
            },
        });
    };

    const confirmDelete = () => {
        if (!deleteTarget) {
            return;
        }

        router.delete(destroyUserDeduction(deleteTarget.id).url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Deducción eliminada');
                setDeleteTarget(null);
            },
            onError: () => {
                toast.error('No se pudo eliminar la deducción');
                setDeleteTarget(null);
            },
        });
    };

    return (
        <>
            <Sheet open={open} onOpenChange={onOpenChange}>
                <SheetContent className="w-full overflow-y-auto p-0 sm:max-w-3xl lg:max-w-4xl">
                    <HeadingSheet
                        title={
                            <div className="flex items-center gap-2">
                                <Coins className="h-5 w-5 text-primary" />
                                <span>Préstamos, Anticipos y Deducciones</span>
                            </div>
                        }
                        description="Registre préstamos o anticipos quincenales. Se descontarán automáticamente en la planilla del período."
                    />

                    <div className="flex flex-col gap-5 p-5">
                        <form
                            onSubmit={submit}
                            noValidate
                            className="space-y-4 rounded-lg border border-border bg-card p-5"
                        >
                            <h3 className="text-sm font-semibold">
                                Nueva Deducción / Anticipo
                            </h3>

                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <div className="grid min-w-0 gap-1.5">
                                    <Label>Colaborador *</Label>
                                    <FormCombobox
                                        options={userOptions}
                                        value={data.user_id}
                                        onChange={(v) => setData('user_id', v)}
                                        placeholder="Colaborador"
                                        className="w-full min-w-0"
                                    />
                                    <InputError message={errors.user_id} />
                                </div>

                                <div className="grid min-w-0 gap-1.5">
                                    <Label>Tipo *</Label>
                                    <Select
                                        value={data.type}
                                        onValueChange={(v) =>
                                            setData(
                                                'type',
                                                v as UserDeductionRecord['type'],
                                            )
                                        }
                                    >
                                        <SelectTrigger className="w-full min-w-0">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="advance">
                                                Anticipo
                                            </SelectItem>
                                            <SelectItem value="loan">
                                                Préstamo
                                            </SelectItem>
                                            <SelectItem value="ihss">
                                                IHSS
                                            </SelectItem>
                                            <SelectItem value="isr">
                                                I.S.R. (SAR)
                                            </SelectItem>
                                            <SelectItem value="rap">
                                                RAP
                                            </SelectItem>
                                            <SelectItem value="other">
                                                Personalizada / Otra
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <InputError message={errors.type} />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <div className="grid min-w-0 gap-1.5">
                                    <Label htmlFor="ded-name">Concepto *</Label>
                                    <Input
                                        id="ded-name"
                                        className="w-full min-w-0"
                                        value={data.name}
                                        onChange={(e) =>
                                            setData('name', e.target.value)
                                        }
                                        placeholder="Ej. Anticipo / Préstamo"
                                    />
                                    <InputError message={errors.name} />
                                </div>

                                <div className="grid min-w-0 gap-1.5">
                                    <Label htmlFor="ded-date">
                                        Fecha del Anticipo/Préstamo *
                                    </Label>
                                    <Input
                                        id="ded-date"
                                        type="date"
                                        className="w-full min-w-0"
                                        value={data.deduction_date}
                                        onChange={(e) =>
                                            setData(
                                                'deduction_date',
                                                e.target.value,
                                            )
                                        }
                                    />
                                    <InputError
                                        message={errors.deduction_date}
                                    />
                                </div>
                            </div>

                            <div
                                className={`grid grid-cols-1 gap-4 ${
                                    data.calculation_type === 'percentage'
                                        ? 'md:grid-cols-3'
                                        : 'md:grid-cols-2'
                                }`}
                            >
                                <div className="grid min-w-0 gap-1.5">
                                    <Label htmlFor="ded-calc-type">
                                        Modo de Cálculo *
                                    </Label>
                                    <Select
                                        value={data.calculation_type}
                                        onValueChange={(v) => {
                                            const nextType = v as
                                                | 'fixed'
                                                | 'percentage';
                                            setData((prev) => ({
                                                ...prev,
                                                calculation_type: nextType,
                                                installment_amount:
                                                    nextType === 'fixed' &&
                                                    !payInInstallments
                                                        ? prev.total_amount
                                                        : prev.installment_amount,
                                            }));
                                        }}
                                    >
                                        <SelectTrigger
                                            id="ded-calc-type"
                                            className="w-full min-w-0"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="fixed">
                                                Valor Fijo (L.)
                                            </SelectItem>
                                            <SelectItem value="percentage">
                                                Porcentaje (%)
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <InputError
                                        message={errors.calculation_type}
                                    />
                                </div>

                                {data.calculation_type === 'percentage' ? (
                                    <>
                                        <div className="grid min-w-0 gap-1.5">
                                            <Label htmlFor="ded-pct">
                                                Porcentaje Quincenal (%) *
                                            </Label>
                                            <Input
                                                id="ded-pct"
                                                type="number"
                                                step="0.01"
                                                min="0.01"
                                                max="100"
                                                className="w-full min-w-0"
                                                value={data.percentage}
                                                onChange={(e) => {
                                                    const val = e.target.value;
                                                    const pct =
                                                        parseFloat(val) || 0;
                                                    const nextQuota =
                                                        selectedBiweeklySalary >
                                                            0 && pct > 0
                                                            ? Math.round(
                                                                  selectedBiweeklySalary *
                                                                      (pct /
                                                                          100) *
                                                                      100,
                                                              ) / 100
                                                            : 0;
                                                    setData((prev) => ({
                                                        ...prev,
                                                        percentage: val,
                                                        end_date:
                                                            applyAutoEndDateIfNeeded(
                                                                prev.start_date,
                                                                prev.total_amount,
                                                                nextQuota,
                                                                payInInstallments,
                                                                endDateManuallyEdited,
                                                                prev.end_date,
                                                            ),
                                                    }));
                                                }}
                                                aria-invalid={
                                                    !!errors.percentage
                                                }
                                                placeholder="Ej. 3.00"
                                            />
                                            {selectedBiweeklySalary > 0 &&
                                                parseFloat(data.percentage) >
                                                    0 && (
                                                    <span className="font-mono text-[11px] text-muted-foreground">
                                                        ≈ L.{' '}
                                                        {(
                                                            (selectedBiweeklySalary *
                                                                (parseFloat(
                                                                    data.percentage,
                                                                ) || 0)) /
                                                            100
                                                        ).toFixed(2)}{' '}
                                                        / quinc.
                                                    </span>
                                                )}
                                            <InputError
                                                message={errors.percentage}
                                            />
                                        </div>

                                        <div className="grid min-w-0 gap-1.5">
                                            <Label htmlFor="ded-total">
                                                {payInInstallments
                                                    ? 'Monto Total / Tope (L.)'
                                                    : 'Tope Total (L. Opcional)'}
                                            </Label>
                                            <Input
                                                id="ded-total"
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                className="w-full min-w-0"
                                                value={data.total_amount}
                                                onChange={(e) =>
                                                    handleTotalAmountChange(
                                                        e.target.value,
                                                    )
                                                }
                                                aria-invalid={
                                                    !!errors.total_amount
                                                }
                                                placeholder="Opcional"
                                            />
                                            <InputError
                                                message={errors.total_amount}
                                            />
                                        </div>
                                    </>
                                ) : (
                                    <div className="grid min-w-0 gap-1.5">
                                        <Label htmlFor="ded-total">
                                            Monto Total (L.) *
                                        </Label>
                                        <Input
                                            id="ded-total"
                                            type="number"
                                            step="0.01"
                                            min="0.01"
                                            className="w-full min-w-0"
                                            value={data.total_amount}
                                            onChange={(e) =>
                                                handleTotalAmountChange(
                                                    e.target.value,
                                                )
                                            }
                                            aria-invalid={!!errors.total_amount}
                                            placeholder="500.00"
                                        />
                                        <InputError
                                            message={errors.total_amount}
                                        />
                                    </div>
                                )}
                            </div>

                            {/* Installment plan toggle */}
                            <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
                                <div className="flex items-center justify-between gap-4">
                                    <div className="space-y-0.5">
                                        <Label
                                            htmlFor="ded-pay-installments"
                                            className="cursor-pointer text-sm font-medium"
                                        >
                                            ¿Se pagará a plazos?
                                        </Label>
                                        <p className="text-xs text-muted-foreground">
                                            {payInInstallments
                                                ? 'Indique el pago mensual o cuota por quincena para proyectar la fecha tentativa de finalización.'
                                                : 'Pago único: se descontará el 100% del monto total en una sola aplicación.'}
                                        </p>
                                    </div>
                                    <Switch
                                        id="ded-pay-installments"
                                        checked={payInInstallments}
                                        onCheckedChange={
                                            handleTogglePayInInstallments
                                        }
                                    />
                                </div>

                                {payInInstallments && (
                                    <div className="space-y-3 border-t border-border pt-3">
                                        {data.calculation_type === 'fixed' ? (
                                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                                <div className="grid min-w-0 gap-1.5">
                                                    <Label htmlFor="ded-monthly-payment">
                                                        Pago Mensual (L.) *
                                                    </Label>
                                                    <Input
                                                        id="ded-monthly-payment"
                                                        type="number"
                                                        step="0.01"
                                                        min="0.01"
                                                        className="w-full min-w-0"
                                                        value={
                                                            monthlyPaymentInput
                                                        }
                                                        onChange={(e) =>
                                                            handleMonthlyPaymentChange(
                                                                e.target.value,
                                                            )
                                                        }
                                                        placeholder="Ej. 1000.00"
                                                    />
                                                    <span className="text-[11px] text-muted-foreground">
                                                        Equivale a 2 cuotas
                                                        quincenales por mes.
                                                    </span>
                                                </div>

                                                <div className="grid min-w-0 gap-1.5">
                                                    <Label htmlFor="ded-installment">
                                                        Cuota Quincenal
                                                        (Planilla) (L.) *
                                                    </Label>
                                                    <Input
                                                        id="ded-installment"
                                                        type="number"
                                                        step="0.01"
                                                        min="0.01"
                                                        className="w-full min-w-0"
                                                        value={
                                                            data.installment_amount
                                                        }
                                                        onChange={(e) =>
                                                            handleBiweeklyInstallmentChange(
                                                                e.target.value,
                                                            )
                                                        }
                                                        aria-invalid={
                                                            !!errors.installment_amount
                                                        }
                                                        placeholder="Ej. 500.00"
                                                    />
                                                    <InputError
                                                        message={
                                                            errors.installment_amount
                                                        }
                                                    />
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                                <div className="rounded-md border bg-background px-3 py-2 text-xs">
                                                    <span className="text-muted-foreground">
                                                        Cuota Quincenal Est.
                                                    </span>
                                                    <p className="font-mono text-sm font-semibold">
                                                        L.{' '}
                                                        {effectiveBiweeklyQuota.toFixed(
                                                            2,
                                                        )}
                                                    </p>
                                                </div>
                                                <div className="rounded-md border bg-background px-3 py-2 text-xs">
                                                    <span className="text-muted-foreground">
                                                        Pago Mensual Est.
                                                    </span>
                                                    <p className="font-mono text-sm font-semibold">
                                                        L.{' '}
                                                        {(
                                                            effectiveBiweeklyQuota *
                                                            2
                                                        ).toFixed(2)}
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                        {installmentProjection ? (
                                            <div className="flex flex-col gap-2 rounded-md border border-primary/20 bg-primary/5 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                                                <div className="flex items-start gap-2.5">
                                                    <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                                                    <div className="space-y-0.5">
                                                        <p className="font-semibold text-foreground">
                                                            Fecha tentativa de
                                                            finalización:{' '}
                                                            <span className="font-mono text-primary">
                                                                {
                                                                    installmentProjection.tentativeEndDateFormatted
                                                                }
                                                            </span>
                                                        </p>
                                                        <p className="text-muted-foreground">
                                                            {
                                                                installmentProjection.quincenas
                                                            }{' '}
                                                            quincena(s) (~
                                                            {
                                                                installmentProjection.months
                                                            }{' '}
                                                            meses) · Pago
                                                            mensual: L.{' '}
                                                            {installmentProjection.monthlyAmount.toLocaleString(
                                                                'es-HN',
                                                                {
                                                                    minimumFractionDigits: 2,
                                                                    maximumFractionDigits: 2,
                                                                },
                                                            )}
                                                            {installmentProjection.finalInstallmentAmount !==
                                                            installmentProjection.biweeklyAmount
                                                                ? ` · Última cuota: L. ${installmentProjection.finalInstallmentAmount.toFixed(2)}`
                                                                : ''}
                                                        </p>
                                                    </div>
                                                </div>
                                                {endDateManuallyEdited &&
                                                    data.end_date !==
                                                        installmentProjection.tentativeEndDate && (
                                                        <Button
                                                            type="button"
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-7 shrink-0 text-[11px]"
                                                            onClick={() => {
                                                                setEndDateManuallyEdited(
                                                                    false,
                                                                );
                                                                setData(
                                                                    'end_date',
                                                                    installmentProjection.tentativeEndDate,
                                                                );
                                                            }}
                                                        >
                                                            Aplicar fecha
                                                            tentativa
                                                        </Button>
                                                    )}
                                            </div>
                                        ) : (
                                            <p className="text-xs text-muted-foreground italic">
                                                Ingrese el monto total y el pago
                                                mensual o cuota para calcular la
                                                fecha tentativa de finalización.
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <div className="grid min-w-0 gap-1.5">
                                    <Label htmlFor="ded-start">
                                        Vigente Desde *
                                    </Label>
                                    <Input
                                        id="ded-start"
                                        type="date"
                                        className="w-full min-w-0"
                                        value={data.start_date}
                                        onChange={(e) =>
                                            handleStartDateChange(
                                                e.target.value,
                                            )
                                        }
                                    />
                                    <InputError message={errors.start_date} />
                                </div>

                                <div className="grid min-w-0 gap-1.5">
                                    <Label htmlFor="ded-end">
                                        {payInInstallments
                                            ? 'Vigente Hasta (Tentativa / Opcional)'
                                            : 'Vigente Hasta (Opcional)'}
                                    </Label>
                                    <Input
                                        id="ded-end"
                                        type="date"
                                        className="w-full min-w-0"
                                        value={data.end_date}
                                        onChange={(e) => {
                                            setEndDateManuallyEdited(true);
                                            setData('end_date', e.target.value);
                                        }}
                                    />
                                    <InputError message={errors.end_date} />
                                </div>
                            </div>

                            <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2">
                                <Label
                                    htmlFor="ded-recurring"
                                    className="cursor-pointer text-xs"
                                >
                                    Deducción recurrente indefinida (sin saldo
                                    decreciente)
                                </Label>
                                <Switch
                                    id="ded-recurring"
                                    checked={data.is_recurring}
                                    onCheckedChange={(v) => {
                                        if (v) {
                                            setPayInInstallments(false);
                                            setMonthlyPaymentInput('');
                                            setEndDateManuallyEdited(false);
                                        }

                                        setData('is_recurring', v);
                                    }}
                                />
                            </div>

                            <div className="flex justify-end">
                                <Button type="submit" disabled={processing}>
                                    {processing ? (
                                        <Spinner className="mr-2" />
                                    ) : (
                                        <Plus className="mr-2 h-4 w-4" />
                                    )}
                                    Agregar Deducción
                                </Button>
                            </div>
                        </form>

                        <Separator />

                        <div className="space-y-2">
                            <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                                Deducciones Registradas ({deductions.length})
                            </h3>
                            {deductions.length === 0 ? (
                                <p className="py-6 text-center text-xs text-muted-foreground">
                                    No hay préstamos ni anticipos registrados.
                                </p>
                            ) : (
                                <div className="space-y-2">
                                    {deductions.map((ded) => (
                                        <div
                                            key={ded.id}
                                            className="flex items-center justify-between gap-3 rounded-md border bg-card p-3 text-xs"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2">
                                                    <span className="truncate font-semibold text-foreground">
                                                        {ded.user?.name}
                                                    </span>
                                                    <Badge
                                                        variant="secondary"
                                                        className="rounded-full text-[10px]"
                                                    >
                                                        {ded.type === 'advance'
                                                            ? 'Anticipo'
                                                            : ded.type ===
                                                                'loan'
                                                              ? 'Préstamo'
                                                              : ded.type ===
                                                                  'ihss'
                                                                ? 'IHSS'
                                                                : ded.type ===
                                                                    'isr'
                                                                  ? 'I.S.R.'
                                                                  : ded.type ===
                                                                      'rap'
                                                                    ? 'RAP'
                                                                    : 'Personalizada'}
                                                    </Badge>
                                                    <Badge
                                                        variant="outline"
                                                        className="rounded-full text-[10px]"
                                                    >
                                                        {ded.status}
                                                    </Badge>
                                                </div>
                                                <p className="mt-0.5 text-muted-foreground">
                                                    {ded.name}
                                                    {ded.deduction_date
                                                        ? ` · Fecha: ${ded.deduction_date.slice(0, 10)}`
                                                        : ''}
                                                    {ded.end_date
                                                        ? ` · Fin est.: ${ded.end_date.slice(0, 10)}`
                                                        : ''}
                                                </p>
                                                <p className="mt-0.5 font-mono text-[11px] text-foreground">
                                                    {ded.calculation_type ===
                                                        'percentage' &&
                                                    ded.percentage
                                                        ? (() => {
                                                              const pctVal =
                                                                  parseFloat(
                                                                      ded.percentage,
                                                                  );
                                                              const monthlySal =
                                                                  ded.user
                                                                      ?.monthly_salary
                                                                      ? parseFloat(
                                                                            String(
                                                                                ded
                                                                                    .user
                                                                                    .monthly_salary,
                                                                            ),
                                                                        )
                                                                      : 0;
                                                              const est =
                                                                  ((monthlySal /
                                                                      2) *
                                                                      pctVal) /
                                                                  100;

                                                              return `Cuota: ${pctVal.toFixed(2)}%${monthlySal > 0 ? ` (≈ L. ${est.toFixed(2)} / quinc. · ≈ L. ${(est * 2).toFixed(2)} / mes)` : ''}`;
                                                          })()
                                                        : (() => {
                                                              const quota =
                                                                  parseFloat(
                                                                      ded.installment_amount,
                                                                  ) || 0;
                                                              const total =
                                                                  parseFloat(
                                                                      ded.total_amount,
                                                                  ) || 0;
                                                              const remaining =
                                                                  parseFloat(
                                                                      ded.remaining_amount,
                                                                  ) || 0;
                                                              const isInstallmentPlan =
                                                                  !ded.is_recurring &&
                                                                  total >
                                                                      quota &&
                                                                  quota > 0;

                                                              return isInstallmentPlan
                                                                  ? `Mensual: L. ${(quota * 2).toFixed(2)} · Quincenal: L. ${quota.toFixed(2)} · Restante: L. ${remaining.toFixed(2)} / L. ${total.toFixed(2)}`
                                                                  : `Monto: L. ${quota.toFixed(2)} · Restante: L. ${remaining.toFixed(2)}`;
                                                          })()}
                                                </p>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-1">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-8 w-8"
                                                    title="Ver estado de pago"
                                                    onClick={() => {
                                                        setSelectedDeductionId(
                                                            ded.id,
                                                        );
                                                        setIsLoanDetailOpen(
                                                            true,
                                                        );
                                                    }}
                                                >
                                                    <Eye className="h-4 w-4 text-muted-foreground hover:text-foreground" />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                                    onClick={() =>
                                                        setDeleteTarget(ded)
                                                    }
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </SheetContent>
            </Sheet>

            <AlertDialog
                open={!!deleteTarget}
                onOpenChange={(v) => !v && setDeleteTarget(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Eliminar esta deducción?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se eliminará <strong>{deleteTarget?.name}</strong>{' '}
                            de <strong>{deleteTarget?.user?.name}</strong>.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmDelete}
                            className="bg-destructive text-white hover:bg-destructive/90"
                        >
                            Eliminar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
            <LoanDetailSheet
                open={isLoanDetailOpen}
                onOpenChange={setIsLoanDetailOpen}
                deductionId={selectedDeductionId}
                canManage={true}
                onUpdated={() => router.reload()}
            />
        </>
    );
}
