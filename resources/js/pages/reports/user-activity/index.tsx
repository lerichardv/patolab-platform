import { Deferred, Head, router } from '@inertiajs/react';
import { format, parseISO } from 'date-fns';
import debounce from 'lodash/debounce';
import {
    Activity,
    ArrowRight,
    ChevronDown,
    ChevronUp,
    Clock,
    Eye,
    FileSpreadsheet,
    Filter,
    Layers,
    Search,
    Users,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    exportMethod as exportUserActivity,
    index as userActivityIndex,
} from '@/actions/App/Http/Controllers/Reports/UserActivityReportController';
import { DateRangePicker } from '@/components/date-range-picker';
import { FormCombobox } from '@/components/form-combobox';
import HeadingSheet from '@/components/heading-sheet';
import { Pagination } from '@/components/pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

interface UserOption {
    id: number;
    name: string;
    employee_code: string | null;
    role_name: string | null;
    active: boolean;
}

interface ModuleOption {
    value: string;
    label: string;
}

interface EventChangeItem {
    column: string;
    column_label: string;
    old_value: string | null;
    new_value: string | null;
    change_description: string | null;
    is_html: boolean;
}

interface ActivityEventItem {
    id: string;
    audit_session_code: string;
    event_at: string;
    user_id: number;
    user_name: string;
    employee_code: string | null;
    user_role: string | null;
    action: 'create' | 'update' | 'delete' | string;
    action_label: string;
    table_name: string;
    row_id: number;
    module: string;
    module_label: string;
    entity_label: string;
    record_reference: string;
    origin: string;
    origin_label: string;
    fields_count: number;
    summary: string;
    changes: EventChangeItem[];
}

interface PaginatedEvents {
    data: ActivityEventItem[];
    links: Array<{
        url: string | null;
        label: string;
        active: boolean;
    }>;
    from: number | null;
    to: number | null;
    total: number;
}

interface AttendanceContextItem {
    id: number;
    user_id: number;
    user_name: string;
    employee_code: string | null;
    work_date: string;
    clock_in_at: string | null;
    clock_out_at: string | null;
    clock_in_formatted: string | null;
    clock_out_formatted: string | null;
    regular_hours: number;
    overtime_total_hours: number;
    overtime_25_hours: number;
    overtime_50_hours: number;
    overtime_75_hours: number;
    overtime_100_hours: number;
    is_holiday: boolean;
    is_sunday: boolean;
    notes: string | null;
}

interface ReportPayload {
    events: PaginatedEvents;
    kpis: {
        total_events: number;
        creates_count: number;
        updates_count: number;
        deletes_count: number;
        first_event_at: string | null;
        last_event_at: string | null;
        active_span_minutes: number | null;
        active_users_count: number;
        top_module_label: string | null;
        total_overtime_hours: number;
        total_regular_hours: number;
    };
    attendance_records: AttendanceContextItem[];
}

interface Filters {
    user_id: string;
    date_from: string;
    date_to: string;
    time_from: string;
    time_to: string;
    daily_time_window: boolean;
    module: string;
    action: string;
    search: string;
    per_page: number;
}

interface Props {
    filters: Filters;
    users: UserOption[];
    moduleOptions: ModuleOption[];
    report?: ReportPayload;
}

function formatDateTimeParts(dateStr: string): { date: string; time: string } {
    try {
        const parsed = parseISO(dateStr.replace(' ', 'T'));

        return {
            date: format(parsed, 'dd/MM/yyyy'),
            time: format(parsed, 'hh:mm:ss a'),
        };
    } catch {
        return { date: dateStr, time: '' };
    }
}

function formatWorkDate(dateStr: string): string {
    try {
        return format(parseISO(`${dateStr}T12:00:00`), 'dd/MM/yyyy');
    } catch {
        return dateStr;
    }
}

function formatDurationMinutes(minutes: number | null): string {
    if (minutes === null) {
        return '—';
    }

    if (minutes < 60) {
        return `${minutes} min`;
    }

    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;

    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function formatHours(hours: number): string {
    return `${hours.toFixed(2)}h`;
}

function getActionBadgeClass(action: string): string {
    switch (action) {
        case 'create':
            return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300';
        case 'update':
            return 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-300';
        case 'delete':
            return 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300';
        default:
            return 'border-border bg-muted text-muted-foreground';
    }
}

function UserActivitySkeleton() {
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((item) => (
                    <Skeleton key={item} className="h-24 rounded-xl" />
                ))}
            </div>
            <Skeleton className="h-96 rounded-md" />
        </div>
    );
}

export default function UserActivityReportIndex({
    filters,
    users,
    moduleOptions,
    report,
}: Props) {
    const [search, setSearch] = useState(filters.search || '');
    const [timeFrom, setTimeFrom] = useState(filters.time_from || '00:00');
    const [timeTo, setTimeTo] = useState(filters.time_to || '23:59');
    const [isTableLoading, setIsTableLoading] = useState(false);
    const [selectedEvent, setSelectedEvent] =
        useState<ActivityEventItem | null>(null);
    const [showAttendancePanel, setShowAttendancePanel] = useState(true);

    const navigateWithFilters = useCallback(
        (nextFilters: Partial<Filters>) => {
            const merged: Record<string, string | number | boolean> = {
                user_id: nextFilters.user_id ?? filters.user_id,
                date_from: nextFilters.date_from ?? filters.date_from,
                date_to: nextFilters.date_to ?? filters.date_to,
                time_from: nextFilters.time_from ?? filters.time_from,
                time_to: nextFilters.time_to ?? filters.time_to,
                daily_time_window:
                    nextFilters.daily_time_window ?? filters.daily_time_window,
                module: nextFilters.module ?? filters.module,
                action: nextFilters.action ?? filters.action,
                search: nextFilters.search ?? filters.search,
                per_page: nextFilters.per_page ?? filters.per_page,
            };

            if (merged.user_id === 'all') {
                delete merged.user_id;
            }

            if (merged.module === 'all') {
                delete merged.module;
            }

            if (merged.action === 'all') {
                delete merged.action;
            }

            if (!merged.search) {
                delete merged.search;
            }

            if (!merged.daily_time_window) {
                delete merged.daily_time_window;
            }

            setIsTableLoading(true);
            router.get(userActivityIndex.url(), merged, {
                preserveState: true,
                replace: true,
                onFinish: () => setIsTableLoading(false),
            });
        },
        [filters],
    );

    const debouncedSearch = useMemo(
        () =>
            debounce((val: string) => {
                navigateWithFilters({ search: val });
            }, 350),
        [navigateWithFilters],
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
            ...users.map((user) => ({
                label: user.employee_code
                    ? `${user.name} (${user.employee_code})`
                    : user.name,
                value: String(user.id),
            })),
        ],
        [users],
    );

    const applyTimePreset = (
        from: string,
        to: string,
        dailyWindow = filters.date_from !== filters.date_to,
    ) => {
        setTimeFrom(from);
        setTimeTo(to);
        navigateWithFilters({
            time_from: from,
            time_to: to,
            daily_time_window:
                from === '00:00' && to === '23:59' ? false : dailyWindow,
        });
    };

    const handleClearFilters = () => {
        const today = format(new Date(), 'yyyy-MM-dd');
        setSearch('');
        setTimeFrom('00:00');
        setTimeTo('23:59');
        navigateWithFilters({
            user_id: 'all',
            date_from: today,
            date_to: today,
            time_from: '00:00',
            time_to: '23:59',
            daily_time_window: false,
            module: 'all',
            action: 'all',
            search: '',
            per_page: 25,
        });
    };

    const handleInspectAttendanceDay = (record: AttendanceContextItem) => {
        const nextFrom = record.clock_in_at || '00:00';
        const nextTo = record.clock_out_at || '23:59';
        setTimeFrom(nextFrom);
        setTimeTo(nextTo);
        navigateWithFilters({
            user_id: String(record.user_id),
            date_from: record.work_date,
            date_to: record.work_date,
            time_from: nextFrom,
            time_to: nextTo,
            daily_time_window: false,
        });
    };

    const buildExportQuery = (): Record<string, string> => {
        const query: Record<string, string> = {
            date_from: filters.date_from,
            date_to: filters.date_to,
            time_from: filters.time_from,
            time_to: filters.time_to,
        };

        if (filters.user_id && filters.user_id !== 'all') {
            query.user_id = filters.user_id;
        }

        if (filters.daily_time_window) {
            query.daily_time_window = '1';
        }

        if (filters.module && filters.module !== 'all') {
            query.module = filters.module;
        }

        if (filters.action && filters.action !== 'all') {
            query.action = filters.action;
        }

        if (filters.search) {
            query.search = filters.search;
        }

        return query;
    };

    const isMultiDay = filters.date_from !== filters.date_to;
    const isFullDay =
        filters.time_from === '00:00' && filters.time_to === '23:59';

    return (
        <>
            <Head title="Reporte de Actividad por Usuario" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                {/* Header */}
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <Activity className="h-6 w-6 text-primary" />
                            <h1 className="text-2xl font-bold tracking-tight">
                                Actividad por Usuario
                            </h1>
                        </div>
                        <p className="text-muted-foreground">
                            Audite eventos y cambios realizados por usuario en
                            un rango de fechas y horas para validar horas
                            extras.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" className="h-10" asChild>
                            <a
                                href={exportUserActivity.url({
                                    query: buildExportQuery(),
                                })}
                            >
                                <FileSpreadsheet className="mr-2 h-4 w-4 text-primary" />
                                Exportar Excel
                            </a>
                        </Button>
                    </div>
                </div>

                {/* Filters (2 tiers) */}
                <div className="flex w-full flex-col gap-3 rounded-md border bg-card p-4">
                    {/* Tier 1: User, Date Range, Time Range */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
                        <div className="space-y-1.5 md:col-span-4">
                            <Label className="text-xs text-muted-foreground">
                                Colaborador
                            </Label>
                            <FormCombobox
                                options={userOptions}
                                value={filters.user_id || 'all'}
                                onChange={(val) =>
                                    navigateWithFilters({
                                        user_id: val || 'all',
                                    })
                                }
                                placeholder="Seleccionar colaborador..."
                            />
                        </div>

                        <div className="space-y-1.5 md:col-span-4">
                            <Label className="text-xs text-muted-foreground">
                                Rango de Fechas
                            </Label>
                            <DateRangePicker
                                value={{
                                    from: filters.date_from,
                                    to: filters.date_to,
                                }}
                                onChange={(range) =>
                                    navigateWithFilters({
                                        date_from: range.from,
                                        date_to: range.to,
                                    })
                                }
                            />
                        </div>

                        <div className="space-y-1.5 md:col-span-2">
                            <Label
                                htmlFor="activity-time-from"
                                className="text-xs text-muted-foreground"
                            >
                                Hora Inicio
                            </Label>
                            <Input
                                id="activity-time-from"
                                type="time"
                                className="h-10 font-mono"
                                value={timeFrom}
                                onChange={(e) => {
                                    const val = e.target.value || '00:00';
                                    setTimeFrom(val);
                                    navigateWithFilters({ time_from: val });
                                }}
                            />
                        </div>

                        <div className="space-y-1.5 md:col-span-2">
                            <Label
                                htmlFor="activity-time-to"
                                className="text-xs text-muted-foreground"
                            >
                                Hora Fin
                            </Label>
                            <Input
                                id="activity-time-to"
                                type="time"
                                className="h-10 font-mono"
                                value={timeTo}
                                onChange={(e) => {
                                    const val = e.target.value || '23:59';
                                    setTimeTo(val);
                                    navigateWithFilters({ time_to: val });
                                }}
                            />
                        </div>
                    </div>

                    {/* Quick Time Presets + Daily Window Switch */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border/60 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="mr-1 flex items-center gap-1 text-xs text-muted-foreground">
                                <Clock className="h-3.5 w-3.5" />
                                Franjas rápidas:
                            </span>
                            <Button
                                type="button"
                                size="sm"
                                variant={isFullDay ? 'secondary' : 'ghost'}
                                className="h-7 px-2.5 text-xs"
                                onClick={() =>
                                    applyTimePreset('00:00', '23:59', false)
                                }
                            >
                                Todo el día
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={
                                    filters.time_from === '17:00' &&
                                    filters.time_to === '23:59'
                                        ? 'secondary'
                                        : 'ghost'
                                }
                                className="h-7 px-2.5 text-xs"
                                onClick={() =>
                                    applyTimePreset('17:00', '23:59')
                                }
                            >
                                Extra tarde (17:00 - 23:59)
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={
                                    filters.time_from === '19:00' &&
                                    filters.time_to === '23:59'
                                        ? 'secondary'
                                        : 'ghost'
                                }
                                className="h-7 px-2.5 text-xs"
                                onClick={() =>
                                    applyTimePreset('19:00', '23:59')
                                }
                            >
                                Nocturno (19:00 - 23:59)
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={
                                    filters.time_from === '05:00' &&
                                    filters.time_to === '08:00'
                                        ? 'secondary'
                                        : 'ghost'
                                }
                                className="h-7 px-2.5 text-xs"
                                onClick={() =>
                                    applyTimePreset('05:00', '08:00')
                                }
                            >
                                Antes de turno (05:00 - 08:00)
                            </Button>
                        </div>

                        {isMultiDay && !isFullDay && (
                            <div className="flex items-center gap-2">
                                <Switch
                                    id="daily-time-window"
                                    checked={filters.daily_time_window}
                                    onCheckedChange={(checked) =>
                                        navigateWithFilters({
                                            daily_time_window: checked,
                                        })
                                    }
                                />
                                <Label
                                    htmlFor="daily-time-window"
                                    className="cursor-pointer text-xs text-muted-foreground"
                                >
                                    Aplicar horario ({filters.time_from} -{' '}
                                    {filters.time_to}) en cada día
                                </Label>
                            </div>
                        )}
                    </div>

                    {/* Tier 2: Search, Module, Action, Per Page, Clear */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
                        <div className="relative lg:col-span-4">
                            <Search className="absolute top-3 left-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Buscar por valor, código, campo o usuario..."
                                className="h-10 pr-8 pl-8"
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
                                        navigateWithFilters({ search: '' });
                                    }}
                                    className="absolute top-3 right-2.5 text-muted-foreground hover:text-foreground"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>

                        <div className="lg:col-span-3">
                            <Select
                                value={filters.module || 'all'}
                                onValueChange={(val) =>
                                    navigateWithFilters({ module: val })
                                }
                            >
                                <SelectTrigger className="h-10">
                                    <SelectValue placeholder="Módulo" />
                                </SelectTrigger>
                                <SelectContent>
                                    {moduleOptions.map((opt) => (
                                        <SelectItem
                                            key={opt.value}
                                            value={opt.value}
                                        >
                                            {opt.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="lg:col-span-2">
                            <Select
                                value={filters.action || 'all'}
                                onValueChange={(val) =>
                                    navigateWithFilters({ action: val })
                                }
                            >
                                <SelectTrigger className="h-10">
                                    <SelectValue placeholder="Acción" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">
                                        Todas las acciones
                                    </SelectItem>
                                    <SelectItem value="create">
                                        Creaciones
                                    </SelectItem>
                                    <SelectItem value="update">
                                        Actualizaciones
                                    </SelectItem>
                                    <SelectItem value="delete">
                                        Eliminaciones
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="lg:col-span-1">
                            <Select
                                value={String(filters.per_page || 25)}
                                onValueChange={(val) =>
                                    navigateWithFilters({
                                        per_page: Number(val),
                                    })
                                }
                            >
                                <SelectTrigger className="h-10">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="25">25</SelectItem>
                                    <SelectItem value="50">50</SelectItem>
                                    <SelectItem value="100">100</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="flex justify-end lg:col-span-2">
                            <Button
                                type="button"
                                variant="outline"
                                className="h-10 w-full"
                                onClick={handleClearFilters}
                            >
                                <X className="mr-1.5 h-4 w-4" />
                                Limpiar
                            </Button>
                        </div>
                    </div>
                </div>

                <Deferred data="report" fallback={<UserActivitySkeleton />}>
                    {report && (
                        <>
                            {/* KPI Cards */}
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                <Card>
                                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                                        <CardTitle className="text-xs font-medium text-muted-foreground">
                                            Total de Eventos
                                        </CardTitle>
                                        <Activity className="h-4 w-4 text-primary" />
                                    </CardHeader>
                                    <CardContent>
                                        <div className="font-mono text-2xl font-bold text-nowrap">
                                            {report.kpis.total_events.toLocaleString(
                                                'es-HN',
                                            )}
                                        </div>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            {report.kpis.creates_count} creac. ·{' '}
                                            {report.kpis.updates_count} edic. ·{' '}
                                            {report.kpis.deletes_count} elim.
                                        </p>
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                                        <CardTitle className="text-xs font-medium text-muted-foreground">
                                            Ventana Activa Observada
                                        </CardTitle>
                                        <Clock className="h-4 w-4 text-primary" />
                                    </CardHeader>
                                    <CardContent>
                                        <div className="font-mono text-lg font-bold text-nowrap">
                                            {report.kpis.first_event_at &&
                                            report.kpis.last_event_at ? (
                                                <span>
                                                    {
                                                        formatDateTimeParts(
                                                            report.kpis
                                                                .first_event_at,
                                                        ).time
                                                    }{' '}
                                                    –{' '}
                                                    {
                                                        formatDateTimeParts(
                                                            report.kpis
                                                                .last_event_at,
                                                        ).time
                                                    }
                                                </span>
                                            ) : (
                                                'Sin actividad'
                                            )}
                                        </div>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            Lapso entre primer y último evento:{' '}
                                            <span className="font-mono font-medium text-foreground">
                                                {formatDurationMinutes(
                                                    report.kpis
                                                        .active_span_minutes,
                                                )}
                                            </span>
                                        </p>
                                    </CardContent>
                                </Card>

                                <Card className="border-primary/30 bg-primary/5">
                                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                                        <CardTitle className="text-xs font-medium text-primary">
                                            Horas Extras en Asistencia
                                        </CardTitle>
                                        <Filter className="h-4 w-4 text-primary" />
                                    </CardHeader>
                                    <CardContent>
                                        <div className="font-mono text-2xl font-bold text-nowrap text-primary">
                                            {formatHours(
                                                report.kpis
                                                    .total_overtime_hours,
                                            )}
                                        </div>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            Regulares marcadas:{' '}
                                            <span className="font-mono font-medium text-foreground">
                                                {formatHours(
                                                    report.kpis
                                                        .total_regular_hours,
                                                )}
                                            </span>
                                        </p>
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                                        <CardTitle className="text-xs font-medium text-muted-foreground">
                                            Alcance / Módulo Principal
                                        </CardTitle>
                                        <Users className="h-4 w-4 text-primary" />
                                    </CardHeader>
                                    <CardContent>
                                        <div className="font-mono text-2xl font-bold text-nowrap">
                                            {report.kpis.active_users_count}{' '}
                                            <span className="font-sans text-sm font-normal text-muted-foreground">
                                                usuario(s)
                                            </span>
                                        </div>
                                        <p className="mt-1 truncate text-xs text-muted-foreground">
                                            Mayor actividad:{' '}
                                            <span className="font-medium text-foreground">
                                                {report.kpis.top_module_label ||
                                                    '—'}
                                            </span>
                                        </p>
                                    </CardContent>
                                </Card>
                            </div>

                            {/* Attendance & Overtime Cross-Check Panel */}
                            {report.attendance_records.length > 0 && (
                                <div className="rounded-md border bg-card">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setShowAttendancePanel(
                                                (prev) => !prev,
                                            )
                                        }
                                        className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-muted/30"
                                    >
                                        <div className="flex items-center gap-2">
                                            <Clock className="h-4 w-4 text-primary" />
                                            <span className="text-sm font-semibold">
                                                Marcaciones y Horas Extras en el
                                                Rango
                                            </span>
                                            <Badge
                                                variant="secondary"
                                                className="font-mono text-xs"
                                            >
                                                {
                                                    report.attendance_records
                                                        .length
                                                }
                                            </Badge>
                                        </div>
                                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <span>
                                                {showAttendancePanel
                                                    ? 'Ocultar'
                                                    : 'Mostrar'}
                                            </span>
                                            {showAttendancePanel ? (
                                                <ChevronUp className="h-4 w-4" />
                                            ) : (
                                                <ChevronDown className="h-4 w-4" />
                                            )}
                                        </div>
                                    </button>

                                    {showAttendancePanel && (
                                        <div className="overflow-x-auto border-t">
                                            <Table>
                                                <TableHeader>
                                                    <TableRow className="bg-muted/40">
                                                        <TableHead>
                                                            Fecha
                                                        </TableHead>
                                                        <TableHead>
                                                            Colaborador
                                                        </TableHead>
                                                        <TableHead className="text-center whitespace-nowrap">
                                                            Entrada
                                                        </TableHead>
                                                        <TableHead className="text-center whitespace-nowrap">
                                                            Salida
                                                        </TableHead>
                                                        <TableHead className="text-right whitespace-nowrap">
                                                            Regulares
                                                        </TableHead>
                                                        <TableHead className="text-right whitespace-nowrap">
                                                            Horas Extras
                                                        </TableHead>
                                                        <TableHead className="text-right">
                                                            Validar
                                                        </TableHead>
                                                    </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                    {report.attendance_records.map(
                                                        (rec) => (
                                                            <TableRow
                                                                key={rec.id}
                                                            >
                                                                <TableCell className="font-mono text-xs text-nowrap">
                                                                    {formatWorkDate(
                                                                        rec.work_date,
                                                                    )}
                                                                </TableCell>
                                                                <TableCell>
                                                                    <div className="text-sm font-medium">
                                                                        {
                                                                            rec.user_name
                                                                        }
                                                                    </div>
                                                                    {rec.employee_code && (
                                                                        <div className="font-mono text-xs text-muted-foreground">
                                                                            {
                                                                                rec.employee_code
                                                                            }
                                                                        </div>
                                                                    )}
                                                                </TableCell>
                                                                <TableCell className="text-center font-mono text-xs text-nowrap">
                                                                    {rec.clock_in_formatted ||
                                                                        '—'}
                                                                </TableCell>
                                                                <TableCell className="text-center font-mono text-xs text-nowrap">
                                                                    {rec.clock_out_formatted ||
                                                                        '—'}
                                                                </TableCell>
                                                                <TableCell className="text-right font-mono text-xs text-nowrap">
                                                                    {formatHours(
                                                                        rec.regular_hours,
                                                                    )}
                                                                </TableCell>
                                                                <TableCell className="text-right font-mono text-xs text-nowrap">
                                                                    {rec.overtime_total_hours >
                                                                    0 ? (
                                                                        <Badge
                                                                            variant="outline"
                                                                            className="border-amber-300 bg-amber-50 font-mono text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                                                        >
                                                                            {formatHours(
                                                                                rec.overtime_total_hours,
                                                                            )}
                                                                        </Badge>
                                                                    ) : (
                                                                        <span className="text-muted-foreground">
                                                                            0.00h
                                                                        </span>
                                                                    )}
                                                                </TableCell>
                                                                <TableCell className="text-right">
                                                                    <Button
                                                                        type="button"
                                                                        variant="outline"
                                                                        size="sm"
                                                                        className="h-8 text-xs"
                                                                        onClick={() =>
                                                                            handleInspectAttendanceDay(
                                                                                rec,
                                                                            )
                                                                        }
                                                                    >
                                                                        Ver
                                                                        actividad
                                                                        <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                                                                    </Button>
                                                                </TableCell>
                                                            </TableRow>
                                                        ),
                                                    )}
                                                </TableBody>
                                            </Table>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Activity Timeline Table */}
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
                                        <TableRow className="bg-muted/40">
                                            <TableHead className="whitespace-nowrap">
                                                Fecha y Hora
                                            </TableHead>
                                            <TableHead>Colaborador</TableHead>
                                            <TableHead>Acción</TableHead>
                                            <TableHead>
                                                Módulo / Registro
                                            </TableHead>
                                            <TableHead>
                                                Resumen de Actividad
                                            </TableHead>
                                            <TableHead className="text-right">
                                                Detalle
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {report.events.data.length === 0 ? (
                                            <TableRow>
                                                <TableCell
                                                    colSpan={6}
                                                    className="py-12 text-center"
                                                >
                                                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                                                        <Activity className="h-8 w-8 opacity-40" />
                                                        <p className="text-sm font-medium text-foreground">
                                                            No se encontraron
                                                            actividades en este
                                                            rango
                                                        </p>
                                                        <p className="text-xs">
                                                            Ajuste las fechas,
                                                            el horario o el
                                                            colaborador
                                                            seleccionado.
                                                        </p>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            report.events.data.map((event) => {
                                                const dt = formatDateTimeParts(
                                                    event.event_at,
                                                );

                                                return (
                                                    <TableRow
                                                        key={event.id}
                                                        className="cursor-pointer hover:bg-muted/30"
                                                        onClick={() =>
                                                            setSelectedEvent(
                                                                event,
                                                            )
                                                        }
                                                    >
                                                        <TableCell className="text-nowrap">
                                                            <div className="font-mono text-xs font-semibold text-foreground">
                                                                {dt.time}
                                                            </div>
                                                            <div className="font-mono text-[11px] text-muted-foreground">
                                                                {dt.date}
                                                            </div>
                                                        </TableCell>

                                                        <TableCell>
                                                            <div className="text-sm font-medium">
                                                                {
                                                                    event.user_name
                                                                }
                                                            </div>
                                                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                                                {event.employee_code && (
                                                                    <span className="font-mono">
                                                                        {
                                                                            event.employee_code
                                                                        }
                                                                    </span>
                                                                )}
                                                                {event.user_role && (
                                                                    <span>
                                                                        ·{' '}
                                                                        {
                                                                            event.user_role
                                                                        }
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </TableCell>

                                                        <TableCell>
                                                            <Badge
                                                                variant="outline"
                                                                className={cn(
                                                                    'text-xs font-medium',
                                                                    getActionBadgeClass(
                                                                        event.action,
                                                                    ),
                                                                )}
                                                            >
                                                                {
                                                                    event.action_label
                                                                }
                                                            </Badge>
                                                        </TableCell>

                                                        <TableCell>
                                                            <div className="flex flex-wrap items-center gap-1.5">
                                                                <Badge
                                                                    variant="secondary"
                                                                    className="text-[11px]"
                                                                >
                                                                    {
                                                                        event.module_label
                                                                    }
                                                                </Badge>
                                                                <span className="font-mono text-xs font-bold text-primary">
                                                                    {
                                                                        event.record_reference
                                                                    }
                                                                </span>
                                                            </div>
                                                            <div className="mt-0.5 text-xs text-muted-foreground">
                                                                {
                                                                    event.entity_label
                                                                }
                                                            </div>
                                                        </TableCell>

                                                        <TableCell className="max-w-[380px]">
                                                            <div className="truncate text-sm text-foreground">
                                                                {event.summary}
                                                            </div>
                                                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                                                                <span>
                                                                    {
                                                                        event.fields_count
                                                                    }{' '}
                                                                    campo(s)
                                                                </span>
                                                                {event.origin !==
                                                                    'system' && (
                                                                    <span>
                                                                        ·{' '}
                                                                        {
                                                                            event.origin_label
                                                                        }
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </TableCell>

                                                        <TableCell
                                                            className="text-right"
                                                            onClick={(e) =>
                                                                e.stopPropagation()
                                                            }
                                                        >
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon"
                                                                className="h-8 w-8"
                                                                onClick={() =>
                                                                    setSelectedEvent(
                                                                        event,
                                                                    )
                                                                }
                                                                title="Ver detalle de cambios"
                                                            >
                                                                <Eye className="h-4 w-4" />
                                                            </Button>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })
                                        )}
                                    </TableBody>
                                </Table>
                            </div>

                            {/* Pagination */}
                            {report.events.total > 0 && (
                                <Pagination
                                    links={report.events.links}
                                    meta={{
                                        from: report.events.from ?? 0,
                                        to: report.events.to ?? 0,
                                        total: report.events.total,
                                    }}
                                />
                            )}
                        </>
                    )}
                </Deferred>
            </div>

            {/* Event Detail Drawer */}
            <Sheet
                open={!!selectedEvent}
                onOpenChange={(open) => !open && setSelectedEvent(null)}
            >
                <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-xl md:max-w-2xl">
                    {selectedEvent && (
                        <>
                            <div className="border-b pb-4">
                                <HeadingSheet
                                    title={
                                        <span className="flex items-center gap-2">
                                            <Layers className="h-5 w-5 text-primary" />
                                            Detalle del Evento
                                        </span>
                                    }
                                    description={`${selectedEvent.entity_label} · ${selectedEvent.record_reference}`}
                                />
                            </div>

                            <div className="flex-1 space-y-5 overflow-y-auto p-6">
                                <div className="grid grid-cols-1 gap-3 rounded-md border bg-muted/30 p-4 text-sm sm:grid-cols-2">
                                    <div>
                                        <div className="text-xs text-muted-foreground">
                                            Colaborador
                                        </div>
                                        <div className="font-medium">
                                            {selectedEvent.user_name}
                                            {selectedEvent.employee_code
                                                ? ` (${selectedEvent.employee_code})`
                                                : ''}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-xs text-muted-foreground">
                                            Fecha y Hora Exacta
                                        </div>
                                        <div className="font-mono text-xs font-semibold">
                                            {
                                                formatDateTimeParts(
                                                    selectedEvent.event_at,
                                                ).date
                                            }{' '}
                                            ·{' '}
                                            {
                                                formatDateTimeParts(
                                                    selectedEvent.event_at,
                                                ).time
                                            }
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-xs text-muted-foreground">
                                            Acción / Módulo
                                        </div>
                                        <div className="mt-1 flex items-center gap-1.5">
                                            <Badge
                                                variant="outline"
                                                className={getActionBadgeClass(
                                                    selectedEvent.action,
                                                )}
                                            >
                                                {selectedEvent.action_label}
                                            </Badge>
                                            <Badge variant="secondary">
                                                {selectedEvent.module_label}
                                            </Badge>
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-xs text-muted-foreground">
                                            Origen / Registro
                                        </div>
                                        <div className="text-xs font-medium">
                                            {selectedEvent.origin_label} ·{' '}
                                            <span className="font-mono text-primary">
                                                {selectedEvent.record_reference}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <Separator />

                                <div className="space-y-3">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-sm font-semibold">
                                            Detalle de Cambios Realizados
                                        </h3>
                                        <Badge
                                            variant="secondary"
                                            className="font-mono text-xs"
                                        >
                                            {selectedEvent.changes.length}
                                        </Badge>
                                    </div>

                                    <div className="space-y-2.5">
                                        {selectedEvent.changes.map(
                                            (change, index) => (
                                                <div
                                                    key={`${change.column}-${index}`}
                                                    className="rounded-md border bg-card p-3.5"
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <span className="text-sm font-semibold text-foreground">
                                                            {
                                                                change.column_label
                                                            }
                                                        </span>
                                                        {change.change_description && (
                                                            <Badge
                                                                variant="secondary"
                                                                className="text-xs font-normal"
                                                            >
                                                                {
                                                                    change.change_description
                                                                }
                                                            </Badge>
                                                        )}
                                                    </div>

                                                    <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                                        <div className="rounded-sm border border-border/60 bg-muted/30 p-2.5">
                                                            <div className="text-[11px] font-medium text-muted-foreground">
                                                                Antes
                                                            </div>
                                                            <div className="mt-1 text-xs leading-relaxed break-words whitespace-pre-wrap text-muted-foreground">
                                                                {change.old_value ??
                                                                    'Sin valor previo'}
                                                            </div>
                                                        </div>
                                                        <div className="rounded-sm border border-primary/20 bg-primary/[0.03] p-2.5">
                                                            <div className="text-[11px] font-medium text-primary">
                                                                Después
                                                            </div>
                                                            <div className="mt-1 text-xs leading-relaxed font-medium break-words whitespace-pre-wrap text-foreground">
                                                                {change.new_value ??
                                                                    'Sin valor'}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            ),
                                        )}
                                    </div>
                                </div>

                                <div className="text-xs text-muted-foreground">
                                    Registro:{' '}
                                    <span className="font-medium text-foreground">
                                        {selectedEvent.entity_label} (
                                        {selectedEvent.record_reference})
                                    </span>
                                </div>
                            </div>

                            <div className="flex justify-end border-t bg-muted/20 px-6 py-3">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setSelectedEvent(null)}
                                >
                                    Cerrar
                                </Button>
                            </div>
                        </>
                    )}
                </SheetContent>
            </Sheet>
        </>
    );
}
