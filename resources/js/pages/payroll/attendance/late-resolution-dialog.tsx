import { useForm } from '@inertiajs/react';
import { AlertTriangle } from 'lucide-react';
import type { FormEventHandler } from 'react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { resolveLate } from '@/actions/App/Http/Controllers/PayrollAttendanceController';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import type { AttendanceRecordItem } from './attendance-form-sheet';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    record: AttendanceRecordItem | null;
}

export function LateResolutionDialog({ open, onOpenChange, record }: Props) {
    const { data, setData, post, processing, errors, reset } = useForm({
        late_status: 'excused' as 'excused' | 'penalized',
        late_reason: '',
    });

    useEffect(() => {
        if (record) {
            setData({
                late_status:
                    record.late_status === 'penalized'
                        ? 'penalized'
                        : 'excused',
                late_reason: record.late_reason || '',
            });
        } else {
            reset();
        }
    }, [record, open]);

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        if (!record) {
            return;
        }

        post(resolveLate(record.id).url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Llegada tarde resuelta correctamente');
                onOpenChange(false);
            },
            onError: () => {
                toast.error('Por favor revise los campos marcados con error.');
            },
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[480px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <AlertTriangle className="h-5 w-5 text-amber-500" />
                        Resolución de Llegada Tarde
                    </DialogTitle>
                    <DialogDescription>
                        {record?.user?.name} llegó{' '}
                        <strong>{record?.late_minutes || 0} minutos</strong>{' '}
                        tarde el {record?.work_date}. La decisión queda a
                        discreción del administrador y requiere ingresar un
                        motivo.
                    </DialogDescription>
                </DialogHeader>

                <form onSubmit={submit} noValidate className="space-y-4">
                    <div className="grid gap-2">
                        <Label>Decisión del Administrador *</Label>
                        <Select
                            value={data.late_status}
                            onValueChange={(v) =>
                                setData(
                                    'late_status',
                                    v as 'excused' | 'penalized',
                                )
                            }
                        >
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="excused">
                                    Justificada (Sin deducción salarial)
                                </SelectItem>
                                <SelectItem value="penalized">
                                    Penalizada (Descontar tiempo en planilla)
                                </SelectItem>
                            </SelectContent>
                        </Select>
                        <InputError message={errors.late_status} />
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="resolve-late-reason">
                            Mensaje del Motivo *
                        </Label>
                        <Textarea
                            id="resolve-late-reason"
                            required
                            value={data.late_reason}
                            onChange={(e) =>
                                setData('late_reason', e.target.value)
                            }
                            placeholder="Escriba el motivo o justificación de la decisión..."
                            rows={3}
                        />
                        <InputError message={errors.late_reason} />
                    </div>

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => onOpenChange(false)}
                        >
                            Cancelar
                        </Button>
                        <Button type="submit" disabled={processing}>
                            {processing && <Spinner className="mr-2" />}
                            Guardar Resolución
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
