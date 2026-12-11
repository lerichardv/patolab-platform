import { Head, Link, router, usePage } from '@inertiajs/react';
import { format } from 'date-fns';
import debounce from 'lodash/debounce';
import {
    CheckCircle2,
    Clock,
    Coins,
    Eye,
    Plus,
    Search,
    Trash2,
    Wallet,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { index as payrollSummaryIndex } from '@/actions/App/Http/Controllers/PayrollSummaryController';
import {
    destroy as destroyUserDeduction,
    index as payrollLoansIndex,
} from '@/actions/App/Http/Controllers/UserDeductionController';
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
    getLoanStatusBadge,
    LoanDetailSheet,
} from '../summary/loan-detail-sheet';
import {
    UserDeductionsSheet
    
} from '../summary/user-deductions-sheet';
import type {UserDeductionRecord} from '../summary/user-deductions-sheet';

interface SummaryTotals {
    total_loaned: number;
    total_paid: number;
    total_remaining: number;
    active_count: number;
    paused_count: number;
    completed_count: number;
    total_count: number;
}

interface Props {
    deductions: {
        data: UserDeductionRecord[];
        links: any[];
        current_page: number;
        last_page: number;
        total: number;
        from: number;
        to: number;
    };
    allRecentDeductions: UserDeductionRecord[];
    summaryTotals: SummaryTotals;
    users: Array<{
        id: number;
        name: string;
        email: string;
        employee_code?: string | null;
        monthly_salary?: string | number | null;
    }>;
    filters: {
        search?: string | null;
        user_id?: string | null;
        type?: string;
        status?: string;
        date_from?: string | null;
        date_to?: string | null;
    };
}

const formatMoney = (value: number | string | null | undefined) => {
    const num =
        typeof value === 'number'
            ? value
            : parseFloat(String(value || '0')) || 0;

    return `L. ${num.toLocaleString('es-HN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
};

const getTypeBadge = (type: UserDeductionRecord['type']) => {
    switch (type) {
        case 'loan':
            return (
                <Badge variant="secondary" className="rounded-full text-[10px]">
                    Préstamo
                </Badge>
            );
        case 'advance':
            return (
                <Badge
                    variant="outline"
                    className="rounded-full border-indigo-500/30 bg-indigo-500/10 text-[10px] text-indigo-700 dark:text-indigo-400"
                >
                    Anticipo
                </Badge>
            );
        case 'ihss':
            return (
                <Badge variant="outline" className="rounded-full text-[10px]">
                    IHSS
                </Badge>
            );
        case 'isr':
            return (
                <Badge variant="outline" className="rounded-full text-[10px]">
                    I.S.R.
                </Badge>
            );
        case 'rap':
            return (
                <Badge variant="outline" className="rounded-full text-[10px]">
                    RAP
                </Badge>
            );
        default:
            return (
                <Badge variant="outline" className="rounded-full text-[10px]">
                    Personalizada
                </Badge>
            );
    }
};

export default function PayrollLoansIndex({
    deductions,
    allRecentDeductions,
    summaryTotals,
    users,
    filters,
}: Props) {
    const { auth } = usePage<any>().props;
    const permissions: string[] = auth.permissions || [];
    const canManage = permissions.includes('payroll.manage');

    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const [search, setSearch] = useState(filters.search || '');
    const [createSheetOpen, setCreateSheetOpen] = useState(false);
    const [selectedDeductionId, setSelectedDeductionId] = useState<
        number | null
    >(null);
    const [detailSheetOpen, setDetailSheetOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] =
        useState<UserDeductionRecord | null>(null);

    const navigateWithFilters = useCallback(
        (nextFilters: Record<string, any>) => {
            router.get(payrollLoansIndex().url, nextFilters, {
                preserveState: true,
                replace: true,
            });
        },
        [],
    );

    const handleFilterChange = useCallback(
        (key: string, value: string) => {
            const next: Record<string, any> = {
                ...filters,
                [key]: value,
                page: 1,
            };

            if (
                value === '' ||
                (key !== 'type' && key !== 'status' && value === 'all')
            ) {
                delete next[key];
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

    const hasActiveFilters = useMemo(
        () =>
            Boolean(
                filters.search ||
                filters.user_id ||
                (filters.type && filters.type !== 'loans_advances') ||
                (filters.status && filters.status !== 'all') ||
                filters.date_from ||
                filters.date_to,
            ),
        [filters],
    );

    const handleClearFilters = () => {
        setSearch('');
        navigateWithFilters({
            type: 'loans_advances',
            status: 'all',
        });
    };

    const confirmDelete = () => {
        if (!deleteTarget) {
            return;
        }

        router.delete(destroyUserDeduction(deleteTarget.id).url, {
            preserveScroll: true,
            onSuccess: () => {
                toast.success('Préstamo / deducción eliminada correctamente');
                setDeleteTarget(null);
            },
            onError: () => {
                toast.error('No se pudo eliminar el registro');
                setDeleteTarget(null);
            },
        });
    };

    return (
        <>
            <Head title="Préstamos y Anticipos" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div className="flex items-start gap-2.5">
                        <Coins className="mt-0.5 h-6 w-6 text-primary" />
                        <div>
                            <h1 className="text-2xl font-bold tracking-tight">
                                Préstamos y Anticipos a Colaboradores
                            </h1>
                            <p className="text-muted-foreground">
                                Supervise saldos, cuotas, avances de pago y
                                estado de todos los préstamos y anticipos
                                descontados en planilla.
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" asChild className="h-10">
                            <Link href={payrollSummaryIndex().url}>
                                <Wallet className="mr-2 h-4 w-4" />
                                Ir a Planilla
                            </Link>
                        </Button>
                        {canManage && (
                            <Button
                                className="h-10"
                                onClick={() => setCreateSheetOpen(true)}
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                Nuevo Préstamo / Anticipo
                            </Button>
                        )}
                    </div>
                </div>

                {/* KPI Summary Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Monto Total Otorgado
                            </CardTitle>
                            <Coins className="h-4 w-4 text-primary" />
                        </CardHeader>
                        <CardContent>
                            <div className="font-mono text-2xl font-bold">
                                {formatMoney(summaryTotals.total_loaned)}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {summaryTotals.total_count} registro(s) en
                                filtro
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Total Abonado
                            </CardTitle>
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        </CardHeader>
                        <CardContent>
                            <div className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                                {formatMoney(summaryTotals.total_paid)}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Descontado o liquidado
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Saldo Pendiente
                            </CardTitle>
                            <Clock className="h-4 w-4 text-amber-500" />
                        </CardHeader>
                        <CardContent>
                            <div className="font-mono text-2xl font-bold text-amber-600 dark:text-amber-400">
                                {formatMoney(summaryTotals.total_remaining)}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Por recuperar en planilla
                            </p>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Estado de Registros
                            </CardTitle>
                            <Wallet className="h-4 w-4 text-muted-foreground" />
                        </CardHeader>
                        <CardContent>
                            <div className="font-mono text-2xl font-bold">
                                {summaryTotals.active_count} Activos
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {summaryTotals.completed_count} liquidados ·{' '}
                                {summaryTotals.paused_count} pausados
                            </p>
                        </CardContent>
                    </Card>
                </div>

                {/* Filters */}
                <div className="flex w-full flex-col gap-4">
                    <div className="flex flex-col justify-stretch gap-4 sm:flex-row sm:items-end">
                        <div className="relative w-full flex-1">
                            <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Buscar por colaborador, código o concepto..."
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
                                    title="Limpiar búsqueda"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>

                        <div className="flex w-full max-w-[320px] flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Fecha de Registro
                            </span>
                            <DateRangePicker
                                cookieKey="date_filter_payroll_loans"
                                value={{
                                    from: filters.date_from || '',
                                    to: filters.date_to || '',
                                }}
                                onChange={(range) => {
                                    const next: Record<string, any> = {
                                        ...filters,
                                        page: 1,
                                    };

                                    if (range.from) {
                                        next.date_from = range.from;
                                    } else {
                                        delete next.date_from;
                                    }

                                    if (range.to) {
                                        next.date_to = range.to;
                                    } else {
                                        delete next.date_to;
                                    }

                                    navigateWithFilters(next);
                                }}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 md:grid-cols-4">
                        <div className="flex w-full min-w-0 flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Colaborador
                            </span>
                            <FormCombobox
                                options={userOptions}
                                value={filters.user_id || 'all'}
                                onChange={(val) =>
                                    handleFilterChange('user_id', val)
                                }
                                placeholder="Todos los colaboradores"
                                className="w-full min-w-0"
                            />
                        </div>

                        <div className="flex w-full min-w-0 flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Tipo
                            </span>
                            <Select
                                value={filters.type || 'loans_advances'}
                                onValueChange={(val) =>
                                    handleFilterChange('type', val)
                                }
                            >
                                <SelectTrigger className="w-full min-w-0">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="loans_advances">
                                        Préstamos y Anticipos
                                    </SelectItem>
                                    <SelectItem value="loan">
                                        Solo Préstamos
                                    </SelectItem>
                                    <SelectItem value="advance">
                                        Solo Anticipos
                                    </SelectItem>
                                    <SelectItem value="other">
                                        Personalizadas / Otras
                                    </SelectItem>
                                    <SelectItem value="all">
                                        Todas las Deducciones
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="flex w-full min-w-0 flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Estado
                            </span>
                            <Select
                                value={filters.status || 'all'}
                                onValueChange={(val) =>
                                    handleFilterChange('status', val)
                                }
                            >
                                <SelectTrigger className="w-full min-w-0">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">
                                        Todos los estados
                                    </SelectItem>
                                    <SelectItem value="active">
                                        Activo / Pendiente
                                    </SelectItem>
                                    <SelectItem value="paused">
                                        Pausado
                                    </SelectItem>
                                    <SelectItem value="completed">
                                        Liquidado
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {hasActiveFilters && (
                            <div className="flex w-full">
                                <Button
                                    variant="outline"
                                    onClick={handleClearFilters}
                                    className="h-10 w-full gap-2 border-dashed text-muted-foreground hover:border-solid hover:bg-background hover:text-foreground"
                                >
                                    <X className="h-4 w-4" />
                                    Limpiar Filtros
                                </Button>
                            </div>
                        )}
                    </div>
                </div>

                {/* Loans Table */}
                <div className="rounded-md border bg-card">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="min-w-[180px]">
                                    Colaborador
                                </TableHead>
                                <TableHead className="min-w-[180px]">
                                    Tipo y Concepto
                                </TableHead>
                                <TableHead>Plan de Pago</TableHead>
                                <TableHead className="text-right">
                                    Monto Total
                                </TableHead>
                                <TableHead className="min-w-[150px] text-right">
                                    Abonado / Avance
                                </TableHead>
                                <TableHead className="text-right">
                                    Saldo Pendiente
                                </TableHead>
                                <TableHead>Vigencia / Fin Est.</TableHead>
                                <TableHead>Estado</TableHead>
                                <TableHead className="text-right">
                                    Acciones
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {deductions.data.length === 0 ? (
                                <TableRow>
                                    <TableCell
                                        colSpan={9}
                                        className="h-24 text-center text-sm text-muted-foreground"
                                    >
                                        No se encontraron préstamos o anticipos
                                        con los filtros seleccionados.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                deductions.data.map((ded) => {
                                    const total =
                                        parseFloat(ded.total_amount) || 0;
                                    const remaining =
                                        parseFloat(ded.remaining_amount) || 0;
                                    const quota =
                                        parseFloat(ded.installment_amount) || 0;
                                    const paid = ded.is_recurring
                                        ? 0
                                        : Math.max(0, total - remaining);
                                    const progress =
                                        !ded.is_recurring && total > 0
                                            ? Math.min(
                                                  100,
                                                  Math.round(
                                                      (paid / total) * 100,
                                                  ),
                                              )
                                            : 0;
                                    const isInstallmentPlan =
                                        !ded.is_recurring &&
                                        total > quota &&
                                        quota > 0;

                                    return (
                                        <TableRow
                                            key={ded.id}
                                            className="cursor-pointer transition-colors hover:bg-muted/30"
                                            onClick={() => {
                                                setSelectedDeductionId(ded.id);
                                                setDetailSheetOpen(true);
                                            }}
                                        >
                                            <TableCell>
                                                <div className="flex flex-col">
                                                    <span className="font-semibold text-foreground">
                                                        {ded.user?.name ||
                                                            'Sin usuario'}
                                                    </span>
                                                    {ded.user
                                                        ?.employee_code && (
                                                        <span className="font-mono text-[11px] text-primary">
                                                            {
                                                                ded.user
                                                                    .employee_code
                                                            }
                                                        </span>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="flex flex-col gap-1">
                                                    <div className="flex items-center gap-1.5">
                                                        {getTypeBadge(ded.type)}
                                                        <span className="font-medium text-foreground">
                                                            {ded.name}
                                                        </span>
                                                    </div>
                                                    {ded.deduction_date && (
                                                        <span className="text-[11px] text-muted-foreground">
                                                            Fecha:{' '}
                                                            {ded.deduction_date.slice(
                                                                0,
                                                                10,
                                                            )}
                                                        </span>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-xs">
                                                {ded.is_recurring ? (
                                                    <span className="text-muted-foreground">
                                                        Recurrente (L.{' '}
                                                        {quota.toFixed(2)}{' '}
                                                        quinc.)
                                                    </span>
                                                ) : isInstallmentPlan ? (
                                                    <div className="flex flex-col">
                                                        <span className="font-semibold text-foreground">
                                                            A plazos
                                                        </span>
                                                        <span className="font-mono text-[11px] text-muted-foreground">
                                                            Mensual:{' '}
                                                            {formatMoney(
                                                                quota * 2,
                                                            )}{' '}
                                                            · Quinc.:{' '}
                                                            {formatMoney(quota)}
                                                        </span>
                                                    </div>
                                                ) : (
                                                    <span className="text-muted-foreground">
                                                        Pago único
                                                    </span>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs font-semibold">
                                                {formatMoney(total)}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                {ded.is_recurring ? (
                                                    <span className="text-xs text-muted-foreground">
                                                        —
                                                    </span>
                                                ) : (
                                                    <div className="flex flex-col items-end gap-1">
                                                        <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                                            {formatMoney(paid)}{' '}
                                                            ({progress}%)
                                                        </span>
                                                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                                                            <div
                                                                className="h-full rounded-full bg-emerald-500"
                                                                style={{
                                                                    width: `${progress}%`,
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                                                {ded.is_recurring
                                                    ? '—'
                                                    : formatMoney(remaining)}
                                            </TableCell>
                                            <TableCell className="text-xs text-muted-foreground">
                                                {ded.start_date
                                                    ? ded.start_date.slice(
                                                          0,
                                                          10,
                                                      )
                                                    : '—'}
                                                {ded.end_date
                                                    ? ` → ${ded.end_date.slice(0, 10)}`
                                                    : ''}
                                            </TableCell>
                                            <TableCell>
                                                {getLoanStatusBadge(ded.status)}
                                            </TableCell>
                                            <TableCell
                                                className="text-right"
                                                onClick={(e) =>
                                                    e.stopPropagation()
                                                }
                                            >
                                                <div className="flex justify-end gap-1">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8"
                                                        title="Ver estado de pago"
                                                        onClick={() => {
                                                            setSelectedDeductionId(
                                                                ded.id,
                                                            );
                                                            setDetailSheetOpen(
                                                                true,
                                                            );
                                                        }}
                                                    >
                                                        <Eye className="h-4 w-4" />
                                                    </Button>
                                                    {canManage && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                            title="Eliminar"
                                                            onClick={() =>
                                                                setDeleteTarget(
                                                                    ded,
                                                                )
                                                            }
                                                        >
                                                            <Trash2 className="h-4 w-4" />
                                                        </Button>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })
                            )}
                        </TableBody>
                    </Table>
                </div>

                <Pagination
                    links={deductions.links}
                    meta={{
                        from: deductions.from,
                        to: deductions.to,
                        total: deductions.total,
                    }}
                />
            </div>

            <UserDeductionsSheet
                open={createSheetOpen}
                onOpenChange={setCreateSheetOpen}
                users={users}
                deductions={allRecentDeductions}
                defaultStartDate={todayStr}
                defaultEndDate=""
            />

            <LoanDetailSheet
                open={detailSheetOpen}
                onOpenChange={setDetailSheetOpen}
                deductionId={selectedDeductionId}
                canManage={canManage}
                onUpdated={() => router.reload()}
            />

            <AlertDialog
                open={!!deleteTarget}
                onOpenChange={(v) => !v && setDeleteTarget(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Eliminar este préstamo o deducción?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se eliminará <strong>{deleteTarget?.name}</strong>{' '}
                            de <strong>{deleteTarget?.user?.name}</strong>. Esta
                            acción no se puede deshacer.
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
