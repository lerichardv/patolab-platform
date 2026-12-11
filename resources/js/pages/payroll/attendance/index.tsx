import { Head, router, usePage } from '@inertiajs/react';
import debounce from 'lodash/debounce';
import {
    AlertTriangle,
    CalendarOff,
    CheckCircle2,
    Clock,
    Edit2,
    KeyRound,
    Plus,
    Search,
    Trash2,
    X,
    XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
    destroy as destroyAttendance,
    index as attendanceIndex,
} from '@/actions/App/Http/Controllers/PayrollAttendanceController';
import { DateRangePicker } from '@/components/date-range-picker';
import { FormCombobox } from '@/components/form-combobox';
import { Pagination } from '@/components/pagination';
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
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { AttendanceFormSheet } from './attendance-form-sheet';
import type {
    AttendanceRecordItem,
    AttendanceUserOption,
} from './attendance-form-sheet';
import { ClockByCodeDialog } from './clock-by-code-dialog';
import { LateResolutionDialog } from './late-resolution-dialog';
import { VacationBulkSheet } from './vacation-bulk-sheet';

interface Props {
    records: {
        data: AttendanceRecordItem[];
        links: any[];
        current_page: number;
        last_page: number;
        total: number;
        from: number;
        to: number;
    };
    users: AttendanceUserOption[];
    filters: {
        search?: string;
        user_id?: string;
        entry_type?: string;
        late_status?: string;
        date_from?: string;
        date_to?: string;
        per_page?: number;
    };
}

export default function PayrollAttendanceIndex({
    records,
    users,
    filters,
}: Props) {
    const { auth } = usePage<any>().props;
    const canManage = auth.permissions?.includes('attendance.manage');

    const [search, setSearch] = useState(filters.search || '');
    const [isTableLoading, setIsTableLoading] = useState(false);

    const [codeDialogOpen, setCodeDialogOpen] = useState(false);
    const [formSheetOpen, setFormSheetOpen] = useState(false);
    const [vacationSheetOpen, setVacationSheetOpen] = useState(false);
    const [lateDialogOpen, setLateDialogOpen] = useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

    const [selectedRecord, setSelectedRecord] =
        useState<AttendanceRecordItem | null>(null);
    const [recordToDelete, setRecordToDelete] =
        useState<AttendanceRecordItem | null>(null);

    const navigateWithFilters = useCallback(
        (nextFilters: Record<string, any>) => {
            setIsTableLoading(true);
            router.get(attendanceIndex().url, nextFilters, {
                preserveState: true,
                replace: true,
                onFinish: () => setIsTableLoading(false),
            });
        },
        [],
    );

    const handleFilterChange = useCallback(
        (key: string, value: string) => {
            const next = { ...filters, [key]: value, page: 1 };

            if (!value || value === 'all') {
                delete next[key as keyof typeof next];
            }

            navigateWithFilters(next);
        },
        [filters, navigateWithFilters],
    );

    const debouncedSearch = useMemo(
        () =>
            debounce((val: string) => {
                handleFilterChange('search', val);
            }, 300),
        [handleFilterChange],
    );

    useEffect(() => {
        if (search !== (filters.search || '')) {
            debouncedSearch(search);
        }

        return () => debouncedSearch.cancel();
    }, [search, debouncedSearch, filters.search]);

    const userOptions = useMemo(
        () => [
            { label: 'Todos los colaboradores', value: 'all' },
            ...users.map((u) => ({
                label: u.employee_code
                    ? `${u.name} (${u.employee_code})`
                    : u.name,
                value: String(u.id),
            })),
        ],
        [users],
    );

    const handleClearFilters = () => {
        setSearch('');
        navigateWithFilters({
            date_from: '',
            date_to: '',
        });
    };

    const formatTime = (iso?: string | null) => {
        if (!iso) {
            return '—';
        }

        return new Date(iso).toLocaleTimeString('es-HN', {
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    const confirmDelete = () => {
        if (!recordToDelete) {
            return;
        }

        router.delete(destroyAttendance(recordToDelete.id).url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Registro eliminado correctamente');
                setDeleteDialogOpen(false);
            },
            onError: () => {
                toast.error('No se pudo eliminar el registro');
                setDeleteDialogOpen(false);
            },
        });
    };

    const renderLateBadge = (rec: AttendanceRecordItem) => {
        if (!rec.is_late) {
            return (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" /> A tiempo
                </span>
            );
        }

        const badgeContent =
            rec.late_status === 'excused' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-400">
                    <CheckCircle2 className="h-3 w-3" /> Justificada (
                    {rec.late_minutes}m)
                </span>
            ) : rec.late_status === 'penalized' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                    <XCircle className="h-3 w-3" /> Penalizada (
                    {rec.late_minutes}m)
                </span>
            ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3 w-3" /> Pendiente (
                    {rec.late_minutes}m)
                </span>
            );

        if (!rec.late_reason) {
            return badgeContent;
        }

        return (
            <Tooltip>
                <TooltipTrigger asChild>
                    <span className="cursor-help">{badgeContent}</span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                    <p className="text-xs">Motivo: {rec.late_reason}</p>
                </TooltipContent>
            </Tooltip>
        );
    };

    return (
        <>
            <Head title="Entradas y Salidas" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                {/* Header */}
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <Clock className="h-6 w-6 text-primary" />
                            <h1 className="text-2xl font-bold tracking-tight">
                                Entradas y Salidas
                            </h1>
                        </div>
                        <p className="text-muted-foreground">
                            Control de marcajes diarios, horas extras, llegadas
                            tarde y registro de vacaciones.
                        </p>
                    </div>

                    {canManage && (
                        <div className="flex flex-wrap gap-2">
                            <Button
                                variant="outline"
                                onClick={() => setCodeDialogOpen(true)}
                                className="h-10"
                            >
                                <KeyRound className="mr-2 h-4 w-4" />
                                Marcar por Código
                            </Button>
                            <Button
                                variant="outline"
                                onClick={() => setVacationSheetOpen(true)}
                                className="h-10"
                            >
                                <CalendarOff className="mr-2 h-4 w-4" />
                                Registrar Vacaciones
                            </Button>
                            <Button
                                onClick={() => {
                                    setSelectedRecord(null);
                                    setFormSheetOpen(true);
                                }}
                                className="h-10"
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                Registro Manual
                            </Button>
                        </div>
                    )}
                </div>

                {/* Filters (2 tiers) */}
                <div className="flex w-full flex-col gap-4">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
                        <div className="relative flex-1">
                            <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Buscar por nombre, correo o código de empleado..."
                                className="w-full pr-8 pl-8"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        debouncedSearch.flush();
                                    }
                                }}
                            />
                            {search && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearch('');
                                        debouncedSearch.cancel();
                                        handleFilterChange('search', '');
                                    }}
                                    className="absolute top-2.5 right-2.5 text-muted-foreground hover:text-foreground"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>

                        <div className="w-full sm:max-w-[300px]">
                            <DateRangePicker
                                cookieKey="date_filter_attendance"
                                value={{
                                    from: filters.date_from || '',
                                    to: filters.date_to || '',
                                }}
                                onChange={(range) =>
                                    navigateWithFilters({
                                        ...filters,
                                        date_from: range.from,
                                        date_to: range.to,
                                        page: 1,
                                    })
                                }
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
                        <FormCombobox
                            options={userOptions}
                            value={filters.user_id || 'all'}
                            onChange={(v) => handleFilterChange('user_id', v)}
                            placeholder="Colaborador"
                        />

                        <Select
                            value={filters.entry_type || 'all'}
                            onValueChange={(v) =>
                                handleFilterChange('entry_type', v)
                            }
                        >
                            <SelectTrigger className="h-10">
                                <SelectValue placeholder="Tipo de registro" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">
                                    Todos los tipos
                                </SelectItem>
                                <SelectItem value="work">
                                    Jornada Laboral
                                </SelectItem>
                                <SelectItem value="vacation">
                                    Vacaciones
                                </SelectItem>
                            </SelectContent>
                        </Select>

                        <Select
                            value={filters.late_status || 'all'}
                            onValueChange={(v) =>
                                handleFilterChange('late_status', v)
                            }
                        >
                            <SelectTrigger className="h-10">
                                <SelectValue placeholder="Estado llegada tarde" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">
                                    Todas las puntualidades
                                </SelectItem>
                                <SelectItem value="on_time">
                                    A tiempo
                                </SelectItem>
                                <SelectItem value="late_all">
                                    Con llegada tarde
                                </SelectItem>
                                <SelectItem value="pending">
                                    Tarde pendiente
                                </SelectItem>
                                <SelectItem value="excused">
                                    Tarde justificada
                                </SelectItem>
                                <SelectItem value="penalized">
                                    Tarde penalizada
                                </SelectItem>
                            </SelectContent>
                        </Select>

                        <Button
                            variant="outline"
                            onClick={handleClearFilters}
                            className="h-10"
                        >
                            <X className="mr-2 h-4 w-4" />
                            Limpiar filtros
                        </Button>
                    </div>
                </div>

                {/* Table */}
                <div className="relative overflow-x-auto rounded-md border bg-card">
                    {isTableLoading && (
                        <div className="absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden bg-primary/20">
                            <div className="h-full w-full animate-pulse bg-primary" />
                        </div>
                    )}

                    <Table
                        className={
                            isTableLoading
                                ? 'pointer-events-none opacity-60'
                                : undefined
                        }
                    >
                        <TableHeader>
                            <TableRow>
                                <TableHead className="min-w-[200px] border-r border-border bg-card md:sticky md:left-0 md:z-10">
                                    Colaborador
                                </TableHead>
                                <TableHead>Fecha</TableHead>
                                <TableHead>Tipo</TableHead>
                                <TableHead>Entrada / Salida</TableHead>
                                <TableHead className="text-right">
                                    Normal
                                </TableHead>
                                <TableHead className="text-right">
                                    +25%
                                </TableHead>
                                <TableHead className="text-right">
                                    +50%
                                </TableHead>
                                <TableHead className="text-right">
                                    +75%
                                </TableHead>
                                <TableHead className="text-right">
                                    +100%
                                </TableHead>
                                <TableHead className="text-right">
                                    Vac.
                                </TableHead>
                                <TableHead>Puntualidad</TableHead>
                                <TableHead className="text-right">
                                    Acciones
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {records.data.length === 0 ? (
                                <TableRow>
                                    <TableCell
                                        colSpan={12}
                                        className="h-24 text-center text-muted-foreground"
                                    >
                                        No se encontraron resultados.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                records.data.map((rec) => (
                                    <TableRow key={rec.id} className="h-12">
                                        <TableCell className="border-r border-border bg-card md:sticky md:left-0 md:z-10">
                                            <div className="flex flex-col">
                                                <span className="text-sm font-medium text-foreground">
                                                    {rec.user?.name || 'N/A'}
                                                </span>
                                                {rec.user?.employee_code && (
                                                    <span className="font-mono text-[11px] font-bold text-primary">
                                                        {rec.user.employee_code}
                                                    </span>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell className="font-mono text-xs whitespace-nowrap">
                                            {rec.work_date}
                                        </TableCell>
                                        <TableCell>
                                            {rec.entry_type === 'vacation' ? (
                                                <div className="flex flex-col gap-0.5">
                                                    <Badge className="w-fit rounded-full bg-amber-500/15 text-[10px] font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300">
                                                        Vacaciones
                                                    </Badge>
                                                    <span className="text-[10px] text-muted-foreground">
                                                        {rec.vacation_approved
                                                            ? 'Pagadas'
                                                            : 'Sin goce'}
                                                    </span>
                                                </div>
                                            ) : (
                                                <div className="flex flex-wrap gap-1">
                                                    <Badge
                                                        variant="secondary"
                                                        className="rounded-full text-[10px]"
                                                    >
                                                        Trabajo
                                                    </Badge>
                                                    {rec.is_holiday && (
                                                        <Badge
                                                            variant="outline"
                                                            className="rounded-full border-primary/30 text-[10px] text-primary"
                                                        >
                                                            Feriado
                                                        </Badge>
                                                    )}
                                                    {rec.is_sunday && (
                                                        <Badge
                                                            variant="outline"
                                                            className="rounded-full border-primary/30 text-[10px] text-primary"
                                                        >
                                                            Domingo
                                                        </Badge>
                                                    )}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell className="font-mono text-xs whitespace-nowrap">
                                            {rec.entry_type === 'vacation'
                                                ? 'Manual / Bulk'
                                                : `${formatTime(rec.clock_in_at)} → ${rec.clock_out_at ? formatTime(rec.clock_out_at) : 'En turno'}`}
                                        </TableCell>
                                        <TableCell className="text-right font-mono text-xs">
                                            {Number(rec.regular_hours).toFixed(
                                                2,
                                            )}
                                        </TableCell>
                                        <TableCell className="text-right font-mono text-xs">
                                            {Number(rec.overtime_25_hours) > 0
                                                ? Number(
                                                      rec.overtime_25_hours,
                                                  ).toFixed(2)
                                                : '—'}
                                        </TableCell>
                                        <TableCell className="text-right font-mono text-xs">
                                            {Number(rec.overtime_50_hours) > 0
                                                ? Number(
                                                      rec.overtime_50_hours,
                                                  ).toFixed(2)
                                                : '—'}
                                        </TableCell>
                                        <TableCell className="text-right font-mono text-xs">
                                            {Number(rec.overtime_75_hours) > 0
                                                ? Number(
                                                      rec.overtime_75_hours,
                                                  ).toFixed(2)
                                                : '—'}
                                        </TableCell>
                                        <TableCell className="text-right font-mono text-xs">
                                            {Number(rec.overtime_100_hours) > 0
                                                ? Number(
                                                      rec.overtime_100_hours,
                                                  ).toFixed(2)
                                                : '—'}
                                        </TableCell>
                                        <TableCell className="text-right font-mono text-xs">
                                            {Number(rec.vacation_hours) > 0
                                                ? Number(
                                                      rec.vacation_hours,
                                                  ).toFixed(2)
                                                : '—'}
                                        </TableCell>
                                        <TableCell>
                                            {rec.entry_type === 'vacation'
                                                ? '—'
                                                : renderLateBadge(rec)}
                                        </TableCell>
                                        <TableCell className="text-right">
                                            {canManage && (
                                                <div className="flex justify-end gap-1">
                                                    {rec.is_late && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8 text-amber-600 hover:text-amber-700"
                                                            title="Resolver llegada tarde"
                                                            onClick={() => {
                                                                setSelectedRecord(
                                                                    rec,
                                                                );
                                                                setLateDialogOpen(
                                                                    true,
                                                                );
                                                            }}
                                                        >
                                                            <AlertTriangle className="h-4 w-4" />
                                                        </Button>
                                                    )}
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8"
                                                        title="Editar registro"
                                                        onClick={() => {
                                                            setSelectedRecord(
                                                                rec,
                                                            );
                                                            setFormSheetOpen(
                                                                true,
                                                            );
                                                        }}
                                                    >
                                                        <Edit2 className="h-4 w-4" />
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-destructive hover:text-destructive"
                                                        title="Eliminar registro"
                                                        onClick={() => {
                                                            setRecordToDelete(
                                                                rec,
                                                            );
                                                            setDeleteDialogOpen(
                                                                true,
                                                            );
                                                        }}
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>

                <Pagination
                    links={records.links}
                    meta={{
                        from: records.from,
                        to: records.to,
                        total: records.total,
                    }}
                />
            </div>

            <ClockByCodeDialog
                open={codeDialogOpen}
                onOpenChange={setCodeDialogOpen}
            />

            <AttendanceFormSheet
                open={formSheetOpen}
                onOpenChange={setFormSheetOpen}
                record={selectedRecord}
                users={users}
            />

            <VacationBulkSheet
                open={vacationSheetOpen}
                onOpenChange={setVacationSheetOpen}
                users={users}
            />

            <LateResolutionDialog
                open={lateDialogOpen}
                onOpenChange={setLateDialogOpen}
                record={selectedRecord}
            />

            <AlertDialog
                open={deleteDialogOpen}
                onOpenChange={setDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Eliminar este registro de asistencia?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se eliminará permanentemente el registro de{' '}
                            <strong>{recordToDelete?.user?.name}</strong> del{' '}
                            <strong>{recordToDelete?.work_date}</strong>.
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
