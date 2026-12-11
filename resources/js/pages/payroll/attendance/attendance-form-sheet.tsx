import { useForm } from '@inertiajs/react';
import { format } from 'date-fns';
import type { FormEventHandler } from 'react';
import { useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import {
    store as storeAttendance,
    update as updateAttendance,
} from '@/actions/App/Http/Controllers/PayrollAttendanceController';
import { FormCombobox } from '@/components/form-combobox';
import HeadingSheet from '@/components/heading-sheet';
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
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

export interface AttendanceUserOption {
    id: number;
    name: string;
    email: string;
    employee_code?: string | null;
}

export interface AttendanceRecordItem {
    id: number;
    user_id: number;
    work_date: string;
    entry_type: 'work' | 'vacation';
    clock_in_at?: string | null;
    clock_out_at?: string | null;
    clock_in_method: string;
    regular_hours: string | number;
    overtime_25_hours: string | number;
    overtime_50_hours: string | number;
    overtime_75_hours: string | number;
    overtime_100_hours: string | number;
    vacation_hours: string | number;
    is_holiday: boolean;
    is_sunday: boolean;
    is_late: boolean;
    late_minutes: number;
    late_status?: 'pending' | 'excused' | 'penalized' | null;
    late_reason?: string | null;
    vacation_approved: boolean;
    notes?: string | null;
    user?: AttendanceUserOption;
    late_reviewed_by?: { id: number; name: string } | null;
    vacation_approved_by?: { id: number; name: string } | null;
}

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    record: AttendanceRecordItem | null;
    users: AttendanceUserOption[];
}

function toDateTimeLocal(
    isoString?: string | null,
    fallbackDate?: string,
): string {
    if (!isoString) {
        return fallbackDate ? `${fallbackDate}T08:00` : '';
    }

    const d = new Date(isoString);

    if (Number.isNaN(d.getTime())) {
        return '';
    }

    return format(d, "yyyy-MM-dd'T'HH:mm");
}

export function AttendanceFormSheet({
    open,
    onOpenChange,
    record,
    users,
}: Props) {
    const todayStr = format(new Date(), 'yyyy-MM-dd');

    const { data, setData, post, put, processing, errors, reset } = useForm({
        user_id: '',
        work_date: todayStr,
        clock_in_at: `${todayStr}T08:00`,
        clock_out_at: `${todayStr}T17:00`,
        vacation_hours: '8',
        vacation_approved: true,
        late_status: 'pending',
        late_reason: '',
        notes: '',
    });

    useEffect(() => {
        if (record) {
            setData({
                user_id: String(record.user_id),
                work_date: record.work_date,
                clock_in_at: toDateTimeLocal(
                    record.clock_in_at,
                    record.work_date,
                ),
                clock_out_at: record.clock_out_at
                    ? toDateTimeLocal(record.clock_out_at, record.work_date)
                    : '',
                vacation_hours: String(record.vacation_hours || '8'),
                vacation_approved: Boolean(record.vacation_approved),
                late_status: record.late_status || 'pending',
                late_reason: record.late_reason || '',
                notes: record.notes || '',
            });
        } else {
            reset();
            setData({
                user_id: '',
                work_date: todayStr,
                clock_in_at: `${todayStr}T08:00`,
                clock_out_at: `${todayStr}T17:00`,
                vacation_hours: '8',
                vacation_approved: true,
                late_status: 'pending',
                late_reason: '',
                notes: '',
            });
        }
    }, [record, open]);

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

    const isVacationEdit = record?.entry_type === 'vacation';

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        if (record) {
            put(updateAttendance(record.id).url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Registro actualizado correctamente');
                    onOpenChange(false);
                },
                onError: () => {
                    toast.error(
                        'Por favor revise los campos marcados con error.',
                    );
                },
            });
        } else {
            post(storeAttendance().url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Marcaje registrado correctamente');
                    onOpenChange(false);
                },
                onError: () => {
                    toast.error(
                        'Por favor revise los campos marcados con error.',
                    );
                },
            });
        }
    };

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="overflow-y-auto p-0 sm:max-w-[540px]">
                <HeadingSheet
                    title={
                        record
                            ? isVacationEdit
                                ? 'Editar Vacaciones'
                                : 'Editar Marcaje'
                            : 'Registro Manual de Asistencia'
                    }
                    description={
                        record
                            ? 'Ajuste las horas registradas; el desglose de horas extras se recalculará automáticamente.'
                            : 'Registre manualmente la entrada y salida de un colaborador.'
                    }
                />

                <form
                    onSubmit={submit}
                    noValidate
                    className="flex flex-col gap-4 p-5"
                >
                    {!record && (
                        <div className="grid gap-2">
                            <Label>Colaborador *</Label>
                            <FormCombobox
                                options={userOptions}
                                value={data.user_id}
                                onChange={(v) => setData('user_id', v)}
                                placeholder="Seleccionar colaborador"
                            />
                            <InputError message={errors.user_id} />
                        </div>
                    )}

                    <div className="grid gap-2">
                        <Label htmlFor="att-work-date">Fecha *</Label>
                        <Input
                            id="att-work-date"
                            type="date"
                            value={data.work_date}
                            onChange={(e) =>
                                setData('work_date', e.target.value)
                            }
                        />
                        <InputError message={errors.work_date} />
                    </div>

                    {isVacationEdit ? (
                        <>
                            <div className="grid gap-2">
                                <Label htmlFor="att-vac-hours">
                                    Horas de Vacaciones *
                                </Label>
                                <Input
                                    id="att-vac-hours"
                                    type="number"
                                    step="0.5"
                                    min="0.5"
                                    max="24"
                                    value={data.vacation_hours}
                                    onChange={(e) =>
                                        setData(
                                            'vacation_hours',
                                            e.target.value,
                                        )
                                    }
                                />
                                <InputError message={errors.vacation_hours} />
                            </div>

                            <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
                                <div>
                                    <Label className="text-sm font-medium">
                                        Pago de Vacaciones Aprobado
                                    </Label>
                                    <p className="text-xs text-muted-foreground">
                                        A discreción del administrador.
                                    </p>
                                </div>
                                <Switch
                                    checked={data.vacation_approved}
                                    onCheckedChange={(v) =>
                                        setData('vacation_approved', v)
                                    }
                                />
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <div className="grid gap-2">
                                    <Label htmlFor="att-clock-in">
                                        Entrada *
                                    </Label>
                                    <Input
                                        id="att-clock-in"
                                        type="datetime-local"
                                        value={data.clock_in_at}
                                        onChange={(e) =>
                                            setData(
                                                'clock_in_at',
                                                e.target.value,
                                            )
                                        }
                                    />
                                    <InputError message={errors.clock_in_at} />
                                </div>

                                <div className="grid gap-2">
                                    <Label htmlFor="att-clock-out">
                                        Salida
                                    </Label>
                                    <Input
                                        id="att-clock-out"
                                        type="datetime-local"
                                        value={data.clock_out_at}
                                        onChange={(e) =>
                                            setData(
                                                'clock_out_at',
                                                e.target.value,
                                            )
                                        }
                                    />
                                    <InputError message={errors.clock_out_at} />
                                </div>
                            </div>

                            {!record && (
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                    <div className="grid gap-2">
                                        <Label>Si hay tardanza, estado</Label>
                                        <Select
                                            value={data.late_status}
                                            onValueChange={(v) =>
                                                setData('late_status', v)
                                            }
                                        >
                                            <SelectTrigger>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="pending">
                                                    Pendiente de revisión
                                                </SelectItem>
                                                <SelectItem value="excused">
                                                    Justificada (Sin deducción)
                                                </SelectItem>
                                                <SelectItem value="penalized">
                                                    Penalizada (Con deducción)
                                                </SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="grid gap-2">
                                        <Label htmlFor="att-late-reason">
                                            Motivo tardanza
                                        </Label>
                                        <Input
                                            id="att-late-reason"
                                            value={data.late_reason}
                                            onChange={(e) =>
                                                setData(
                                                    'late_reason',
                                                    e.target.value,
                                                )
                                            }
                                            placeholder="Obligatorio si se resuelve..."
                                        />
                                        <InputError
                                            message={errors.late_reason}
                                        />
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    <div className="grid gap-2">
                        <Label htmlFor="att-notes">Notas</Label>
                        <Textarea
                            id="att-notes"
                            value={data.notes}
                            onChange={(e) => setData('notes', e.target.value)}
                            rows={2}
                            placeholder="Observaciones adicionales..."
                        />
                        <InputError message={errors.notes} />
                    </div>

                    <div className="flex justify-end gap-3 pt-4">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => onOpenChange(false)}
                        >
                            Cancelar
                        </Button>
                        <Button type="submit" disabled={processing}>
                            {processing && <Spinner className="mr-2" />}
                            {record ? 'Guardar Cambios' : 'Registrar'}
                        </Button>
                    </div>
                </form>
            </SheetContent>
        </Sheet>
    );
}
