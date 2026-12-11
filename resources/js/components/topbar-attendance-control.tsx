import { router, usePage } from '@inertiajs/react';
import {
    AlertTriangle,
    CalendarOff,
    Clock,
    LogIn,
    LogOut,
    Timer,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
    clockIn,
    clockOut,
} from '@/actions/App/Http/Controllers/AttendanceClockController';
import HeadingSheet from '@/components/heading-sheet';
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
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export interface TodayAttendanceSummary {
    status: 'not_started' | 'clocked_in' | 'clocked_out' | 'vacation';
    employee_code?: string | null;
    today_date: string;
    active_record: {
        id: number;
        work_date: string;
        clock_in_at: string;
        clock_in_formatted: string;
        is_late: boolean;
        late_minutes: number;
        late_reason?: string | null;
    } | null;
    first_clock_in_formatted?: string | null;
    last_clock_out_formatted?: string | null;
    total_minutes_today: number;
    is_holiday_today: boolean;
    will_be_late_now: boolean;
    late_minutes_now: number;
    schedule_today: {
        day_name: string;
        is_working_day: boolean;
        start_time: string | null;
        end_time: string | null;
        break_minutes: number;
    } | null;
    today_records: Array<{
        id: number;
        entry_type: 'work' | 'vacation';
        clock_in_formatted?: string | null;
        clock_out_formatted?: string | null;
        regular_hours: number;
        overtime_hours: number;
        vacation_hours: number;
        is_late: boolean;
        late_minutes: number;
        late_status?: string | null;
        late_reason?: string | null;
    }>;
}

export function TopbarAttendanceControl() {
    const { auth } = usePage<{
        auth: {
            user: { id: number; name: string; employee_code?: string | null } | null;
            permissions?: string[];
            todayAttendance?: TodayAttendanceSummary | null;
        };
    }>().props;

    const [sheetOpen, setSheetOpen] = useState(false);
    const [promptOpen, setPromptOpen] = useState(false);
    const [lateReason, setLateReason] = useState('');
    const [notes, setNotes] = useState('');
    const [processing, setProcessing] = useState(false);
    const [currentTime, setCurrentTime] = useState(() => new Date());

    useEffect(() => {
        if (!sheetOpen && !promptOpen) {
            return;
        }

        const timer = setInterval(() => {
            setCurrentTime(new Date());
        }, 1000);

        return () => clearInterval(timer);
    }, [sheetOpen, promptOpen]);

    const permissions = auth?.permissions || [];
    const todayAttendance = auth?.todayAttendance;

    if (!auth?.user || !todayAttendance || !permissions.includes('attendance.clock')) {
        return null;
    }

    const isClockedIn = todayAttendance.status === 'clocked_in';

    const formatDuration = (minutes: number) => {
        const hrs = Math.floor(minutes / 60);
        const mins = minutes % 60;

        return `${hrs}h ${String(mins).padStart(2, '0')}m`;
    };

    const formattedNow = currentTime.toLocaleTimeString('es-HN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });

    const handleConfirmClock = () => {
        setProcessing(true);

        if (isClockedIn) {
            router.post(
                clockOut().url,
                { notes: notes.trim() || null },
                {
                    preserveScroll: true,
                    onSuccess: () => {
                        toast.success('Salida registrada correctamente');
                        setNotes('');
                        setPromptOpen(false);
                        setSheetOpen(false);
                    },
                    onError: (errors: Record<string, string>) => {
                        toast.error(
                            errors.attendance ||
                                'No se pudo registrar la salida.',
                        );
                        setPromptOpen(false);
                    },
                    onFinish: () => setProcessing(false),
                },
            );
        } else {
            router.post(
                clockIn().url,
                {
                    late_reason: lateReason.trim() || null,
                    notes: notes.trim() || null,
                },
                {
                    preserveScroll: true,
                    onSuccess: () => {
                        toast.success('Entrada registrada correctamente');
                        setLateReason('');
                        setNotes('');
                        setPromptOpen(false);
                        setSheetOpen(false);
                    },
                    onError: (errors: Record<string, string>) => {
                        toast.error(
                            errors.attendance ||
                                'No se pudo registrar la entrada.',
                        );
                        setPromptOpen(false);
                    },
                    onFinish: () => setProcessing(false),
                },
            );
        }
    };

    const renderTriggerSummary = () => {
        if (isClockedIn && todayAttendance.active_record) {
            return (
                <>
                    <span className="relative flex h-2 w-2 shrink-0">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                    </span>
                    <span className="hidden sm:inline">
                        Entrada:{' '}
                        <strong className="font-semibold text-foreground">
                            {todayAttendance.active_record.clock_in_formatted}
                        </strong>
                    </span>
                    <span className="hidden md:inline text-muted-foreground">
                        · Salida: —
                    </span>
                    <Badge
                        variant="secondary"
                        className="rounded-full bg-emerald-500/15 px-2 py-0 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                    >
                        En turno
                    </Badge>
                </>
            );
        }

        if (todayAttendance.status === 'clocked_out') {
            return (
                <>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                    <span className="hidden sm:inline">
                        {todayAttendance.first_clock_in_formatted || '—'} –{' '}
                        {todayAttendance.last_clock_out_formatted || '—'}
                    </span>
                    <Badge
                        variant="secondary"
                        className="rounded-full px-2 py-0 text-[10px] font-medium"
                    >
                        {formatDuration(todayAttendance.total_minutes_today)}
                    </Badge>
                </>
            );
        }

        if (todayAttendance.status === 'vacation') {
            return (
                <>
                    <CalendarOff className="h-3.5 w-3.5 text-amber-500" />
                    <span className="hidden sm:inline">Vacaciones hoy</span>
                </>
            );
        }

        return (
            <>
                <span className="h-2 w-2 shrink-0 rounded-full bg-muted-foreground/50" />
                <span className="hidden sm:inline text-muted-foreground">
                    Entrada: — · Salida: —
                </span>
                <span className="sm:hidden">Asistencia</span>
            </>
        );
    };

    return (
        <>
            <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-accent/50"
                title="Ver marcaje de hoy y registrar entrada o salida"
            >
                <Clock className="h-3.5 w-3.5 shrink-0 text-primary" />
                {renderTriggerSummary()}
            </button>

            <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[480px]">
                    <div className="border-b border-border pb-4">
                        <HeadingSheet
                            title={
                                <div className="flex items-center gap-2">
                                    <Clock className="h-5 w-5 text-primary" />
                                    <span>Control de Asistencia</span>
                                </div>
                            }
                            description="Registre su entrada o salida del día y consulte sus marcajes."
                        />
                    </div>

                    <div className="flex flex-1 flex-col gap-4 p-5">
                        {/* Employee & Schedule Info Card */}
                        <div className="rounded-lg border border-border bg-card p-4 shadow-xs">
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    <p className="text-sm font-semibold text-foreground">
                                        {auth.user.name}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {todayAttendance.schedule_today
                                            ? todayAttendance.schedule_today
                                                  .is_working_day
                                                ? `Horario (${todayAttendance.schedule_today.day_name}): ${todayAttendance.schedule_today.start_time} - ${todayAttendance.schedule_today.end_time}`
                                                : `Día (${todayAttendance.schedule_today.day_name}): No laboral`
                                            : 'Sin horario configurado'}
                                    </p>
                                </div>
                                {todayAttendance.employee_code && (
                                    <span className="rounded border border-primary/20 bg-primary/5 px-2 py-0.5 font-mono text-xs font-bold text-primary">
                                        {todayAttendance.employee_code}
                                    </span>
                                )}
                            </div>

                            <div className="mt-4 flex items-center justify-between rounded-md bg-muted/50 px-3 py-2.5">
                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Timer className="h-4 w-4 text-primary" />
                                    <span>Hora actual</span>
                                </div>
                                <span className="font-mono text-base font-bold text-foreground">
                                    {formattedNow}
                                </span>
                            </div>

                            {todayAttendance.is_holiday_today && (
                                <div className="mt-3 rounded-md border border-primary/20 bg-primary/10 px-3 py-2 text-xs font-medium text-primary">
                                    Hoy es feriado nacional (horas trabajadas al
                                    +100%).
                                </div>
                            )}
                        </div>

                        {/* Active Shift / Late Warning */}
                        {isClockedIn && todayAttendance.active_record ? (
                            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
                                        Turno Activo
                                    </span>
                                    <Badge
                                        variant="secondary"
                                        className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    >
                                        Desde{' '}
                                        {
                                            todayAttendance.active_record
                                                .clock_in_formatted
                                        }
                                    </Badge>
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    Tiempo acumulado hoy:{' '}
                                    <strong className="font-mono text-foreground">
                                        {formatDuration(
                                            todayAttendance.total_minutes_today,
                                        )}
                                    </strong>
                                </p>
                            </div>
                        ) : (
                            todayAttendance.will_be_late_now && (
                                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs">
                                    <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
                                        <AlertTriangle className="h-4 w-4 shrink-0" />
                                        <span>
                                            Llegada tarde detectada (+
                                            {todayAttendance.late_minutes_now}{' '}
                                            min)
                                        </span>
                                    </div>
                                    <p className="mt-1 text-muted-foreground">
                                        Su entrada quedará sujeta a revisión del
                                        administrador. Puede indicar el motivo
                                        abajo.
                                    </p>
                                </div>
                            )
                        )}

                        {/* Optional Notes / Late Reason */}
                        {!isClockedIn && todayAttendance.will_be_late_now && (
                            <div className="grid gap-2">
                                <Label htmlFor="topbar-late-reason">
                                    Motivo de llegada tarde (Opcional)
                                </Label>
                                <Textarea
                                    id="topbar-late-reason"
                                    value={lateReason}
                                    onChange={(e) =>
                                        setLateReason(e.target.value)
                                    }
                                    placeholder="Explique brevemente el motivo de su llegada tarde..."
                                    rows={2}
                                />
                            </div>
                        )}

                        <div className="grid gap-2">
                            <Label htmlFor="topbar-attendance-notes">
                                Observaciones (Opcional)
                            </Label>
                            <Textarea
                                id="topbar-attendance-notes"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="Nota adicional del turno..."
                                rows={2}
                            />
                        </div>

                        {/* Primary Clock Action */}
                        <Button
                            type="button"
                            onClick={() => setPromptOpen(true)}
                            disabled={processing}
                            variant={isClockedIn ? 'destructive' : 'default'}
                            className="h-10 w-full text-sm font-semibold"
                        >
                            {isClockedIn ? (
                                <>
                                    <LogOut className="mr-2 h-4 w-4" />
                                    Marcar Salida
                                </>
                            ) : (
                                <>
                                    <LogIn className="mr-2 h-4 w-4" />
                                    Marcar Entrada
                                </>
                            )}
                        </Button>

                        {/* Today's Records List */}
                        <div className="mt-2 space-y-2">
                            <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                                Marcajes de Hoy
                            </h3>
                            {todayAttendance.today_records.length === 0 ? (
                                <div className="rounded-md border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                                    Aún no hay marcajes registrados hoy.
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    {todayAttendance.today_records.map((rec) => (
                                        <div
                                            key={rec.id}
                                            className={cn(
                                                'flex items-center justify-between rounded-md border bg-card p-3 text-xs',
                                                rec.entry_type === 'vacation' &&
                                                    'border-amber-500/30 bg-amber-500/5',
                                            )}
                                        >
                                            <div className="flex flex-col gap-0.5">
                                                <div className="flex items-center gap-1.5 font-medium">
                                                    <span>
                                                        {rec.entry_type ===
                                                        'vacation'
                                                            ? 'Vacaciones'
                                                            : `${rec.clock_in_formatted || '—'} → ${rec.clock_out_formatted || 'En turno'}`}
                                                    </span>
                                                    {rec.is_late && (
                                                        <Badge
                                                            variant="outline"
                                                            className="border-amber-500/40 bg-amber-500/10 px-1.5 py-0 text-[10px] text-amber-700 dark:text-amber-300"
                                                        >
                                                            Tarde (
                                                            {rec.late_minutes}m)
                                                        </Badge>
                                                    )}
                                                </div>
                                                {rec.late_reason && (
                                                    <span className="text-[11px] text-muted-foreground">
                                                        Motivo:{' '}
                                                        {rec.late_reason}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-right font-mono text-[11px] text-muted-foreground">
                                                {rec.entry_type === 'vacation'
                                                    ? `${rec.vacation_hours}h vac.`
                                                    : `${rec.regular_hours}h norm.${rec.overtime_hours > 0 ? ` · +${rec.overtime_hours}h ext.` : ''}`}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </SheetContent>
            </Sheet>

            {/* Shadcn Confirmation Prompt (AlertDialog) */}
            <AlertDialog open={promptOpen} onOpenChange={setPromptOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {isClockedIn
                                ? '¿Confirmar Marcaje de Salida?'
                                : '¿Confirmar Marcaje de Entrada?'}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {isClockedIn ? (
                                <>
                                    Se registrará su salida a las{' '}
                                    <strong className="font-mono text-foreground">
                                        {formattedNow}
                                    </strong>{' '}
                                    (entrada registrada a las{' '}
                                    <strong>
                                        {
                                            todayAttendance.active_record
                                                ?.clock_in_formatted
                                        }
                                    </strong>
                                    ).
                                </>
                            ) : (
                                <>
                                    Se registrará su entrada a las{' '}
                                    <strong className="font-mono text-foreground">
                                        {formattedNow}
                                    </strong>
                                    {todayAttendance.will_be_late_now
                                        ? ` con ${todayAttendance.late_minutes_now} minutos de retraso.`
                                        : '.'}
                                </>
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={processing}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                handleConfirmClock();
                            }}
                            disabled={processing}
                            className={
                                isClockedIn
                                    ? 'bg-destructive text-white hover:bg-destructive/90'
                                    : undefined
                            }
                        >
                            {processing && <Spinner className="mr-2" />}
                            {isClockedIn
                                ? 'Confirmar Salida'
                                : 'Confirmar Entrada'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
