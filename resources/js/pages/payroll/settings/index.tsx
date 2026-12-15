import { Head, router, useForm } from '@inertiajs/react';
import {
    CalendarDays,
    Clock,
    Edit2,
    Percent,
    Plus,
    Save,
    Settings,
    Sliders,
    Trash2,
} from 'lucide-react';
import type { FormEventHandler } from 'react';
import { useState } from 'react';
import { toast } from 'sonner';
import {
    destroyHoliday,
    destroyOvertimeRule,
    destroyPreset,
    storeHoliday,
    storeOvertimeRule,
    storePreset,
    updateGeneral,
    updateHoliday,
    updateOvertimeRule,
    updatePreset,
    updateSchedules,
} from '@/actions/App/Http/Controllers/PayrollSettingsController';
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
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface WorkScheduleItem {
    id: number;
    day_of_week: number;
    day_name: string;
    is_working_day: boolean;
    start_time: string | null;
    end_time: string | null;
    break_minutes: number;
    break_start_time: string | null;
    break_end_time: string | null;
    expected_hours: string;
    late_grace_minutes: number;
    active: boolean;
}

interface OvertimeRuleItem {
    id: number;
    name: string;
    day_type: 'weekday' | 'saturday' | 'sunday' | 'holiday';
    start_time: string;
    end_time: string;
    surcharge_percentage: string;
    multiplier: string;
    priority: number;
    active: boolean;
}

interface HolidayItem {
    id: number;
    name: string;
    date: string;
    is_recurring: boolean;
    multiplier: string;
    active: boolean;
}

interface PresetItem {
    id: number;
    type: 'ihss' | 'isr' | 'rap' | 'other';
    name: string;
    calculation_type: 'fixed' | 'percentage';
    min_salary: string;
    max_salary: string | null;
    default_amount: string;
    percentage: string | null;
    notes: string | null;
    active: boolean;
}

interface Props {
    schedules: WorkScheduleItem[];
    overtimeRules: OvertimeRuleItem[];
    holidays: HolidayItem[];
    deductionPresets: PresetItem[];
    generalSettings: {
        payroll_monthly_hours_divisor: string;
        payroll_default_lunch_minutes: string;
        payroll_min_hours_for_overtime: string;
    };
}

export default function PayrollSettingsIndex({
    schedules,
    overtimeRules,
    holidays,
    deductionPresets,
    generalSettings,
}: Props) {
    // General form
    const generalForm = useForm({
        payroll_monthly_hours_divisor:
            generalSettings.payroll_monthly_hours_divisor,
        payroll_default_lunch_minutes:
            generalSettings.payroll_default_lunch_minutes,
        payroll_min_hours_for_overtime:
            generalSettings.payroll_min_hours_for_overtime,
    });

    // Schedules state
    const [scheduleRows, setScheduleRows] =
        useState<WorkScheduleItem[]>(schedules);
    const [savingSchedules, setSavingSchedules] = useState(false);

    // Overtime Sheet
    const [otSheetOpen, setOtSheetOpen] = useState(false);
    const [editingOt, setEditingOt] = useState<OvertimeRuleItem | null>(null);
    const otForm = useForm({
        name: '',
        day_type: 'weekday' as OvertimeRuleItem['day_type'],
        start_time: '17:00',
        end_time: '19:00',
        surcharge_percentage: '25',
        multiplier: '1.25',
        priority: '1',
        active: true,
    });

    // Holiday Sheet
    const [holidaySheetOpen, setHolidaySheetOpen] = useState(false);
    const [editingHoliday, setEditingHoliday] = useState<HolidayItem | null>(
        null,
    );
    const holidayForm = useForm({
        name: '',
        date: '',
        is_recurring: true,
        multiplier: '2.00',
        active: true,
    });

    // Preset Sheet
    const [presetSheetOpen, setPresetSheetOpen] = useState(false);
    const [editingPreset, setEditingPreset] = useState<PresetItem | null>(null);
    const presetForm = useForm({
        type: 'ihss' as PresetItem['type'],
        name: '',
        calculation_type: 'fixed' as 'fixed' | 'percentage',
        min_salary: '0',
        max_salary: '',
        default_amount: '0',
        percentage: '',
        notes: '',
        active: true,
    });

    // Delete dialog
    const [deleteTarget, setDeleteTarget] = useState<{
        kind: 'ot' | 'holiday' | 'preset';
        id: number;
        label: string;
    } | null>(null);

    const submitGeneral: FormEventHandler = (e) => {
        e.preventDefault();
        generalForm.put(updateGeneral().url, {
            preserveScroll: true,
            onSuccess: () => toast.success('Parámetros generales guardados'),
            onError: () =>
                toast.error('Por favor revise los campos marcados con error.'),
        });
    };

    const updateScheduleField = (
        id: number,
        field: keyof WorkScheduleItem,
        value: any,
    ) => {
        setScheduleRows((prev) =>
            prev.map((row) =>
                row.id === id ? { ...row, [field]: value } : row,
            ),
        );
    };

    const saveSchedules = () => {
        setSavingSchedules(true);
        router.put(
            updateSchedules().url,
            { schedules: scheduleRows as any },
            {
                preserveScroll: true,
                onSuccess: () => toast.success('Horarios actualizados'),
                onError: () => toast.error('Error al actualizar horarios'),
                onFinish: () => setSavingSchedules(false),
            },
        );
    };

    const openOtSheet = (rule?: OvertimeRuleItem) => {
        if (rule) {
            setEditingOt(rule);
            otForm.setData({
                name: rule.name,
                day_type: rule.day_type,
                start_time: rule.start_time.slice(0, 5),
                end_time: rule.end_time.slice(0, 5),
                surcharge_percentage: String(rule.surcharge_percentage),
                multiplier: String(rule.multiplier),
                priority: String(rule.priority),
                active: rule.active,
            });
        } else {
            setEditingOt(null);
            otForm.reset();
        }

        setOtSheetOpen(true);
    };

    const submitOt: FormEventHandler = (e) => {
        e.preventDefault();

        if (editingOt) {
            otForm.put(updateOvertimeRule(editingOt.id).url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Regla actualizada');
                    setOtSheetOpen(false);
                },
                onError: () =>
                    toast.error(
                        'Por favor revise los campos marcados con error.',
                    ),
            });
        } else {
            otForm.post(storeOvertimeRule().url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Regla creada');
                    setOtSheetOpen(false);
                },
                onError: () =>
                    toast.error(
                        'Por favor revise los campos marcados con error.',
                    ),
            });
        }
    };

    const openHolidaySheet = (holiday?: HolidayItem) => {
        if (holiday) {
            setEditingHoliday(holiday);
            holidayForm.setData({
                name: holiday.name,
                date: holiday.date,
                is_recurring: holiday.is_recurring,
                multiplier: String(holiday.multiplier),
                active: holiday.active,
            });
        } else {
            setEditingHoliday(null);
            holidayForm.reset();
        }

        setHolidaySheetOpen(true);
    };

    const submitHoliday: FormEventHandler = (e) => {
        e.preventDefault();

        if (editingHoliday) {
            holidayForm.put(updateHoliday(editingHoliday.id).url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Feriado actualizado');
                    setHolidaySheetOpen(false);
                },
                onError: () =>
                    toast.error(
                        'Por favor revise los campos marcados con error.',
                    ),
            });
        } else {
            holidayForm.post(storeHoliday().url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Feriado registrado');
                    setHolidaySheetOpen(false);
                },
                onError: () =>
                    toast.error(
                        'Por favor revise los campos marcados con error.',
                    ),
            });
        }
    };

    const openPresetSheet = (preset?: PresetItem) => {
        if (preset) {
            setEditingPreset(preset);
            presetForm.setData({
                type: preset.type,
                name: preset.name,
                calculation_type: preset.calculation_type || 'fixed',
                min_salary: String(preset.min_salary),
                max_salary: preset.max_salary ? String(preset.max_salary) : '',
                default_amount: String(preset.default_amount),
                percentage: preset.percentage
                    ? String(parseFloat(preset.percentage))
                    : '',
                notes: preset.notes || '',
                active: preset.active,
            });
        } else {
            setEditingPreset(null);
            presetForm.reset();
        }

        setPresetSheetOpen(true);
    };

    const submitPreset: FormEventHandler = (e) => {
        e.preventDefault();

        if (editingPreset) {
            presetForm.put(updatePreset(editingPreset.id).url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Tipo de deducción actualizado');
                    setPresetSheetOpen(false);
                },
                onError: () =>
                    toast.error(
                        'Por favor revise los campos marcados con error.',
                    ),
            });
        } else {
            presetForm.post(storePreset().url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Tipo de deducción creado');
                    setPresetSheetOpen(false);
                },
                onError: () =>
                    toast.error(
                        'Por favor revise los campos marcados con error.',
                    ),
            });
        }
    };

    const confirmDelete = () => {
        if (!deleteTarget) {
            return;
        }

        const url =
            deleteTarget.kind === 'ot'
                ? destroyOvertimeRule(deleteTarget.id).url
                : deleteTarget.kind === 'holiday'
                  ? destroyHoliday(deleteTarget.id).url
                  : destroyPreset(deleteTarget.id).url;

        router.delete(url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Elemento eliminado');
                setDeleteTarget(null);
            },
            onError: () => {
                toast.error('No se pudo eliminar');
                setDeleteTarget(null);
            },
        });
    };

    const dayTypeLabels: Record<OvertimeRuleItem['day_type'], string> = {
        weekday: 'Lunes a Viernes',
        saturday: 'Sábado',
        sunday: 'Domingo',
        holiday: 'Feriado Nacional',
    };

    return (
        <>
            <Head title="Configuración de Planilla" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                <div>
                    <div className="flex items-center gap-2">
                        <Settings className="h-6 w-6 text-primary" />
                        <h1 className="text-2xl font-bold tracking-tight">
                            Configuración de Planilla y Horarios
                        </h1>
                    </div>
                    <p className="text-muted-foreground">
                        Configure el horario laboral normal, almuerzo, divisor
                        de horas, reglas de horas extras, feriados y tipos de
                        deducciones.
                    </p>
                </div>

                <Tabs defaultValue="schedules" className="w-full">
                    <TabsList className="flex-wrap">
                        <TabsTrigger value="schedules">
                            <Clock className="mr-1.5 h-4 w-4" />
                            Horario Normal y Parámetros
                        </TabsTrigger>
                        <TabsTrigger value="overtime">
                            <Sliders className="mr-1.5 h-4 w-4" />
                            Horas Extras
                        </TabsTrigger>
                        <TabsTrigger value="holidays">
                            <CalendarDays className="mr-1.5 h-4 w-4" />
                            Feriados Nacionales
                        </TabsTrigger>
                        <TabsTrigger value="presets">
                            <Percent className="mr-1.5 h-4 w-4" />
                            Tipos de Deducciones
                        </TabsTrigger>
                    </TabsList>

                    {/* Tab 1: General & Schedules */}
                    <TabsContent value="schedules" className="mt-4 space-y-4">
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-base">
                                    Parámetros de Cálculo
                                </CardTitle>
                                <CardDescription>
                                    Divisor utilizado para calcular el valor
                                    hora a partir del salario mensual, duración
                                    de almuerzo por defecto y horas mínimas
                                    quincenales para comenzar a contar horas
                                    extras.
                                </CardDescription>
                            </CardHeader>
                            <CardContent>
                                <form
                                    onSubmit={submitGeneral}
                                    noValidate
                                    className="grid grid-cols-1 items-end gap-4 md:grid-cols-4"
                                >
                                    <div className="grid gap-1.5">
                                        <Label htmlFor="divisor">
                                            Divisor de Horas Mensuales
                                        </Label>
                                        <Input
                                            id="divisor"
                                            type="number"
                                            step="0.5"
                                            min="1"
                                            value={
                                                generalForm.data
                                                    .payroll_monthly_hours_divisor
                                            }
                                            onChange={(e) =>
                                                generalForm.setData(
                                                    'payroll_monthly_hours_divisor',
                                                    e.target.value,
                                                )
                                            }
                                            aria-invalid={
                                                !!generalForm.errors
                                                    .payroll_monthly_hours_divisor
                                            }
                                        />
                                        <InputError
                                            message={
                                                generalForm.errors
                                                    .payroll_monthly_hours_divisor
                                            }
                                        />
                                    </div>
                                    <div className="grid gap-1.5">
                                        <Label htmlFor="lunch-min">
                                            Minutos de Almuerzo (Defecto)
                                        </Label>
                                        <Input
                                            id="lunch-min"
                                            type="number"
                                            min="0"
                                            max="240"
                                            value={
                                                generalForm.data
                                                    .payroll_default_lunch_minutes
                                            }
                                            onChange={(e) =>
                                                generalForm.setData(
                                                    'payroll_default_lunch_minutes',
                                                    e.target.value,
                                                )
                                            }
                                            aria-invalid={
                                                !!generalForm.errors
                                                    .payroll_default_lunch_minutes
                                            }
                                        />
                                        <InputError
                                            message={
                                                generalForm.errors
                                                    .payroll_default_lunch_minutes
                                            }
                                        />
                                    </div>
                                    <div className="grid gap-1.5">
                                        <Label htmlFor="min-overtime-hours">
                                            Horas Mínimas (Horas Extras)
                                        </Label>
                                        <Input
                                            id="min-overtime-hours"
                                            type="number"
                                            step="0.5"
                                            min="0"
                                            max="744"
                                            value={
                                                generalForm.data
                                                    .payroll_min_hours_for_overtime
                                            }
                                            onChange={(e) =>
                                                generalForm.setData(
                                                    'payroll_min_hours_for_overtime',
                                                    e.target.value,
                                                )
                                            }
                                            aria-invalid={
                                                !!generalForm.errors
                                                    .payroll_min_hours_for_overtime
                                            }
                                        />
                                        <InputError
                                            message={
                                                generalForm.errors
                                                    .payroll_min_hours_for_overtime
                                            }
                                        />
                                    </div>
                                    <Button
                                        type="submit"
                                        disabled={generalForm.processing}
                                        className="h-10 w-fit"
                                    >
                                        {generalForm.processing ? (
                                            <Spinner className="mr-2" />
                                        ) : (
                                            <Save className="mr-2 h-4 w-4" />
                                        )}
                                        Guardar Parámetros
                                    </Button>
                                </form>
                            </CardContent>
                        </Card>

                        <Card>
                            <CardHeader className="flex flex-row items-center justify-between">
                                <div>
                                    <CardTitle className="text-base">
                                        Horario Laboral Normal por Día
                                    </CardTitle>
                                    <CardDescription>
                                        Define horas de entrada, salida,
                                        almuerzo y tolerancia de llegada tarde.
                                    </CardDescription>
                                </div>
                                <Button
                                    onClick={saveSchedules}
                                    disabled={savingSchedules}
                                >
                                    {savingSchedules ? (
                                        <Spinner className="mr-2" />
                                    ) : (
                                        <Save className="mr-2 h-4 w-4" />
                                    )}
                                    Guardar Horarios
                                </Button>
                            </CardHeader>
                            <CardContent>
                                <div className="overflow-x-auto rounded-md border bg-card">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Día</TableHead>
                                                <TableHead>Laboral</TableHead>
                                                <TableHead>Entrada</TableHead>
                                                <TableHead>Salida</TableHead>
                                                <TableHead>
                                                    Almuerzo (min)
                                                </TableHead>
                                                <TableHead>
                                                    Inicio Almuerzo
                                                </TableHead>
                                                <TableHead>
                                                    Horas Esperadas
                                                </TableHead>
                                                <TableHead>
                                                    Tolerancia (min)
                                                </TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {scheduleRows.map((row) => (
                                                <TableRow key={row.id}>
                                                    <TableCell className="font-medium">
                                                        {row.day_name}
                                                    </TableCell>
                                                    <TableCell>
                                                        <Switch
                                                            checked={
                                                                row.is_working_day
                                                            }
                                                            onCheckedChange={(
                                                                v,
                                                            ) =>
                                                                updateScheduleField(
                                                                    row.id,
                                                                    'is_working_day',
                                                                    v,
                                                                )
                                                            }
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="time"
                                                            disabled={
                                                                !row.is_working_day
                                                            }
                                                            value={
                                                                row.start_time?.slice(
                                                                    0,
                                                                    5,
                                                                ) || ''
                                                            }
                                                            onChange={(e) =>
                                                                updateScheduleField(
                                                                    row.id,
                                                                    'start_time',
                                                                    e.target
                                                                        .value,
                                                                )
                                                            }
                                                            className="w-28"
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="time"
                                                            disabled={
                                                                !row.is_working_day
                                                            }
                                                            value={
                                                                row.end_time?.slice(
                                                                    0,
                                                                    5,
                                                                ) || ''
                                                            }
                                                            onChange={(e) =>
                                                                updateScheduleField(
                                                                    row.id,
                                                                    'end_time',
                                                                    e.target
                                                                        .value,
                                                                )
                                                            }
                                                            className="w-28"
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="240"
                                                            disabled={
                                                                !row.is_working_day
                                                            }
                                                            value={
                                                                row.break_minutes
                                                            }
                                                            onChange={(e) =>
                                                                updateScheduleField(
                                                                    row.id,
                                                                    'break_minutes',
                                                                    Number(
                                                                        e.target
                                                                            .value,
                                                                    ),
                                                                )
                                                            }
                                                            className="w-20"
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="time"
                                                            disabled={
                                                                !row.is_working_day
                                                            }
                                                            value={
                                                                row.break_start_time?.slice(
                                                                    0,
                                                                    5,
                                                                ) || ''
                                                            }
                                                            onChange={(e) =>
                                                                updateScheduleField(
                                                                    row.id,
                                                                    'break_start_time',
                                                                    e.target
                                                                        .value,
                                                                )
                                                            }
                                                            className="w-28"
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="number"
                                                            step="0.5"
                                                            min="0"
                                                            max="24"
                                                            disabled={
                                                                !row.is_working_day
                                                            }
                                                            value={
                                                                row.expected_hours
                                                            }
                                                            onChange={(e) =>
                                                                updateScheduleField(
                                                                    row.id,
                                                                    'expected_hours',
                                                                    e.target
                                                                        .value,
                                                                )
                                                            }
                                                            className="w-20"
                                                        />
                                                    </TableCell>
                                                    <TableCell>
                                                        <Input
                                                            type="number"
                                                            min="0"
                                                            max="120"
                                                            disabled={
                                                                !row.is_working_day
                                                            }
                                                            value={
                                                                row.late_grace_minutes
                                                            }
                                                            onChange={(e) =>
                                                                updateScheduleField(
                                                                    row.id,
                                                                    'late_grace_minutes',
                                                                    Number(
                                                                        e.target
                                                                            .value,
                                                                    ),
                                                                )
                                                            }
                                                            className="w-20"
                                                        />
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </CardContent>
                        </Card>
                    </TabsContent>

                    {/* Tab 2: Overtime Rules */}
                    <TabsContent value="overtime" className="mt-4 space-y-4">
                        <div className="flex justify-end">
                            <Button onClick={() => openOtSheet()}>
                                <Plus className="mr-2 h-4 w-4" />
                                Nueva Regla de Hora Extra
                            </Button>
                        </div>

                        <div className="rounded-md border bg-card">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Nombre</TableHead>
                                        <TableHead>Tipo de Día</TableHead>
                                        <TableHead>Franja Horaria</TableHead>
                                        <TableHead className="text-right">
                                            Recargo (%)
                                        </TableHead>
                                        <TableHead className="text-right">
                                            Multiplicador
                                        </TableHead>
                                        <TableHead>Estado</TableHead>
                                        <TableHead className="text-right">
                                            Acciones
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {overtimeRules.map((rule) => (
                                        <TableRow key={rule.id}>
                                            <TableCell className="font-medium">
                                                {rule.name}
                                            </TableCell>
                                            <TableCell>
                                                <Badge
                                                    variant="secondary"
                                                    className="rounded-full text-[11px]"
                                                >
                                                    {
                                                        dayTypeLabels[
                                                            rule.day_type
                                                        ]
                                                    }
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="font-mono text-xs">
                                                {rule.start_time.slice(0, 5)} –{' '}
                                                {rule.end_time.slice(0, 5)}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs">
                                                +{rule.surcharge_percentage}%
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs">
                                                {rule.multiplier}x
                                            </TableCell>
                                            <TableCell>
                                                <Badge
                                                    variant={
                                                        rule.active
                                                            ? 'default'
                                                            : 'outline'
                                                    }
                                                    className="rounded-full text-[10px]"
                                                >
                                                    {rule.active
                                                        ? 'Activa'
                                                        : 'Inactiva'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex justify-end gap-1">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() =>
                                                            openOtSheet(rule)
                                                        }
                                                    >
                                                        <Edit2 className="h-4 w-4" />
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="text-destructive"
                                                        onClick={() =>
                                                            setDeleteTarget({
                                                                kind: 'ot',
                                                                id: rule.id,
                                                                label: rule.name,
                                                            })
                                                        }
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    </TabsContent>

                    {/* Tab 3: Holidays */}
                    <TabsContent value="holidays" className="mt-4 space-y-4">
                        <div className="flex justify-end">
                            <Button onClick={() => openHolidaySheet()}>
                                <Plus className="mr-2 h-4 w-4" />
                                Nuevo Feriado
                            </Button>
                        </div>

                        <div className="rounded-md border bg-card">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Feriado</TableHead>
                                        <TableHead>Fecha</TableHead>
                                        <TableHead>Recurrente Anual</TableHead>
                                        <TableHead className="text-right">
                                            Multiplicador
                                        </TableHead>
                                        <TableHead className="text-right">
                                            Acciones
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {holidays.map((holiday) => (
                                        <TableRow key={holiday.id}>
                                            <TableCell className="font-medium">
                                                {holiday.name}
                                            </TableCell>
                                            <TableCell className="font-mono text-xs">
                                                {holiday.date}
                                            </TableCell>
                                            <TableCell>
                                                {holiday.is_recurring
                                                    ? 'Sí (todos los años)'
                                                    : 'Solo esta fecha'}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs">
                                                {holiday.multiplier}x (+100%)
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex justify-end gap-1">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() =>
                                                            openHolidaySheet(
                                                                holiday,
                                                            )
                                                        }
                                                    >
                                                        <Edit2 className="h-4 w-4" />
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="text-destructive"
                                                        onClick={() =>
                                                            setDeleteTarget({
                                                                kind: 'holiday',
                                                                id: holiday.id,
                                                                label: holiday.name,
                                                            })
                                                        }
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    </TabsContent>

                    {/* Tab 4: Deduction Presets */}
                    <TabsContent value="presets" className="mt-4 space-y-4">
                        <div className="flex items-center justify-between">
                            <p className="text-xs text-muted-foreground">
                                Tipos de deducciones opcionales de referencia
                                para el administrador al configurar deducciones
                                en usuarios. No se aplican automáticamente.
                            </p>
                            <Button onClick={() => openPresetSheet()}>
                                <Plus className="mr-2 h-4 w-4" />
                                Nuevo Tipo de Deducción
                            </Button>
                        </div>

                        <div className="rounded-md border bg-card">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Tipo</TableHead>
                                        <TableHead>Nombre</TableHead>
                                        <TableHead>Cálculo</TableHead>
                                        <TableHead className="text-right">
                                            Valor Sugerido
                                        </TableHead>
                                        <TableHead>Notas</TableHead>
                                        <TableHead className="text-right">
                                            Acciones
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {deductionPresets.map((preset) => (
                                        <TableRow key={preset.id}>
                                            <TableCell>
                                                <Badge
                                                    variant="secondary"
                                                    className="uppercase"
                                                >
                                                    {preset.type}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="font-medium">
                                                {preset.name}
                                            </TableCell>
                                            <TableCell>
                                                <Badge
                                                    variant="outline"
                                                    className="rounded-full text-[11px]"
                                                >
                                                    {preset.calculation_type ===
                                                    'percentage'
                                                        ? 'Porcentaje (%)'
                                                        : 'Valor Fijo (L.)'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs">
                                                {preset.calculation_type ===
                                                    'percentage' &&
                                                preset.percentage
                                                    ? `${parseFloat(preset.percentage).toFixed(2)}%`
                                                    : `L. ${parseFloat(preset.default_amount).toFixed(2)}`}
                                            </TableCell>
                                            <TableCell className="text-xs text-muted-foreground">
                                                {preset.notes || '—'}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex justify-end gap-1">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() =>
                                                            openPresetSheet(
                                                                preset,
                                                            )
                                                        }
                                                    >
                                                        <Edit2 className="h-4 w-4" />
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="text-destructive"
                                                        onClick={() =>
                                                            setDeleteTarget({
                                                                kind: 'preset',
                                                                id: preset.id,
                                                                label: preset.name,
                                                            })
                                                        }
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    </TabsContent>
                </Tabs>
            </div>

            {/* Sheet: Overtime Rule */}
            <Sheet open={otSheetOpen} onOpenChange={setOtSheetOpen}>
                <SheetContent className="overflow-y-auto p-0 sm:max-w-[500px]">
                    <HeadingSheet
                        title={
                            editingOt
                                ? 'Editar Regla de Hora Extra'
                                : 'Nueva Regla de Hora Extra'
                        }
                        description="Defina el recargo y multiplicador para la franja horaria."
                    />
                    <form onSubmit={submitOt} className="space-y-4 p-5">
                        <div className="grid gap-2">
                            <Label>Nombre *</Label>
                            <Input
                                value={otForm.data.name}
                                onChange={(e) =>
                                    otForm.setData('name', e.target.value)
                                }
                            />
                            <InputError message={otForm.errors.name} />
                        </div>
                        <div className="grid gap-2">
                            <Label>Tipo de Día *</Label>
                            <Select
                                value={otForm.data.day_type}
                                onValueChange={(v) =>
                                    otForm.setData(
                                        'day_type',
                                        v as OvertimeRuleItem['day_type'],
                                    )
                                }
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="weekday">
                                        Lunes a Viernes
                                    </SelectItem>
                                    <SelectItem value="saturday">
                                        Sábado
                                    </SelectItem>
                                    <SelectItem value="sunday">
                                        Domingo
                                    </SelectItem>
                                    <SelectItem value="holiday">
                                        Feriado Nacional
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                            <InputError message={otForm.errors.day_type} />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label>Desde *</Label>
                                <Input
                                    type="time"
                                    value={otForm.data.start_time}
                                    onChange={(e) =>
                                        otForm.setData(
                                            'start_time',
                                            e.target.value,
                                        )
                                    }
                                    aria-invalid={!!otForm.errors.start_time}
                                />
                                <InputError
                                    message={otForm.errors.start_time}
                                />
                            </div>
                            <div className="grid gap-2">
                                <Label>Hasta *</Label>
                                <Input
                                    type="time"
                                    value={otForm.data.end_time}
                                    onChange={(e) =>
                                        otForm.setData(
                                            'end_time',
                                            e.target.value,
                                        )
                                    }
                                    aria-invalid={!!otForm.errors.end_time}
                                />
                                <InputError message={otForm.errors.end_time} />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label>Recargo (%) *</Label>
                                <Input
                                    type="number"
                                    step="0.01"
                                    value={otForm.data.surcharge_percentage}
                                    onChange={(e) => {
                                        const pct = e.target.value;
                                        otForm.setData(
                                            'surcharge_percentage',
                                            pct,
                                        );
                                        const num = parseFloat(pct) || 0;
                                        otForm.setData(
                                            'multiplier',
                                            (1 + num / 100).toFixed(2),
                                        );
                                    }}
                                    aria-invalid={
                                        !!otForm.errors.surcharge_percentage
                                    }
                                />
                                <InputError
                                    message={otForm.errors.surcharge_percentage}
                                />
                            </div>
                            <div className="grid gap-2">
                                <Label>Multiplicador *</Label>
                                <Input
                                    type="number"
                                    step="0.01"
                                    value={otForm.data.multiplier}
                                    onChange={(e) =>
                                        otForm.setData(
                                            'multiplier',
                                            e.target.value,
                                        )
                                    }
                                    aria-invalid={!!otForm.errors.multiplier}
                                />
                                <InputError
                                    message={otForm.errors.multiplier}
                                />
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-3">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setOtSheetOpen(false)}
                            >
                                Cancelar
                            </Button>
                            <Button type="submit" disabled={otForm.processing}>
                                {otForm.processing && (
                                    <Spinner className="mr-2" />
                                )}
                                Guardar
                            </Button>
                        </div>
                    </form>
                </SheetContent>
            </Sheet>

            {/* Sheet: Holiday */}
            <Sheet open={holidaySheetOpen} onOpenChange={setHolidaySheetOpen}>
                <SheetContent className="overflow-y-auto p-0 sm:max-w-[480px]">
                    <HeadingSheet
                        title={
                            editingHoliday ? 'Editar Feriado' : 'Nuevo Feriado'
                        }
                        description="Los días marcados como feriado pagan +100% (doble) por hora trabajada."
                    />
                    <form onSubmit={submitHoliday} className="space-y-4 p-5">
                        <div className="grid gap-2">
                            <Label>Nombre del Feriado *</Label>
                            <Input
                                value={holidayForm.data.name}
                                onChange={(e) =>
                                    holidayForm.setData('name', e.target.value)
                                }
                            />
                            <InputError message={holidayForm.errors.name} />
                        </div>
                        <div className="grid gap-2">
                            <Label>Fecha *</Label>
                            <Input
                                type="date"
                                value={holidayForm.data.date}
                                onChange={(e) =>
                                    holidayForm.setData('date', e.target.value)
                                }
                            />
                            <InputError message={holidayForm.errors.date} />
                        </div>
                        <div className="flex items-center justify-between rounded-md border p-3">
                            <Label className="text-xs">
                                Se repite todos los años en el mismo mes/día
                            </Label>
                            <Switch
                                checked={holidayForm.data.is_recurring}
                                onCheckedChange={(v) =>
                                    holidayForm.setData('is_recurring', v)
                                }
                            />
                        </div>
                        <div className="flex justify-end gap-2 pt-3">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setHolidaySheetOpen(false)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                type="submit"
                                disabled={holidayForm.processing}
                            >
                                {holidayForm.processing && (
                                    <Spinner className="mr-2" />
                                )}
                                Guardar
                            </Button>
                        </div>
                    </form>
                </SheetContent>
            </Sheet>

            {/* Sheet: Preset */}
            <Sheet open={presetSheetOpen} onOpenChange={setPresetSheetOpen}>
                <SheetContent className="overflow-y-auto p-0 sm:max-w-[480px]">
                    <HeadingSheet
                        title={
                            editingPreset
                                ? 'Editar Tipo de Deducción'
                                : 'Nuevo Tipo de Deducción'
                        }
                        description="Tipo de deducción de referencia rápida para el administrador."
                    />
                    <form
                        onSubmit={submitPreset}
                        noValidate
                        className="space-y-4 p-5"
                    >
                        <div className="grid gap-2">
                            <Label>Tipo *</Label>
                            <Select
                                value={presetForm.data.type}
                                onValueChange={(v) =>
                                    presetForm.setData(
                                        'type',
                                        v as PresetItem['type'],
                                    )
                                }
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="ihss">IHSS</SelectItem>
                                    <SelectItem value="isr">
                                        I.S.R. (SAR)
                                    </SelectItem>
                                    <SelectItem value="rap">RAP</SelectItem>
                                    <SelectItem value="other">Otro</SelectItem>
                                </SelectContent>
                            </Select>
                            <InputError message={presetForm.errors.type} />
                        </div>
                        <div className="grid gap-2">
                            <Label>Nombre *</Label>
                            <Input
                                value={presetForm.data.name}
                                onChange={(e) =>
                                    presetForm.setData('name', e.target.value)
                                }
                                aria-invalid={!!presetForm.errors.name}
                            />
                            <InputError message={presetForm.errors.name} />
                        </div>
                        <div className="grid gap-2">
                            <Label>Modo de Cálculo *</Label>
                            <Select
                                value={presetForm.data.calculation_type}
                                onValueChange={(v) =>
                                    presetForm.setData(
                                        'calculation_type',
                                        v as 'fixed' | 'percentage',
                                    )
                                }
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="fixed">
                                        Valor Fijo (L.)
                                    </SelectItem>
                                    <SelectItem value="percentage">
                                        Porcentaje (%) del Salario Quincenal
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                            <InputError
                                message={presetForm.errors.calculation_type}
                            />
                        </div>
                        {presetForm.data.calculation_type === 'percentage' ? (
                            <div className="grid gap-2">
                                <Label>Porcentaje Sugerido (%) *</Label>
                                <Input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    max="100"
                                    value={presetForm.data.percentage}
                                    onChange={(e) =>
                                        presetForm.setData(
                                            'percentage',
                                            e.target.value,
                                        )
                                    }
                                    aria-invalid={
                                        !!presetForm.errors.percentage
                                    }
                                    placeholder="Ej. 3.00"
                                />
                                <InputError
                                    message={presetForm.errors.percentage}
                                />
                            </div>
                        ) : (
                            <div className="grid gap-2">
                                <Label>Monto Quincenal Sugerido (L.) *</Label>
                                <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={presetForm.data.default_amount}
                                    onChange={(e) =>
                                        presetForm.setData(
                                            'default_amount',
                                            e.target.value,
                                        )
                                    }
                                    aria-invalid={
                                        !!presetForm.errors.default_amount
                                    }
                                />
                                <InputError
                                    message={presetForm.errors.default_amount}
                                />
                            </div>
                        )}
                        <div className="grid gap-2">
                            <Label>Notas</Label>
                            <Input
                                value={presetForm.data.notes}
                                onChange={(e) =>
                                    presetForm.setData('notes', e.target.value)
                                }
                                aria-invalid={!!presetForm.errors.notes}
                            />
                            <InputError message={presetForm.errors.notes} />
                        </div>
                        <div className="flex justify-end gap-2 pt-3">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setPresetSheetOpen(false)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                type="submit"
                                disabled={presetForm.processing}
                            >
                                {presetForm.processing && (
                                    <Spinner className="mr-2" />
                                )}
                                Guardar
                            </Button>
                        </div>
                    </form>
                </SheetContent>
            </Sheet>

            {/* Delete Confirmation */}
            <AlertDialog
                open={!!deleteTarget}
                onOpenChange={(v) => !v && setDeleteTarget(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Eliminar este registro?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se eliminará permanentemente{' '}
                            <strong>{deleteTarget?.label}</strong>.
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
        </>
    );
}
