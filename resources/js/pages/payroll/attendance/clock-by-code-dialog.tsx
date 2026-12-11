import { useForm } from '@inertiajs/react';
import { KeyRound } from 'lucide-react';
import type { FormEventHandler } from 'react';
import { toast } from 'sonner';
import { clockByCode } from '@/actions/App/Http/Controllers/PayrollAttendanceController';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function ClockByCodeDialog({ open, onOpenChange }: Props) {
    const { data, setData, post, processing, errors, reset } = useForm({
        employee_code: '',
        late_reason: '',
        notes: '',
    });

    const submit: FormEventHandler = (e) => {
        e.preventDefault();

        post(clockByCode().url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Marcaje registrado correctamente');
                reset();
                onOpenChange(false);
            },
            onError: () => {
                toast.error('Por favor revise los campos marcados con error.');
            },
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[440px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <KeyRound className="h-5 w-5 text-primary" />
                        Marcar por Código de Empleado
                    </DialogTitle>
                    <DialogDescription>
                        Ingrese el código del colaborador. El sistema registrará
                        automáticamente su entrada o salida según corresponda.
                    </DialogDescription>
                </DialogHeader>

                <form onSubmit={submit} noValidate className="space-y-4">
                    <div className="grid gap-2">
                        <Label htmlFor="clock-employee-code">
                            Código de Empleado *
                        </Label>
                        <Input
                            id="clock-employee-code"
                            autoFocus
                            value={data.employee_code}
                            onChange={(e) =>
                                setData('employee_code', e.target.value)
                            }
                            placeholder="Ej. EMP-001"
                            className="h-11 font-mono text-base"
                        />
                        <InputError message={errors.employee_code} />
                    </div>

                    <div className="grid gap-2">
                        <Label htmlFor="clock-late-reason">
                            Motivo de llegada tarde (si aplica)
                        </Label>
                        <Textarea
                            id="clock-late-reason"
                            value={data.late_reason}
                            onChange={(e) =>
                                setData('late_reason', e.target.value)
                            }
                            placeholder="Opcional..."
                            rows={2}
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
                            Registrar Marcaje
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
