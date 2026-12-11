import { useForm } from '@inertiajs/react';
import { format } from 'date-fns';
import { CalendarOff, Search } from 'lucide-react';
import type { FormEventHandler } from 'react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { storeVacations } from '@/actions/App/Http/Controllers/PayrollAttendanceController';
import HeadingSheet from '@/components/heading-sheet';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type { AttendanceUserOption } from './attendance-form-sheet';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    users: AttendanceUserOption[];
}

export function VacationBulkSheet({ open, onOpenChange, users }: Props) {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const [userSearch, setUserSearch] = useState('');

    const { data, setData, post, processing, errors, reset } = useForm({
        user_ids: [] as number[],
        start_date: todayStr,
        end_date: todayStr,
        vacation_hours: '8',
        vacation_approved: true,
        notes: '',
    });

    const filteredUsers = useMemo(() => {
        const q = userSearch.trim().toLowerCase();

        if (!q) {
            return users;
        }

        return users.filter(
            (u) =>
                u.name.toLowerCase().includes(q) ||
                (u.employee_code || '').toLowerCase().includes(q),
        );
    }, [users, userSearch]);

    const toggleUser = (userId: number) => {
        if (data.user_ids.includes(userId)) {
            setData(
                'user_ids',
                data.user_ids.filter((id) => id !== userId),
            );
        } else {
            setData('user_ids', [...data.user_ids, userId]);
        }
    };

    const selectAllVisible = () => {
        const visibleIds = filteredUsers.map((u) => u.id);
        const merged = Array.from(new Set([...data.user_ids, ...visibleIds]));
        setData('user_ids', merged);
    };

    const clearSelection = () => {
        setData('user_ids', []);
    };

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        post(storeVacations().url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Vacaciones registradas correctamente');
                reset();
                onOpenChange(false);
            },
            onError: () => {
                toast.error('Por favor revise los campos marcados con error.');
            },
        });
    };

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="overflow-y-auto p-0 sm:max-w-[560px]">
                <HeadingSheet
                    title={
                        <div className="flex items-center gap-2">
                            <CalendarOff className="h-5 w-5 text-primary" />
                            <span>
                                Registrar Vacaciones (Individual / Masivo)
                            </span>
                        </div>
                    }
                    description="Asigne horas de vacaciones manualmente a uno o múltiples colaboradores. El pago queda a discreción del administrador."
                />

                <form
                    onSubmit={submit}
                    noValidate
                    className="flex flex-col gap-4 p-5"
                >
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <Label>
                                Colaboradores ({data.user_ids.length}{' '}
                                seleccionados) *
                            </Label>
                            <div className="flex items-center gap-2 text-xs">
                                <button
                                    type="button"
                                    onClick={selectAllVisible}
                                    className="cursor-pointer font-medium text-primary hover:underline"
                                >
                                    Seleccionar todos
                                </button>
                                <span className="text-muted-foreground">·</span>
                                <button
                                    type="button"
                                    onClick={clearSelection}
                                    className="cursor-pointer font-medium text-muted-foreground hover:text-foreground"
                                >
                                    Limpiar
                                </button>
                            </div>
                        </div>

                        <div className="relative">
                            <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                value={userSearch}
                                onChange={(e) => setUserSearch(e.target.value)}
                                placeholder="Filtrar colaboradores..."
                                className="h-9 pl-8 text-xs"
                            />
                        </div>

                        <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border bg-card p-2">
                            {filteredUsers.map((user) => (
                                <label
                                    key={user.id}
                                    className="flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 text-sm hover:bg-muted/50"
                                >
                                    <Checkbox
                                        checked={data.user_ids.includes(
                                            user.id,
                                        )}
                                        onCheckedChange={() =>
                                            toggleUser(user.id)
                                        }
                                    />
                                    <span className="flex-1 truncate font-medium">
                                        {user.name}
                                    </span>
                                    {user.employee_code && (
                                        <span className="font-mono text-[11px] text-primary">
                                            {user.employee_code}
                                        </span>
                                    )}
                                </label>
                            ))}
                        </div>
                        <InputError message={errors.user_ids} />
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                        <div className="grid gap-2">
                            <Label htmlFor="vac-start-date">Desde *</Label>
                            <Input
                                id="vac-start-date"
                                type="date"
                                value={data.start_date}
                                onChange={(e) =>
                                    setData('start_date', e.target.value)
                                }
                            />
                            <InputError message={errors.start_date} />
                        </div>

                        <div className="grid gap-2">
                            <Label htmlFor="vac-end-date">Hasta *</Label>
                            <Input
                                id="vac-end-date"
                                type="date"
                                value={data.end_date}
                                onChange={(e) =>
                                    setData('end_date', e.target.value)
                                }
                            />
                            <InputError message={errors.end_date} />
                        </div>

                        <div className="grid gap-2">
                            <Label htmlFor="vac-hours">Horas / Día *</Label>
                            <Input
                                id="vac-hours"
                                type="number"
                                step="0.5"
                                min="0.5"
                                max="24"
                                value={data.vacation_hours}
                                onChange={(e) =>
                                    setData('vacation_hours', e.target.value)
                                }
                            />
                            <InputError message={errors.vacation_hours} />
                        </div>
                    </div>

                    <div className="flex items-center justify-between rounded-md border border-border bg-card p-3.5">
                        <div>
                            <Label
                                htmlFor="vac-approved"
                                className="cursor-pointer text-sm font-medium"
                            >
                                Vacaciones Pagadas (Discreción del Admin)
                            </Label>
                            <p className="text-xs text-muted-foreground">
                                Si está activo, las horas ingresadas se
                                incluirán como pago de vacaciones en planilla.
                            </p>
                        </div>
                        <Switch
                            id="vac-approved"
                            checked={data.vacation_approved}
                            onCheckedChange={(v) =>
                                setData('vacation_approved', v)
                            }
                        />
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="vac-notes">Notas / Observaciones</Label>
                        <Textarea
                            id="vac-notes"
                            value={data.notes}
                            onChange={(e) => setData('notes', e.target.value)}
                            placeholder="Ej. Vacaciones programadas período..."
                            rows={2}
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
                            Guardar Vacaciones
                        </Button>
                    </div>
                </form>
            </SheetContent>
        </Sheet>
    );
}
