import { Head, router, usePage } from '@inertiajs/react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import debounce from 'lodash/debounce';
import {
    CalendarDays,
    CalendarOff,
    CheckCircle2,
    Clock,
    Edit2,
    Filter,
    MoreVertical,
    Plus,
    Search,
    Trash2,
    Users,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { destroy as destroyAttendance } from '@/actions/App/Http/Controllers/PayrollAttendanceController';
import { index as payrollVacationsIndex } from '@/actions/App/Http/Controllers/PayrollVacationController';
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type {
    AttendanceRecordItem,
    AttendanceUserOption,
} from '../attendance/attendance-form-sheet';
import { AttendanceFormSheet } from '../attendance/attendance-form-sheet';
import { VacationBulkSheet } from '../attendance/vacation-bulk-sheet';

interface VacationSummaryTotals {
    total_records: number;
    total_hours: number;
    paid_count: number;
    paid_hours: number;
    unpaid_count: number;
    unpaid_hours: number;
    unique_users_count: number;
}

interface UserVacationSummary {
    user_id: number;
    name: string;
    email: string;
    employee_code?: string | null;
    total_days: number;
    total_hours: number;
    paid_days: number;
    paid_hours: number;
    unpaid_days: number;
    unpaid_hours: number;
    last_vacation_date?: string | null;
}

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
    summaryTotals: VacationSummaryTotals;
    userSummaries: UserVacationSummary[];
    users: AttendanceUserOption[];
    filters: {
        search?: string | null;
        user_id?: string | null;
        vacation_approved?: string | null;
        date_from?: string | null;
        date_to?: string | null;
        per_page?: number;
    };
}

function formatDateLabel(dateStr?: string | null): string {
    if (!dateStr) {
        return '—';
    }

    try {
        const clean = dateStr.slice(0, 10);

        return format(parseISO(clean), 'dd/MM/yyyy', { locale: es });
    } catch {
        return dateStr;
    }
}

function formatHours(value: number | string | null | undefined): string {
    const num = Number(value) || 0;

    return `${num.toLocaleString('es-HN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })} h`;
}

export default function PayrollVacationsIndex({
    records,
    summaryTotals,
    userSummaries,
    users,
    filters,
}: Props) {
    const { auth } = usePage<any>().props;
    const permissions: string[] = auth.permissions || [];
    const canManage = permissions.includes('attendance.manage');

    const [activeTab, setActiveTab] = useState<'records' | 'by_user'>(
        'records',
    );
    const [search, setSearch] = useState(filters.search || '');
    const [isTableLoading, setIsTableLoading] = useState(false);

    const [vacationSheetOpen, setVacationSheetOpen] = useState(false);
    const [editSheetOpen, setEditSheetOpen] = useState(false);
    const [selectedRecord, setSelectedRecord] =
        useState<AttendanceRecordItem | null>(null);
    const [recordToDelete, setRecordToDelete] =
        useState<AttendanceRecordItem | null>(null);

    const navigateWithFilters = useCallback(
        (nextFilters: Record<string, any>) => {
            const cleaned: Record<string, any> = {};
            Object.entries(nextFilters).forEach(([key, val]) => {
                if (
                    val !== undefined &&
                    val !== null &&
                    val !== '' &&
                    val !== 'all'
                ) {
                    cleaned[key] = val;
                }
            });

            if (nextFilters.date_from === '') {
                cleaned.date_from = '';
            }

            if (nextFilters.date_to === '') {
                cleaned.date_to = '';
            }

            router.get(payrollVacationsIndex().url, cleaned, {
                preserveState: true,
                replace: true,
                onStart: () => setIsTableLoading(true),
                onFinish: () => setIsTableLoading(false),
            });
        },
        [],
    );

    const handleFilterChange = useCallback(
        (key: string, value: string | number) => {
            navigateWithFilters({
                ...filters,
                [key]: value,
                page: 1,
            });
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

    const hasActiveFilters = Boolean(
        filters.search ||
        filters.user_id ||
        (filters.vacation_approved && filters.vacation_approved !== 'all') ||
        filters.date_from ||
        filters.date_to,
    );

    const handleClearFilters = () => {
        setSearch('');
        debouncedSearch.cancel();
        navigateWithFilters({
            date_from: '',
            date_to: '',
            per_page: filters.per_page || 15,
        });
    };

    const handleInspectUser = (userId: number) => {
        setActiveTab('records');
        handleFilterChange('user_id', String(userId));
    };

    const confirmDelete = () => {
        if (!recordToDelete) {
            return;
        }

        router.delete(destroyAttendance(recordToDelete.id).url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Registro de vacaciones eliminado.');
                setRecordToDelete(null);
            },
            onError: () => {
                toast.error('No se pudo eliminar el registro de vacaciones.');
            },
        });
    };

    return (
        <>
            <Head title="Vacaciones" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                {/* Header */}
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <CalendarOff className="h-6 w-6 text-primary" />
                            <h1 className="text-2xl font-bold tracking-tight">
                                Vacaciones
                            </h1>
                        </div>
                        <p className="text-muted-foreground">
                            Consulte y administre las vacaciones registradas por
                            colaborador.
                        </p>
                    </div>

                    {canManage && (
                        <div className="flex flex-wrap gap-2">
                            <Button
                                onClick={() => setVacationSheetOpen(true)}
                                className="h-10 w-full px-5 text-sm md:w-auto"
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                Registrar Vacaciones
                            </Button>
                        </div>
                    )}
                </div>

                {/* KPI Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Días Registrados
                            </CardTitle>
                            <CalendarDays className="h-4 w-4 text-primary" />
                        </CardHeader>
                        <CardContent>
                            <div className="font-mono text-2xl font-bold whitespace-nowrap text-foreground">
                                {summaryTotals.total_records}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {summaryTotals.unique_users_count}{' '}
                                colaborador(es) en filtro
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Total Horas
                            </CardTitle>
                            <Clock className="h-4 w-4 text-primary" />
                        </CardHeader>
                        <CardContent>
                            <div className="font-mono text-2xl font-bold whitespace-nowrap text-primary">
                                {formatHours(summaryTotals.total_hours)}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Horas acumuladas en el filtro
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Vacaciones Pagadas
                            </CardTitle>
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        </CardHeader>
                        <CardContent>
                            <div className="font-mono text-2xl font-bold whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                                {formatHours(summaryTotals.paid_hours)}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {summaryTotals.paid_count} registro(s) aprobados
                                para pago
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Vacaciones No Pagadas
                            </CardTitle>
                            <Users className="h-4 w-4 text-amber-500" />
                        </CardHeader>
                        <CardContent>
                            <div className="font-mono text-2xl font-bold whitespace-nowrap text-amber-600 dark:text-amber-400">
                                {formatHours(summaryTotals.unpaid_hours)}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {summaryTotals.unpaid_count} registro(s) sin
                                pago en planilla
                            </p>
                        </CardContent>
                    </Card>
                </div>

                {/* Two-tier Filters */}
                <div className="flex w-full flex-col gap-4">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
                        <div className="relative flex-1">
                            <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Buscar por nombre, correo, código o notas..."
                                className="h-10 w-full pr-8 pl-8"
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
                                    className="absolute top-2.5 right-2.5 text-muted-foreground transition-colors hover:text-foreground"
                                    title="Limpiar búsqueda"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>

                        <div className="w-full sm:max-w-[300px]">
                            <DateRangePicker
                                cookieKey="date_filter_vacations"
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

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                        <FormCombobox
                            options={userOptions}
                            value={filters.user_id || 'all'}
                            onChange={(val) =>
                                handleFilterChange('user_id', val)
                            }
                            placeholder="Todos los colaboradores"
                        />

                        <Select
                            value={filters.vacation_approved || 'all'}
                            onValueChange={(val) =>
                                handleFilterChange('vacation_approved', val)
                            }
                        >
                            <SelectTrigger className="h-10">
                                <SelectValue placeholder="Estado de pago" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">
                                    Todos los estados de pago
                                </SelectItem>
                                <SelectItem value="paid">
                                    Vacaciones Pagadas
                                </SelectItem>
                                <SelectItem value="unpaid">
                                    Vacaciones No Pagadas
                                </SelectItem>
                            </SelectContent>
                        </Select>

                        <div className="flex items-center justify-end">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={handleClearFilters}
                                disabled={!hasActiveFilters}
                                className="h-10 w-full md:w-auto"
                            >
                                <X className="mr-2 h-4 w-4" />
                                Limpiar filtros
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Tabs: Detailed History vs Per-User Summary */}
                <Tabs
                    value={activeTab}
                    onValueChange={(val) =>
                        setActiveTab(val as 'records' | 'by_user')
                    }
                    className="space-y-4"
                >
                    <TabsList>
                        <TabsTrigger value="records" className="gap-2">
                            <CalendarDays className="h-4 w-4" />
                            Historial de Vacaciones
                            <Badge
                                variant="secondary"
                                className="ml-1 rounded-full px-2 py-0 text-[10px]"
                            >
                                {records.total}
                            </Badge>
                        </TabsTrigger>
                        <TabsTrigger value="by_user" className="gap-2">
                            <Users className="h-4 w-4" />
                            Resumen por Usuario
                            <Badge
                                variant="secondary"
                                className="ml-1 rounded-full px-2 py-0 text-[10px]"
                            >
                                {userSummaries.length}
                            </Badge>
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="records" className="space-y-4">
                        <div className="relative overflow-hidden rounded-md border bg-card">
                            {isTableLoading && (
                                <div className="absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden bg-primary/20">
                                    <div className="h-full w-full animate-pulse bg-primary" />
                                </div>
                            )}

                            <div
                                className={
                                    isTableLoading
                                        ? 'pointer-events-none opacity-60 transition-opacity'
                                        : 'transition-opacity'
                                }
                            >
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead className="w-[120px]">
                                                Fecha
                                            </TableHead>
                                            <TableHead>Colaborador</TableHead>
                                            <TableHead className="text-right">
                                                Horas
                                            </TableHead>
                                            <TableHead>
                                                Estado de Pago
                                            </TableHead>
                                            <TableHead>Notas</TableHead>
                                            {canManage && (
                                                <TableHead className="w-[80px] text-right">
                                                    Acciones
                                                </TableHead>
                                            )}
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {records.data.length === 0 ? (
                                            <TableRow>
                                                <TableCell
                                                    colSpan={canManage ? 6 : 5}
                                                    className="h-24 text-center text-muted-foreground"
                                                >
                                                    No se encontraron vacaciones
                                                    registradas para los filtros
                                                    seleccionados.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            records.data.map((rec) => (
                                                <TableRow
                                                    key={rec.id}
                                                    className="h-12"
                                                >
                                                    <TableCell className="font-mono text-xs font-medium whitespace-nowrap">
                                                        {formatDateLabel(
                                                            rec.work_date,
                                                        )}
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex flex-col">
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-sm font-medium text-foreground">
                                                                    {rec.user
                                                                        ?.name ||
                                                                        'Usuario'}
                                                                </span>
                                                                {rec.user
                                                                    ?.employee_code && (
                                                                    <span className="rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary">
                                                                        {
                                                                            rec
                                                                                .user
                                                                                .employee_code
                                                                        }
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {rec.user
                                                                ?.email && (
                                                                <span className="text-xs text-muted-foreground">
                                                                    {
                                                                        rec.user
                                                                            .email
                                                                    }
                                                                </span>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="text-right font-mono text-sm font-semibold whitespace-nowrap text-primary">
                                                        {formatHours(
                                                            rec.vacation_hours,
                                                        )}
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex flex-col gap-0.5">
                                                            <div>
                                                                {rec.vacation_approved ? (
                                                                    <Badge className="gap-1 rounded-full bg-emerald-100 text-[10px] font-medium text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300">
                                                                        <CheckCircle2 className="h-3 w-3" />
                                                                        Pagada
                                                                    </Badge>
                                                                ) : (
                                                                    <Badge
                                                                        variant="outline"
                                                                        className="gap-1 rounded-full border-amber-300 bg-amber-50 text-[10px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                                                    >
                                                                        <Clock className="h-3 w-3" />
                                                                        No
                                                                        pagada
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                            {rec.vacation_approved &&
                                                                rec.vacation_approved_by && (
                                                                    <span className="text-[11px] text-muted-foreground">
                                                                        Aprobó:{' '}
                                                                        {
                                                                            rec
                                                                                .vacation_approved_by
                                                                                .name
                                                                        }
                                                                    </span>
                                                                )}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="max-w-[280px]">
                                                        <span className="line-clamp-2 text-xs text-muted-foreground">
                                                            {rec.notes || '—'}
                                                        </span>
                                                    </TableCell>
                                                    {canManage && (
                                                        <TableCell className="text-right">
                                                            <DropdownMenu>
                                                                <DropdownMenuTrigger
                                                                    asChild
                                                                >
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        className="h-8 w-8"
                                                                        title="Acciones"
                                                                    >
                                                                        <MoreVertical className="h-4 w-4" />
                                                                    </Button>
                                                                </DropdownMenuTrigger>
                                                                <DropdownMenuContent align="end">
                                                                    <DropdownMenuItem
                                                                        className="cursor-pointer"
                                                                        onClick={() => {
                                                                            setSelectedRecord(
                                                                                rec,
                                                                            );
                                                                            setEditSheetOpen(
                                                                                true,
                                                                            );
                                                                        }}
                                                                    >
                                                                        <Edit2 className="mr-2 h-4 w-4" />
                                                                        <span>
                                                                            Editar
                                                                        </span>
                                                                    </DropdownMenuItem>
                                                                    <DropdownMenuSeparator />
                                                                    <DropdownMenuItem
                                                                        className="cursor-pointer text-destructive focus:text-destructive"
                                                                        onClick={() =>
                                                                            setRecordToDelete(
                                                                                rec,
                                                                            )
                                                                        }
                                                                    >
                                                                        <Trash2 className="mr-2 h-4 w-4" />
                                                                        <span>
                                                                            Eliminar
                                                                        </span>
                                                                    </DropdownMenuItem>
                                                                </DropdownMenuContent>
                                                            </DropdownMenu>
                                                        </TableCell>
                                                    )}
                                                </TableRow>
                                            ))
                                        )}
                                    </TableBody>
                                </Table>
                            </div>
                        </div>

                        <Pagination
                            links={records.links}
                            meta={{
                                from: records.from,
                                to: records.to,
                                total: records.total,
                            }}
                            perPageOptions={[10, 15, 25, 50, 100]}
                            currentPerPage={filters.per_page || 15}
                            onPerPageChange={(val) =>
                                handleFilterChange('per_page', val)
                            }
                        />
                    </TabsContent>

                    <TabsContent value="by_user">
                        <div className="rounded-md border bg-card">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-[100px]">
                                            Código
                                        </TableHead>
                                        <TableHead>Colaborador</TableHead>
                                        <TableHead className="text-right">
                                            Días
                                        </TableHead>
                                        <TableHead className="text-right">
                                            Horas Pagadas
                                        </TableHead>
                                        <TableHead className="text-right">
                                            Horas No Pagadas
                                        </TableHead>
                                        <TableHead className="text-right">
                                            Total Horas
                                        </TableHead>
                                        <TableHead>Última Fecha</TableHead>
                                        <TableHead className="text-right">
                                            Detalle
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {userSummaries.length === 0 ? (
                                        <TableRow>
                                            <TableCell
                                                colSpan={8}
                                                className="h-24 text-center text-muted-foreground"
                                            >
                                                No hay colaboradores con
                                                vacaciones en los filtros
                                                actuales.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        userSummaries.map((item) => (
                                            <TableRow
                                                key={item.user_id}
                                                className="h-12"
                                            >
                                                <TableCell>
                                                    {item.employee_code ? (
                                                        <span className="rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono text-xs font-bold text-primary">
                                                            {item.employee_code}
                                                        </span>
                                                    ) : (
                                                        <span className="text-xs text-muted-foreground">
                                                            —
                                                        </span>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex flex-col">
                                                        <span className="text-sm font-medium text-foreground">
                                                            {item.name}
                                                        </span>
                                                        {item.email && (
                                                            <span className="text-xs text-muted-foreground">
                                                                {item.email}
                                                            </span>
                                                        )}
                                                    </div>
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-sm font-semibold whitespace-nowrap">
                                                    {item.total_days}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-sm whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                                                    {formatHours(
                                                        item.paid_hours,
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-sm whitespace-nowrap text-amber-600 dark:text-amber-400">
                                                    {formatHours(
                                                        item.unpaid_hours,
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-sm font-bold whitespace-nowrap text-primary">
                                                    {formatHours(
                                                        item.total_hours,
                                                    )}
                                                </TableCell>
                                                <TableCell className="font-mono text-xs whitespace-nowrap text-muted-foreground">
                                                    {formatDateLabel(
                                                        item.last_vacation_date,
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-right">
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-8 gap-1.5 text-xs"
                                                        onClick={() =>
                                                            handleInspectUser(
                                                                item.user_id,
                                                            )
                                                        }
                                                    >
                                                        <Filter className="h-3.5 w-3.5" />
                                                        Ver historial
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>
                        </div>
                    </TabsContent>
                </Tabs>
            </div>

            {canManage && (
                <>
                    <VacationBulkSheet
                        open={vacationSheetOpen}
                        onOpenChange={setVacationSheetOpen}
                        users={users}
                    />

                    <AttendanceFormSheet
                        open={editSheetOpen}
                        onOpenChange={(open) => {
                            setEditSheetOpen(open);

                            if (!open) {
                                setSelectedRecord(null);
                            }
                        }}
                        users={users}
                        record={selectedRecord}
                    />
                </>
            )}

            <AlertDialog
                open={recordToDelete !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setRecordToDelete(null);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Eliminar registro de vacaciones?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se eliminará el registro de vacaciones de{' '}
                            <strong>{recordToDelete?.user?.name}</strong> del{' '}
                            <strong className="font-mono">
                                {formatDateLabel(recordToDelete?.work_date)}
                            </strong>{' '}
                            ({formatHours(recordToDelete?.vacation_hours)}).
                            Esta acción no se puede deshacer.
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
