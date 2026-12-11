import { useForm } from '@inertiajs/react';
import { HelpCircle, Plus, Trash2 } from 'lucide-react';
import type { FormEventHandler } from 'react';
import { useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import {
    store as storeUser,
    update as updateUser,
} from '@/actions/App/Http/Controllers/UserController';
import { FormCombobox } from '@/components/form-combobox';
import InputError from '@/components/input-error';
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
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';

export type ProfileDeductionType = 'ihss' | 'isr' | 'rap' | 'other';
export type DeductionCalculationType = 'fixed' | 'percentage';

export interface UserProfileDeduction {
    id?: number;
    preset_id?: number | string | null;
    type: ProfileDeductionType;
    name: string;
    calculation_type?: DeductionCalculationType;
    percentage?: string | number | null;
    installment_amount: string | number;
    status: 'active' | 'paused';
}

export interface PayrollUser {
    id?: number;
    name: string;
    email: string;
    employee_code?: string | null;
    role_id?: number;
    password?: string;
    password_confirmation?: string;
    signature_subtext?: string | null;
    receives_payroll?: boolean;
    commission_exempt?: boolean;
    monthly_salary?: string | number | null;
    hourly_rate?: string | number | null;
    bank_id?: number | null;
    bank_account_number?: string | null;
    bank_account_type?: string | null;
    bank?: { id: number; name: string } | null;
    profile_deductions?: UserProfileDeduction[];
}

export interface BankOption {
    id: number;
    name: string;
}

export interface DeductionPresetOption {
    id: number;
    type: ProfileDeductionType;
    name: string;
    calculation_type?: DeductionCalculationType;
    default_amount: string;
    percentage?: string | null;
}

interface UserFormProps {
    user?: PayrollUser;
    roles: Array<{ id: number; name: string; slug: string }>;
    banks: BankOption[];
    deductionPresets?: DeductionPresetOption[];
    recommendedEmployeeCode?: string;
    monthlyHoursDivisor?: number;
    canViewSalaries?: boolean;
    onSuccess: () => void;
}

interface FormDeductionRow {
    id?: number;
    preset_id: string;
    name: string;
    calculation_type: DeductionCalculationType;
    installment_amount: string;
    percentage: string;
    status: 'active' | 'paused';
}

function mapProfileDeductions(
    items?: UserProfileDeduction[],
): FormDeductionRow[] {
    if (!items || items.length === 0) {
        return [];
    }

    return items.map((item) => ({
        id: item.id,
        preset_id: item.preset_id ? String(item.preset_id) : '',
        name: item.name,
        calculation_type:
            item.calculation_type === 'percentage' ? 'percentage' : 'fixed',
        installment_amount: String(item.installment_amount ?? '0'),
        percentage:
            item.percentage !== null && item.percentage !== undefined
                ? String(parseFloat(String(item.percentage)))
                : '',
        status: item.status === 'paused' ? 'paused' : 'active',
    }));
}

function formatPresetOptionLabel(preset: DeductionPresetOption): string {
    return preset.name;
}

export default function UserForm({
    user,
    roles,
    banks,
    deductionPresets = [],
    recommendedEmployeeCode,
    monthlyHoursDivisor = 240,
    canViewSalaries = false,
    onSuccess,
}: UserFormProps) {
    const { data, setData, post, put, transform, processing, errors, reset } =
        useForm({
            name: user?.name || '',
            email: user?.email || '',
            employee_code: user?.employee_code || '',
            role_id: user?.role_id?.toString() || '',
            signature_subtext: user?.signature_subtext || '',
            receives_payroll: user ? Boolean(user.receives_payroll) : true,
            commission_exempt: Boolean(user?.commission_exempt),
            monthly_salary:
                user?.monthly_salary !== null &&
                user?.monthly_salary !== undefined
                    ? String(user.monthly_salary)
                    : '',
            hourly_rate:
                user?.hourly_rate !== null && user?.hourly_rate !== undefined
                    ? String(user.hourly_rate)
                    : '',
            bank_id: user?.bank_id ? String(user.bank_id) : '',
            bank_account_type: user?.bank_account_type || '',
            bank_account_number: user?.bank_account_number || '',
            deductions: mapProfileDeductions(user?.profile_deductions),
            password: '',
            password_confirmation: '',
        });

    useEffect(() => {
        if (user) {
            setData({
                name: user.name,
                email: user.email,
                employee_code: user.employee_code || '',
                role_id: user.role_id?.toString() || '',
                signature_subtext: user.signature_subtext || '',
                receives_payroll: Boolean(user.receives_payroll),
                commission_exempt: Boolean(user.commission_exempt),
                monthly_salary:
                    user.monthly_salary !== null &&
                    user.monthly_salary !== undefined
                        ? String(user.monthly_salary)
                        : '',
                hourly_rate:
                    user.hourly_rate !== null && user.hourly_rate !== undefined
                        ? String(user.hourly_rate)
                        : '',
                bank_id: user.bank_id ? String(user.bank_id) : '',
                bank_account_type: user.bank_account_type || '',
                bank_account_number: user.bank_account_number || '',
                deductions: mapProfileDeductions(user.profile_deductions),
                password: '',
                password_confirmation: '',
            });
        } else {
            reset();
            setData('receives_payroll', true);
            setData('commission_exempt', false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user]);

    const bankOptions = useMemo(
        () => [
            { label: 'Sin banco asignado', value: '' },
            ...banks.map((bank) => ({
                label: bank.name,
                value: String(bank.id),
            })),
        ],
        [banks],
    );

    const monthlyVal = parseFloat(data.monthly_salary) || 0;
    const biweeklyPreview = monthlyVal > 0 ? monthlyVal / 2 : 0;
    const hourlyPreview =
        parseFloat(data.hourly_rate) ||
        (monthlyVal > 0 ? monthlyVal / monthlyHoursDivisor : 0);

    const addDeductionRow = (presetId?: string) => {
        if (presetId) {
            const preset = deductionPresets.find(
                (p) => String(p.id) === presetId,
            );

            if (preset) {
                const calcType: DeductionCalculationType =
                    preset.calculation_type === 'percentage'
                        ? 'percentage'
                        : 'fixed';

                setData('deductions', [
                    ...data.deductions,
                    {
                        preset_id: String(preset.id),
                        name: preset.name,
                        calculation_type: calcType,
                        installment_amount:
                            calcType === 'fixed'
                                ? String(preset.default_amount ?? '')
                                : '',
                        percentage:
                            calcType === 'percentage' && preset.percentage
                                ? String(parseFloat(preset.percentage))
                                : '',
                        status: 'active',
                    },
                ]);

                return;
            }
        }

        setData('deductions', [
            ...data.deductions,
            {
                preset_id: '',
                name: '',
                calculation_type: 'fixed',
                installment_amount: '',
                percentage: '',
                status: 'active',
            },
        ]);
    };

    const updateDeductionRow = (
        index: number,
        patch: Partial<FormDeductionRow>,
    ) => {
        setData(
            'deductions',
            data.deductions.map((row, idx) =>
                idx === index ? { ...row, ...patch } : row,
            ),
        );
    };

    const removeDeductionRow = (index: number) => {
        setData(
            'deductions',
            data.deductions.filter((_, idx) => idx !== index),
        );
    };

    const handleRowPresetChange = (index: number, presetVal: string) => {
        const row = data.deductions[index];
        const preset = deductionPresets.find((p) => String(p.id) === presetVal);

        if (!preset || !row) {
            return;
        }

        const patch: Partial<FormDeductionRow> = {
            preset_id: String(preset.id),
        };

        if (row.name.trim() === '') {
            patch.name = preset.name;
        }

        if (
            row.installment_amount.trim() === '' &&
            row.percentage.trim() === ''
        ) {
            const calcType: DeductionCalculationType =
                preset.calculation_type === 'percentage'
                    ? 'percentage'
                    : 'fixed';
            patch.calculation_type = calcType;
            patch.installment_amount =
                calcType === 'fixed' ? String(preset.default_amount ?? '') : '';
            patch.percentage =
                calcType === 'percentage' && preset.percentage
                    ? String(parseFloat(preset.percentage))
                    : '';
        }

        updateDeductionRow(index, patch);
    };

    const handleRowCalculationTypeChange = (
        index: number,
        calcType: DeductionCalculationType,
    ) => {
        const row = data.deductions[index];
        const preset = deductionPresets.find(
            (p) => String(p.id) === row?.preset_id,
        );

        if (calcType === 'percentage') {
            updateDeductionRow(index, {
                calculation_type: 'percentage',
                installment_amount: '',
                percentage:
                    row?.percentage ||
                    (preset?.percentage
                        ? String(parseFloat(preset.percentage))
                        : ''),
            });
        } else {
            updateDeductionRow(index, {
                calculation_type: 'fixed',
                percentage: '',
                installment_amount:
                    row?.installment_amount ||
                    (preset?.default_amount &&
                    parseFloat(preset.default_amount) > 0
                        ? String(preset.default_amount)
                        : ''),
            });
        }
    };

    const totalDeductionsPreview = useMemo(
        () =>
            data.deductions.reduce((sum, row) => {
                if (row.status !== 'active') {
                    return sum;
                }

                if (row.calculation_type === 'percentage') {
                    const pct = parseFloat(row.percentage) || 0;

                    return sum + (biweeklyPreview * pct) / 100;
                }

                return sum + (parseFloat(row.installment_amount) || 0);
            }, 0),
        [data.deductions, biweeklyPreview],
    );

    const transformPayload = () =>
        data.deductions.map((d) => ({
            ...(d.id ? { id: d.id } : {}),
            preset_id: d.preset_id ? Number(d.preset_id) : null,
            name: d.name,
            calculation_type: d.calculation_type,
            installment_amount:
                d.calculation_type === 'fixed' ? d.installment_amount : null,
            percentage:
                d.calculation_type === 'percentage' ? d.percentage : null,
            status: d.status,
        }));

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        const options = {
            onSuccess: () => {
                toast.success(
                    user?.id
                        ? 'Usuario actualizado correctamente'
                        : 'Usuario creado correctamente',
                );
                onSuccess();

                if (user?.id) {
                    reset('password', 'password_confirmation');
                } else {
                    reset();
                }
            },
            onError: () => {
                toast.error('Por favor revise los campos marcados con error.');
            },
        };

        const buildSubmitPayload = (currentData: any) => {
            if (!canViewSalaries) {
                const {
                    receives_payroll: _rp,
                    monthly_salary: _ms,
                    hourly_rate: _hr,
                    deductions: _ded,
                    ...safeData
                } = currentData;

                void _rp;
                void _ms;
                void _hr;
                void _ded;

                return safeData;
            }

            return {
                ...currentData,
                deductions: transformPayload(),
            };
        };

        transform(buildSubmitPayload);

        if (user?.id) {
            put(updateUser(user.id).url, options);
        } else {
            post(storeUser().url, options);
        }
    };

    const errorBag = errors as Record<string, string | undefined>;

    return (
        <form onSubmit={submit} noValidate className="space-y-4 px-5 py-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="min-w-0 space-y-2">
                    <Label htmlFor="name">Nombre Completo *</Label>
                    <Input
                        id="name"
                        value={data.name}
                        onChange={(e) => setData('name', e.target.value)}
                        aria-invalid={!!errors.name}
                        placeholder="Ej. Juan Pérez"
                        className="w-full min-w-0"
                    />
                    <InputError message={errors.name} />
                </div>

                <div className="min-w-0 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="employee_code">
                            Código de Empleado
                        </Label>
                        {recommendedEmployeeCode && (
                            <button
                                type="button"
                                onClick={() =>
                                    setData(
                                        'employee_code',
                                        recommendedEmployeeCode,
                                    )
                                }
                                className="text-[11px] font-medium text-primary hover:underline"
                                title="Aplicar siguiente código correlativo disponible"
                            >
                                Recomendado:{' '}
                                <span className="font-mono font-semibold">
                                    {recommendedEmployeeCode}
                                </span>
                            </button>
                        )}
                    </div>
                    <Input
                        id="employee_code"
                        value={data.employee_code}
                        onChange={(e) =>
                            setData('employee_code', e.target.value)
                        }
                        aria-invalid={!!errors.employee_code}
                        placeholder={`Ej. ${recommendedEmployeeCode || '0001'}`}
                        className="w-full min-w-0 font-mono"
                    />
                    <InputError message={errors.employee_code} />
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="min-w-0 space-y-2">
                    <Label htmlFor="email">Correo Electrónico *</Label>
                    <Input
                        id="email"
                        type="email"
                        value={data.email}
                        onChange={(e) => setData('email', e.target.value)}
                        aria-invalid={!!errors.email}
                        placeholder="juan.perez@ejemplo.com"
                        className="w-full min-w-0"
                    />
                    <InputError message={errors.email} />
                </div>

                <div className="min-w-0 space-y-2">
                    <Label htmlFor="role_id">Rol del Usuario</Label>
                    <Select
                        value={data.role_id}
                        onValueChange={(value) => setData('role_id', value)}
                    >
                        <SelectTrigger
                            id="role_id"
                            className="w-full min-w-0 [&>span]:truncate"
                        >
                            <SelectValue placeholder="Seleccione un rol" />
                        </SelectTrigger>
                        <SelectContent>
                            {roles.map((role) => (
                                <SelectItem
                                    key={role.id}
                                    value={role.id.toString()}
                                >
                                    {role.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <InputError message={errors.role_id} />
                </div>
            </div>

            <Separator />

            {/* Sección de Planilla, Deducciones Dinámicas y Cuenta Bancaria */}
            <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex items-center justify-between gap-4">
                    <div>
                        <h3 className="text-sm font-semibold text-foreground">
                            {canViewSalaries
                                ? 'Planilla, Deducciones y Cuenta Bancaria'
                                : 'Comisiones y Cuenta Bancaria'}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            {canViewSalaries
                                ? 'Configure salario, deducciones quincenales y cuenta para depósito.'
                                : 'Configure exención de comisiones y cuenta bancaria para depósito.'}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <div className="flex items-center gap-2">
                                    <Label
                                        htmlFor="commission_exempt"
                                        className="flex cursor-pointer items-center gap-1 text-xs font-medium"
                                    >
                                        Exento de Comisiones
                                        <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" />
                                    </Label>
                                    <Switch
                                        id="commission_exempt"
                                        checked={data.commission_exempt}
                                        onCheckedChange={(checked) =>
                                            setData(
                                                'commission_exempt',
                                                checked,
                                            )
                                        }
                                    />
                                </div>
                            </TooltipTrigger>
                            <TooltipContent
                                side="left"
                                className="z-[110] max-w-xs space-y-1 p-2.5 text-xs"
                            >
                                <p>
                                    <strong>Activado:</strong> el colaborador no
                                    genera porcentaje ni honorario al finalizar
                                    muestras (ej. patólogos con salario sin
                                    comisión).
                                </p>
                            </TooltipContent>
                        </Tooltip>

                        {canViewSalaries && (
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <div className="flex items-center gap-2">
                                        <Label
                                            htmlFor="receives_payroll"
                                            className="flex cursor-pointer items-center gap-1 text-xs font-medium"
                                        >
                                            Aplica a Planilla
                                            <HelpCircle className="h-3.5 w-3.5 text-muted-foreground" />
                                        </Label>
                                        <Switch
                                            id="receives_payroll"
                                            checked={data.receives_payroll}
                                            onCheckedChange={(checked) =>
                                                setData(
                                                    'receives_payroll',
                                                    checked,
                                                )
                                            }
                                        />
                                    </div>
                                </TooltipTrigger>
                                <TooltipContent
                                    side="left"
                                    className="z-[110] max-w-xs space-y-1 p-2.5 text-xs"
                                >
                                    <p>
                                        <strong>Activado:</strong> el
                                        colaborador recibe salario fijo
                                        quincenal (el campo Salario Mensual es
                                        obligatorio) y se incluye en los
                                        cálculos de planilla.
                                    </p>
                                    <p>
                                        <strong>Desactivado:</strong> el salario
                                        mensual es opcional; se utiliza para
                                        usuarios externos o quienes cobran
                                        únicamente por comisiones u honorarios.
                                    </p>
                                </TooltipContent>
                            </Tooltip>
                        )}
                    </div>
                </div>

                {canViewSalaries && (
                    <>
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                            <div className="min-w-0 space-y-2">
                                <Label htmlFor="monthly_salary">
                                    Salario Mensual (L.){' '}
                                    {data.receives_payroll ? '*' : ''}
                                </Label>
                                <Input
                                    id="monthly_salary"
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={data.monthly_salary}
                                    onChange={(e) =>
                                        setData(
                                            'monthly_salary',
                                            e.target.value,
                                        )
                                    }
                                    aria-invalid={!!errors.monthly_salary}
                                    placeholder="Ej. 15000.00"
                                    className="w-full min-w-0"
                                />
                                {monthlyVal > 0 && (
                                    <p className="text-[11px] text-muted-foreground">
                                        Quincenal:{' '}
                                        <strong className="font-mono text-foreground">
                                            L. {biweeklyPreview.toFixed(2)}
                                        </strong>{' '}
                                        · Hora:{' '}
                                        <strong className="font-mono text-foreground">
                                            L. {hourlyPreview.toFixed(2)}
                                        </strong>
                                    </p>
                                )}
                                <InputError message={errors.monthly_salary} />
                            </div>

                            <div className="min-w-0 space-y-2">
                                <Label htmlFor="hourly_rate">
                                    Tarifa por Hora Manual (Opcional)
                                </Label>
                                <Input
                                    id="hourly_rate"
                                    type="number"
                                    step="0.0001"
                                    min="0"
                                    value={data.hourly_rate}
                                    onChange={(e) =>
                                        setData('hourly_rate', e.target.value)
                                    }
                                    aria-invalid={!!errors.hourly_rate}
                                    placeholder={`Auto (÷ ${monthlyHoursDivisor}h)`}
                                    className="w-full min-w-0"
                                />
                                <InputError message={errors.hourly_rate} />
                            </div>
                        </div>

                        <Separator />

                        {/* Lista dinámica de deducciones */}
                        <div className="space-y-3">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Label className="text-sm font-semibold">
                                            Deducciones Quincenales (
                                            {data.deductions.length})
                                        </Label>
                                        {data.deductions.length > 0 && (
                                            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-foreground">
                                                Total est.: L.{' '}
                                                {totalDeductionsPreview.toFixed(
                                                    2,
                                                )}{' '}
                                                / quinc.
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-muted-foreground">
                                        Asigne deducciones por valor fijo (L.) o
                                        porcentaje (%) del salario quincenal.
                                    </p>
                                </div>

                                <div className="flex items-center gap-2">
                                    {deductionPresets.length > 0 && (
                                        <Select
                                            value=""
                                            onValueChange={(val) => {
                                                if (val) {
                                                    addDeductionRow(val);
                                                }
                                            }}
                                        >
                                            <SelectTrigger className="h-9 w-full min-w-0 bg-card text-xs sm:w-[220px] [&>span]:truncate">
                                                <SelectValue placeholder="Agregar tipo de deducción..." />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {deductionPresets.map(
                                                    (preset) => (
                                                        <SelectItem
                                                            key={preset.id}
                                                            value={String(
                                                                preset.id,
                                                            )}
                                                        >
                                                            +{' '}
                                                            {formatPresetOptionLabel(
                                                                preset,
                                                            )}
                                                        </SelectItem>
                                                    ),
                                                )}
                                            </SelectContent>
                                        </Select>
                                    )}
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-9"
                                        onClick={() => addDeductionRow()}
                                    >
                                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                                        Agregar
                                    </Button>
                                </div>
                            </div>

                            {data.deductions.length === 0 ? (
                                <div className="rounded-md border border-dashed border-border bg-card/50 py-4 text-center text-xs text-muted-foreground">
                                    Sin deducciones fijas o porcentuales
                                    asignadas.
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <div className="hidden text-[11px] font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_72px] md:gap-2 md:px-2.5">
                                        <span>Tipo de Deducción *</span>
                                        <span>Nombre / Concepto *</span>
                                        <span>Cálculo *</span>
                                        <span>Valor Quincenal *</span>
                                        <span className="text-right">
                                            Acciones
                                        </span>
                                    </div>

                                    {data.deductions.map((row, idx) => {
                                        const pctNumber =
                                            parseFloat(row.percentage) || 0;
                                        const pctQuincenalAmount =
                                            (biweeklyPreview * pctNumber) / 100;

                                        return (
                                            <div
                                                key={`${row.id || 'new'}-${idx}`}
                                                className="grid grid-cols-1 items-start gap-2 rounded-md border border-border bg-card p-2.5 sm:grid-cols-2 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_72px]"
                                            >
                                                <div className="grid min-w-0 gap-1">
                                                    <Label className="text-[11px] text-muted-foreground md:hidden">
                                                        Tipo de Deducción *
                                                    </Label>
                                                    <Select
                                                        value={row.preset_id}
                                                        onValueChange={(val) =>
                                                            handleRowPresetChange(
                                                                idx,
                                                                val,
                                                            )
                                                        }
                                                    >
                                                        <SelectTrigger
                                                            className="h-9 w-full min-w-0 text-xs [&>span]:truncate"
                                                            aria-invalid={
                                                                !!errorBag[
                                                                    `deductions.${idx}.preset_id`
                                                                ]
                                                            }
                                                        >
                                                            <SelectValue placeholder="Seleccionar tipo..." />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {deductionPresets.map(
                                                                (preset) => (
                                                                    <SelectItem
                                                                        key={
                                                                            preset.id
                                                                        }
                                                                        value={String(
                                                                            preset.id,
                                                                        )}
                                                                    >
                                                                        {formatPresetOptionLabel(
                                                                            preset,
                                                                        )}
                                                                    </SelectItem>
                                                                ),
                                                            )}
                                                        </SelectContent>
                                                    </Select>
                                                    <InputError
                                                        message={
                                                            errorBag[
                                                                `deductions.${idx}.preset_id`
                                                            ]
                                                        }
                                                    />
                                                </div>

                                                <div className="grid min-w-0 gap-1">
                                                    <Label className="text-[11px] text-muted-foreground md:hidden">
                                                        Nombre / Concepto *
                                                    </Label>
                                                    <Input
                                                        value={row.name}
                                                        onChange={(e) =>
                                                            updateDeductionRow(
                                                                idx,
                                                                {
                                                                    name: e
                                                                        .target
                                                                        .value,
                                                                },
                                                            )
                                                        }
                                                        aria-invalid={
                                                            !!errorBag[
                                                                `deductions.${idx}.name`
                                                            ]
                                                        }
                                                        placeholder="Ej. IHSS, RAP, Seguro..."
                                                        className="h-9 w-full min-w-0 text-xs"
                                                    />
                                                    <InputError
                                                        message={
                                                            errorBag[
                                                                `deductions.${idx}.name`
                                                            ]
                                                        }
                                                    />
                                                </div>

                                                <div className="grid min-w-0 gap-1">
                                                    <Label className="text-[11px] text-muted-foreground md:hidden">
                                                        Cálculo *
                                                    </Label>
                                                    <Select
                                                        value={
                                                            row.calculation_type
                                                        }
                                                        onValueChange={(val) =>
                                                            handleRowCalculationTypeChange(
                                                                idx,
                                                                val as DeductionCalculationType,
                                                            )
                                                        }
                                                    >
                                                        <SelectTrigger
                                                            className="h-9 w-full min-w-0 text-xs [&>span]:truncate"
                                                            aria-invalid={
                                                                !!errorBag[
                                                                    `deductions.${idx}.calculation_type`
                                                                ]
                                                            }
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
                                                        message={
                                                            errorBag[
                                                                `deductions.${idx}.calculation_type`
                                                            ]
                                                        }
                                                    />
                                                </div>

                                                <div className="grid min-w-0 gap-1">
                                                    <Label className="text-[11px] text-muted-foreground md:hidden">
                                                        {row.calculation_type ===
                                                        'percentage'
                                                            ? 'Porcentaje (%) *'
                                                            : 'Monto Quincenal (L.) *'}
                                                    </Label>
                                                    {row.calculation_type ===
                                                    'percentage' ? (
                                                        <>
                                                            <div className="relative w-full min-w-0">
                                                                <Input
                                                                    type="number"
                                                                    step="0.01"
                                                                    min="0.01"
                                                                    max="100"
                                                                    value={
                                                                        row.percentage
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        updateDeductionRow(
                                                                            idx,
                                                                            {
                                                                                percentage:
                                                                                    e
                                                                                        .target
                                                                                        .value,
                                                                            },
                                                                        )
                                                                    }
                                                                    aria-invalid={
                                                                        !!errorBag[
                                                                            `deductions.${idx}.percentage`
                                                                        ]
                                                                    }
                                                                    placeholder="Ej. 3.00"
                                                                    className="h-9 w-full min-w-0 pr-7 font-mono text-xs"
                                                                />
                                                                <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-mono text-xs text-muted-foreground">
                                                                    %
                                                                </span>
                                                            </div>
                                                            {biweeklyPreview >
                                                                0 &&
                                                                pctNumber >
                                                                    0 && (
                                                                    <span className="font-mono text-[10px] text-muted-foreground">
                                                                        = L.{' '}
                                                                        {pctQuincenalAmount.toFixed(
                                                                            2,
                                                                        )}{' '}
                                                                        / quinc.
                                                                    </span>
                                                                )}
                                                            <InputError
                                                                message={
                                                                    errorBag[
                                                                        `deductions.${idx}.percentage`
                                                                    ]
                                                                }
                                                            />
                                                        </>
                                                    ) : (
                                                        <>
                                                            <div className="relative w-full min-w-0">
                                                                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-xs text-muted-foreground">
                                                                    L.
                                                                </span>
                                                                <Input
                                                                    type="number"
                                                                    step="0.01"
                                                                    min="0.01"
                                                                    value={
                                                                        row.installment_amount
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        updateDeductionRow(
                                                                            idx,
                                                                            {
                                                                                installment_amount:
                                                                                    e
                                                                                        .target
                                                                                        .value,
                                                                            },
                                                                        )
                                                                    }
                                                                    aria-invalid={
                                                                        !!errorBag[
                                                                            `deductions.${idx}.installment_amount`
                                                                        ]
                                                                    }
                                                                    placeholder="Ej. 595.16"
                                                                    className="h-9 w-full min-w-0 pl-7 font-mono text-xs"
                                                                />
                                                            </div>
                                                            <InputError
                                                                message={
                                                                    errorBag[
                                                                        `deductions.${idx}.installment_amount`
                                                                    ]
                                                                }
                                                            />
                                                        </>
                                                    )}
                                                </div>

                                                <div className="flex h-9 shrink-0 items-center justify-end gap-1.5 sm:col-span-2 md:col-span-1">
                                                    <Switch
                                                        checked={
                                                            row.status ===
                                                            'active'
                                                        }
                                                        onCheckedChange={(
                                                            checked,
                                                        ) =>
                                                            updateDeductionRow(
                                                                idx,
                                                                {
                                                                    status: checked
                                                                        ? 'active'
                                                                        : 'paused',
                                                                },
                                                            )
                                                        }
                                                        title={
                                                            row.status ===
                                                            'active'
                                                                ? 'Activa'
                                                                : 'Pausada'
                                                        }
                                                    />
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-destructive hover:text-destructive"
                                                        onClick={() =>
                                                            removeDeductionRow(
                                                                idx,
                                                            )
                                                        }
                                                        title="Quitar deducción"
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            <InputError message={(errors as any).deductions} />
                        </div>

                        <Separator />
                    </>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="min-w-0 space-y-2">
                        <Label>Banco</Label>
                        <FormCombobox
                            options={bankOptions}
                            value={data.bank_id}
                            onChange={(v) => setData('bank_id', v)}
                            placeholder="Banco"
                            className="w-full min-w-0"
                        />
                        <InputError message={errors.bank_id} />
                    </div>

                    <div className="min-w-0 space-y-2">
                        <Label htmlFor="bank_account_type">
                            Tipo de Cuenta
                        </Label>
                        <Select
                            value={data.bank_account_type || 'none'}
                            onValueChange={(v) =>
                                setData(
                                    'bank_account_type',
                                    v === 'none' ? '' : v,
                                )
                            }
                        >
                            <SelectTrigger
                                id="bank_account_type"
                                className="w-full min-w-0 [&>span]:truncate"
                                aria-invalid={!!errors.bank_account_type}
                            >
                                <SelectValue placeholder="Seleccione tipo" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none">
                                    Sin especificar
                                </SelectItem>
                                <SelectItem value="ahorro">Ahorro</SelectItem>
                                <SelectItem value="cheques">Cheques</SelectItem>
                            </SelectContent>
                        </Select>
                        <InputError message={errors.bank_account_type} />
                    </div>

                    <div className="min-w-0 space-y-2">
                        <Label htmlFor="bank_account_number">
                            Número de Cuenta
                        </Label>
                        <Input
                            id="bank_account_number"
                            value={data.bank_account_number}
                            onChange={(e) =>
                                setData('bank_account_number', e.target.value)
                            }
                            aria-invalid={!!errors.bank_account_number}
                            placeholder="Ej. 726613091"
                            className="w-full min-w-0 font-mono"
                        />
                        <InputError message={errors.bank_account_number} />
                    </div>
                </div>
            </div>

            <div className="min-w-0 space-y-2">
                <Label htmlFor="signature_subtext">
                    Líneas de la Firma (Opcional)
                </Label>
                <Textarea
                    id="signature_subtext"
                    value={data.signature_subtext}
                    onChange={(e) =>
                        setData('signature_subtext', e.target.value)
                    }
                    aria-invalid={!!errors.signature_subtext}
                    placeholder={`ANATOMÍA PATOLÓGICA\nMSC. PATOLOGÍA ONCOLÓGICA`}
                    rows={2}
                    className="w-full min-w-0"
                />
                <p className="text-xs text-muted-foreground">
                    Texto que aparece debajo del nombre en los reportes (soporta
                    múltiples líneas).
                </p>
                <InputError message={errors.signature_subtext} />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="min-w-0 space-y-2">
                    <Label htmlFor="password">
                        Contraseña {user ? '(Opcional)' : '*'}
                    </Label>
                    <Input
                        id="password"
                        type="password"
                        value={data.password}
                        onChange={(e) => setData('password', e.target.value)}
                        aria-invalid={!!errors.password}
                        placeholder="••••••••"
                        className="w-full min-w-0"
                    />
                    <InputError message={errors.password} />
                </div>
                <div className="min-w-0 space-y-2">
                    <Label htmlFor="password_confirmation">
                        Confirmar Contraseña {user ? '(Opcional)' : '*'}
                    </Label>
                    <Input
                        id="password_confirmation"
                        type="password"
                        value={data.password_confirmation}
                        onChange={(e) =>
                            setData('password_confirmation', e.target.value)
                        }
                        aria-invalid={!!errors.password_confirmation}
                        placeholder="••••••••"
                        className="w-full min-w-0"
                    />
                    <InputError message={errors.password_confirmation} />
                </div>
            </div>

            <div className="flex justify-end gap-3 pt-4">
                <Button type="submit" disabled={processing}>
                    {processing && <Spinner className="mr-2" />}
                    {user ? 'Guardar Cambios' : 'Crear Usuario'}
                </Button>
            </div>
        </form>
    );
}
