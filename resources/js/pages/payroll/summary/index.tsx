import { Deferred, Head, Link, router, usePage } from '@inertiajs/react';
import { endOfMonth, format, setDate, startOfMonth } from 'date-fns';
import debounce from 'lodash/debounce';
import {
    ChevronDown,
    Coins,
    Download,
    Eye,
    FileSpreadsheet,
    FileText,
    MoreHorizontal,
    Search,
    SlidersHorizontal,
    Wallet,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
    exportMethod as exportExcel,
    exportPdf,
    index as payrollSummaryIndex,
    updatePayMode,
} from '@/actions/App/Http/Controllers/PayrollSummaryController';
import { index as payrollLoansIndex } from '@/actions/App/Http/Controllers/UserDeductionController';
import AsyncCustomerCombobox from '@/components/async-customer-combobox';
import { DateRangePicker } from '@/components/date-range-picker';
import { FormCombobox } from '@/components/form-combobox';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
    Table,
    TableBody,
    TableCell,
    TableFooter,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { BulkDeductionsSheet } from './bulk-deductions-sheet';
import { PayrollEmployeeDetailSheet } from './employee-detail-sheet';
import type { PayrollRowItem } from './employee-detail-sheet';
import { UserDeductionsSheet } from './user-deductions-sheet';
import type { UserDeductionRecord } from './user-deductions-sheet';

interface SummaryDeductionColumn {
    id: number;
    type: string;
    name: string;
}

interface SummaryPayload {
    rows: PayrollRowItem[];
    deduction_columns?: SummaryDeductionColumn[];
    totals: {
        biweekly_salary: number;
        overtime_amount: number;
        vacation_amount: number;
        commissions_amount: number;
        subtotal: number;
        ihss_deduction: number;
        isr_deduction: number;
        rap_deduction: number;
        loan_advance_deduction: number;
        other_deductions: number;
        unmapped_other_deductions?: number;
        preset_deductions?: Record<string, number>;
        late_deduction: number;
        total_deductions: number;
        net_pay: number;
        regular_hours: number;
        total_overtime_hours: number;
        vacation_hours: number;
    };
    footnotes: {
        overtime_total: number;
        ihss_total: number;
        rap_total: number;
        isr_total: number;
        other_deductions_total: number;
        commissions_total: number;
        deduction_items: Array<{
            user_id: number;
            user_name: string;
            amount: number;
            label: string;
            date_formatted: string;
        }>;
    };
    monthly_hours_divisor: number;
}

interface Props {
    summary?: SummaryPayload;
    filters: {
        search?: string;
        user_id?: string;
        customer_id?: string;
        overtime_filter?: string;
        payroll_type?: string;
        date_from: string;
        date_to: string;
    };
    selectedCustomer?: { id: number; name: string; id_number?: string } | null;
    users: Array<{
        id: number;
        name: string;
        employee_code?: string | null;
        monthly_salary?: string | number | null;
    }>;
    deductions: UserDeductionRecord[];
}

function PayrollSummarySkeleton() {
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                    <Skeleton key={i} className="h-24 rounded-xl" />
                ))}
            </div>
            <Skeleton className="h-96 rounded-md" />
        </div>
    );
}

export default function PayrollSummaryIndex({
    summary,
    filters,
    selectedCustomer,
    users,
    deductions,
}: Props) {
    const { auth } = usePage<any>().props;
    const permissions: string[] = auth.permissions || [];
    const canManage = permissions.includes('payroll.manage');
    const canExport = permissions.includes('payroll.export');
    const canEditCommissions =
        permissions.includes('user_commission_rules.edit') || canManage;

    const [search, setSearch] = useState(filters.search || '');
    const [isTableLoading, setIsTableLoading] = useState(false);
    const [deductionsSheetOpen, setDeductionsSheetOpen] = useState(false);
    const [bulkDeductionsSheetOpen, setBulkDeductionsSheetOpen] =
        useState(false);
    const [detailRow, setDetailRow] = useState<PayrollRowItem | null>(null);
    const [detailTab, setDetailTab] = useState<
        'hours' | 'deductions' | 'commissions'
    >('hours');

    const navigateWithFilters = useCallback(
        (nextFilters: Record<string, any>) => {
            setIsTableLoading(true);
            router.get(payrollSummaryIndex().url, nextFilters, {
                preserveState: true,
                replace: true,
                onFinish: () => setIsTableLoading(false),
            });
        },
        [],
    );

    const handleFilterChange = useCallback(
        (key: string, value: string) => {
            const next: Record<string, any> = { ...filters, [key]: value };

            if (!value || value === 'all') {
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

    const [togglingPayModeUserId, setTogglingPayModeUserId] = useState<
        number | null
    >(null);

    const handleTogglePayMode = (row: PayrollRowItem, checked: boolean) => {
        setTogglingPayModeUserId(row.user_id);
        router.patch(
            updatePayMode(row.user_id).url,
            { pay_full_biweekly: checked },
            {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success(
                        checked
                            ? `Quincena completa activada para ${row.name}`
                            : `Pago por horas trabajadas activado para ${row.name}`,
                    );
                },
                onError: () => {
                    toast.error('No se pudo actualizar el modo de pago.');
                },
                onFinish: () => setTogglingPayModeUserId(null),
            },
        );
    };

    const applyQuincena = (half: 1 | 2) => {
        const ref = filters.date_from
            ? new Date(`${filters.date_from}T12:00:00`)
            : new Date();
        const from =
            half === 1
                ? format(startOfMonth(ref), 'yyyy-MM-dd')
                : format(setDate(ref, 16), 'yyyy-MM-dd');
        const to =
            half === 1
                ? format(setDate(ref, 15), 'yyyy-MM-dd')
                : format(endOfMonth(ref), 'yyyy-MM-dd');

        navigateWithFilters({
            ...filters,
            date_from: from,
            date_to: to,
        });
    };

    const handleClearFilters = () => {
        setSearch('');
        navigateWithFilters({});
    };

    const formatMoney = (val: number, blankIfZero = false) => {
        if (blankIfZero && (!val || val === 0)) {
            return '';
        }

        return `L. ${val.toLocaleString('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    };

    const buildQueryObj = () => {
        const q: Record<string, string> = {
            date_from: filters.date_from,
            date_to: filters.date_to,
        };

        if (filters.search) {
            q.search = filters.search;
        }

        if (filters.user_id) {
            q.user_id = filters.user_id;
        }

        if (filters.customer_id) {
            q.customer_id = filters.customer_id;
        }

        if (filters.overtime_filter) {
            q.overtime_filter = filters.overtime_filter;
        }

        if (filters.payroll_type) {
            q.payroll_type = filters.payroll_type;
        }

        return q;
    };

    const deductionColumns = summary?.deduction_columns ?? [];
    const hasPresetColumns = deductionColumns.length > 0;
    const showUnmappedOther =
        !hasPresetColumns ||
        (summary?.totals.unmapped_other_deductions ?? 0) > 0;
    const deductionGroupColSpan =
        (hasPresetColumns ? deductionColumns.length : 3) +
        1 +
        (showUnmappedOther ? 1 : 0) +
        1;
    const totalTableColSpan = 10 + deductionGroupColSpan;

    return (
        <>
            <Head title="Planilla y Honorarios" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                {/* Header */}
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <Wallet className="h-6 w-6 text-primary" />
                            <h1 className="text-2xl font-bold tracking-tight">
                                Planilla y Honorarios
                            </h1>
                        </div>
                        <p className="text-muted-foreground">
                            Resumen quincenal del {filters.date_from} al{' '}
                            {filters.date_to} (sueldos, horas extras, honorarios
                            y deducciones).
                        </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                        <Button variant="outline" asChild className="h-10">
                            <Link href={payrollLoansIndex().url}>
                                <Coins className="mr-2 h-4 w-4 text-primary" />
                                Ver Préstamos
                            </Link>
                        </Button>

                        {canManage && (
                            <>
                                <Button
                                    variant="outline"
                                    onClick={() =>
                                        setBulkDeductionsSheetOpen(true)
                                    }
                                    className="h-10"
                                >
                                    <SlidersHorizontal className="mr-2 h-4 w-4 text-primary" />
                                    Deducciones Masivas
                                </Button>
                                <Button
                                    variant="outline"
                                    onClick={() => setDeductionsSheetOpen(true)}
                                    className="h-10"
                                >
                                    <Coins className="mr-2 h-4 w-4" />
                                    Préstamos / Anticipos
                                </Button>
                            </>
                        )}

                        {canExport && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="outline" className="h-10">
                                        <Download className="mr-2 h-4 w-4" />
                                        Exportar
                                        <ChevronDown className="ml-2 h-4 w-4" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem asChild>
                                        <a
                                            href={exportExcel.url({
                                                query: buildQueryObj(),
                                            })}
                                        >
                                            <FileSpreadsheet className="mr-2 h-4 w-4" />
                                            Excel Planilla + Dispersión Bancaria
                                        </a>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem asChild>
                                        <a
                                            href={exportExcel.url({
                                                query: {
                                                    ...buildQueryObj(),
                                                    format: 'csv',
                                                },
                                            })}
                                        >
                                            <FileSpreadsheet className="mr-2 h-4 w-4" />
                                            CSV Planilla
                                        </a>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem asChild>
                                        <a
                                            href={exportPdf.url({
                                                query: buildQueryObj(),
                                            })}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                        >
                                            <FileText className="mr-2 h-4 w-4" />
                                            Planilla General PDF
                                        </a>
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </div>
                </div>

                {/* Filters (2 tiers) */}
                <div className="flex w-full flex-col gap-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <div className="relative flex-1">
                            <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Buscar por nombre, código o cuenta bancaria..."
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

                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                className="h-10 text-xs"
                                onClick={() => applyQuincena(1)}
                            >
                                1ra Quincena
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                className="h-10 text-xs"
                                onClick={() => applyQuincena(2)}
                            >
                                2da Quincena
                            </Button>
                        </div>

                        <div className="w-full sm:max-w-[290px]">
                            <DateRangePicker
                                cookieKey="date_filter_payroll_summary"
                                value={{
                                    from: filters.date_from,
                                    to: filters.date_to,
                                }}
                                onChange={(range) =>
                                    navigateWithFilters({
                                        ...filters,
                                        date_from: range.from,
                                        date_to: range.to,
                                    })
                                }
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                        <FormCombobox
                            options={userOptions}
                            value={filters.user_id || 'all'}
                            onChange={(v) => handleFilterChange('user_id', v)}
                            placeholder="Colaborador"
                        />

                        <AsyncCustomerCombobox
                            value={filters.customer_id || 'all'}
                            initialCustomer={selectedCustomer || null}
                            onChange={(v: string) =>
                                handleFilterChange('customer_id', v)
                            }
                            allowClear
                        />

                        <Select
                            value={filters.overtime_filter || 'all'}
                            onValueChange={(v) =>
                                handleFilterChange('overtime_filter', v)
                            }
                        >
                            <SelectTrigger className="h-10">
                                <SelectValue placeholder="Horas Extras" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">
                                    Todas las horas extras
                                </SelectItem>
                                <SelectItem value="with_overtime">
                                    Con horas extras
                                </SelectItem>
                                <SelectItem value="25">
                                    Con extras +25%
                                </SelectItem>
                                <SelectItem value="50">
                                    Con extras +50%
                                </SelectItem>
                                <SelectItem value="75">
                                    Con extras +75%
                                </SelectItem>
                                <SelectItem value="100">
                                    Con extras +100% / Feriado / Dom.
                                </SelectItem>
                            </SelectContent>
                        </Select>

                        <Select
                            value={filters.payroll_type || 'all'}
                            onValueChange={(v) =>
                                handleFilterChange('payroll_type', v)
                            }
                        >
                            <SelectTrigger className="h-10">
                                <SelectValue placeholder="Modalidad" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">
                                    Planilla y Honorarios
                                </SelectItem>
                                <SelectItem value="payroll">
                                    Solo Planilla Fija
                                </SelectItem>
                                <SelectItem value="commissions">
                                    Solo Honorarios (Comisiones)
                                </SelectItem>
                                <SelectItem value="both">
                                    Mixto (Planilla + Comisiones)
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

                <Deferred data="summary" fallback={<PayrollSummarySkeleton />}>
                    {summary && (
                        <>
                            {/* KPI Cards */}
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                <Card>
                                    <CardHeader className="pb-2">
                                        <CardTitle className="text-xs font-medium text-muted-foreground">
                                            Sueldos Quincenales + Vacaciones
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="font-mono text-2xl font-bold">
                                            {formatMoney(
                                                summary.totals.biweekly_salary +
                                                    summary.totals
                                                        .vacation_amount,
                                            )}
                                        </div>
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader className="pb-2">
                                        <CardTitle className="text-xs font-medium text-muted-foreground">
                                            Horas Extras + Honorarios
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="font-mono text-2xl font-bold">
                                            {formatMoney(
                                                summary.totals.overtime_amount +
                                                    summary.totals
                                                        .commissions_amount,
                                            )}
                                        </div>
                                        <p className="text-xs text-muted-foreground">
                                            Extras:{' '}
                                            {formatMoney(
                                                summary.totals.overtime_amount,
                                            )}{' '}
                                            · Comis.:{' '}
                                            {formatMoney(
                                                summary.totals
                                                    .commissions_amount,
                                            )}
                                        </p>
                                    </CardContent>
                                </Card>

                                <Card>
                                    <CardHeader className="pb-2">
                                        <CardTitle className="text-xs font-medium text-muted-foreground">
                                            Total Deducciones
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="font-mono text-2xl font-bold text-destructive">
                                            {formatMoney(
                                                summary.totals.total_deductions,
                                            )}
                                        </div>
                                        <p className="text-xs text-muted-foreground">
                                            IHSS{' '}
                                            {formatMoney(
                                                summary.totals.ihss_deduction,
                                            )}{' '}
                                            · RAP{' '}
                                            {formatMoney(
                                                summary.totals.rap_deduction,
                                            )}
                                            {summary.totals.other_deductions >
                                                0 &&
                                                ` · Otras ${formatMoney(summary.totals.other_deductions)}`}
                                        </p>
                                    </CardContent>
                                </Card>

                                <Card className="border-primary/30 bg-primary/5">
                                    <CardHeader className="pb-2">
                                        <CardTitle className="text-xs font-medium text-primary">
                                            Total a Pagar (Neto)
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="font-mono text-2xl font-bold text-primary">
                                            {formatMoney(
                                                summary.totals.net_pay,
                                            )}
                                        </div>
                                        <p className="text-xs text-muted-foreground">
                                            {summary.rows.length}{' '}
                                            colaborador(es) en período
                                        </p>
                                    </CardContent>
                                </Card>
                            </div>

                            {/* Official Payroll Table */}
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
                                            <TableHead
                                                rowSpan={2}
                                                className="min-w-[220px] border-r border-border bg-card md:sticky md:left-0 md:z-10"
                                            >
                                                No. / Empleado
                                            </TableHead>
                                            <TableHead
                                                rowSpan={2}
                                                className="text-right whitespace-nowrap"
                                            >
                                                Horas Marcadas
                                            </TableHead>
                                            <TableHead
                                                colSpan={2}
                                                className="border-x border-b border-border text-center text-[11px] font-bold tracking-wider uppercase"
                                            >
                                                Horas Extras
                                            </TableHead>
                                            <TableHead
                                                rowSpan={2}
                                                className="text-right"
                                            >
                                                Sueldo Quincenal
                                            </TableHead>
                                            <TableHead
                                                rowSpan={2}
                                                className="text-right"
                                            >
                                                Vac. / Comis.
                                            </TableHead>
                                            <TableHead
                                                rowSpan={2}
                                                className="border-r border-border text-right"
                                            >
                                                Subtotal
                                            </TableHead>
                                            <TableHead
                                                colSpan={deductionGroupColSpan}
                                                className="border-r border-b border-border text-center text-[11px] font-bold tracking-wider uppercase"
                                            >
                                                Deducciones
                                            </TableHead>
                                            <TableHead
                                                rowSpan={2}
                                                className="text-right font-bold"
                                            >
                                                Total a Pagar
                                            </TableHead>
                                            <TableHead rowSpan={2}>
                                                Cuenta Bancaria
                                            </TableHead>
                                            <TableHead
                                                rowSpan={2}
                                                className="z-10 w-[88px] min-w-[88px] border-l border-border bg-card text-right md:sticky md:right-0"
                                            >
                                                Acciones
                                            </TableHead>
                                        </TableRow>
                                        <TableRow className="bg-muted/40">
                                            <TableHead className="border-l border-border text-right text-xs">
                                                Horas
                                            </TableHead>
                                            <TableHead className="border-r border-border text-right text-xs">
                                                Monto
                                            </TableHead>
                                            {hasPresetColumns ? (
                                                deductionColumns.map((col) => (
                                                    <TableHead
                                                        key={col.id}
                                                        title={col.name}
                                                        className="min-w-[100px] text-right text-xs leading-tight"
                                                    >
                                                        {col.name}
                                                    </TableHead>
                                                ))
                                            ) : (
                                                <>
                                                    <TableHead className="text-right text-xs">
                                                        IHSS
                                                    </TableHead>
                                                    <TableHead className="text-right text-xs">
                                                        I.S.R.
                                                    </TableHead>
                                                    <TableHead className="text-right text-xs">
                                                        RAP
                                                    </TableHead>
                                                </>
                                            )}
                                            <TableHead className="text-right text-xs whitespace-nowrap">
                                                Prést./Antic.
                                            </TableHead>
                                            {showUnmappedOther && (
                                                <TableHead className="text-right text-xs whitespace-nowrap">
                                                    Otras
                                                </TableHead>
                                            )}
                                            <TableHead className="border-r border-border text-right text-xs whitespace-nowrap">
                                                Total Ded.
                                            </TableHead>
                                        </TableRow>
                                    </TableHeader>

                                    <TableBody>
                                        {summary.rows.length === 0 ? (
                                            <TableRow>
                                                <TableCell
                                                    colSpan={totalTableColSpan}
                                                    className="h-24 text-center text-muted-foreground"
                                                >
                                                    No se encontraron registros
                                                    para los filtros aplicados.
                                                </TableCell>
                                            </TableRow>
                                        ) : (
                                            summary.rows.map((row) => {
                                                const vacComm =
                                                    row.vacation_amount +
                                                    row.commissions_amount;
                                                const loansLate =
                                                    row.loan_advance_deduction +
                                                    row.late_deduction;

                                                return (
                                                    <TableRow
                                                        key={row.user_id}
                                                        className="h-12 cursor-pointer hover:bg-muted/30"
                                                        onClick={() => {
                                                            setDetailTab(
                                                                'hours',
                                                            );
                                                            setDetailRow(row);
                                                        }}
                                                    >
                                                        <TableCell className="border-r border-border bg-card md:sticky md:left-0 md:z-10">
                                                            <div className="flex items-center gap-2">
                                                                <span className="w-5 font-mono text-xs text-muted-foreground">
                                                                    {
                                                                        row.row_number
                                                                    }
                                                                </span>
                                                                <div className="flex flex-col">
                                                                    <span className="text-sm font-medium text-foreground">
                                                                        {
                                                                            row.name
                                                                        }
                                                                    </span>
                                                                    {row.employee_code && (
                                                                        <span className="font-mono text-[10px] font-bold text-primary">
                                                                            {
                                                                                row.employee_code
                                                                            }
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                            {(() => {
                                                                const totalHours =
                                                                    Number(
                                                                        row.regular_hours ||
                                                                            0,
                                                                    ) +
                                                                    Number(
                                                                        row.total_overtime_hours ||
                                                                            0,
                                                                    );

                                                                return totalHours >
                                                                    0 ? (
                                                                    <div className="flex flex-col items-end">
                                                                        <span className="font-semibold text-foreground">
                                                                            {totalHours.toFixed(
                                                                                2,
                                                                            )}
                                                                            h
                                                                        </span>
                                                                        {row.total_overtime_hours >
                                                                            0 && (
                                                                            <span className="text-[10px] text-primary">
                                                                                {Number(
                                                                                    row.regular_hours ||
                                                                                        0,
                                                                                ).toFixed(
                                                                                    1,
                                                                                )}

                                                                                h
                                                                                +{' '}
                                                                                {Number(
                                                                                    row.total_overtime_hours ||
                                                                                        0,
                                                                                ).toFixed(
                                                                                    1,
                                                                                )}

                                                                                h
                                                                                ext.
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                ) : (
                                                                    <span className="text-muted-foreground">
                                                                        0.00h
                                                                    </span>
                                                                );
                                                            })()}
                                                        </TableCell>
                                                        <TableCell className="border-l border-border text-right font-mono text-xs whitespace-nowrap">
                                                            {Number(
                                                                row.total_overtime_hours ||
                                                                    0,
                                                            ) > 0 ? (
                                                                <span className="font-semibold text-primary">
                                                                    {Number(
                                                                        row.total_overtime_hours,
                                                                    ).toFixed(
                                                                        2,
                                                                    )}
                                                                    h
                                                                </span>
                                                            ) : (
                                                                <span className="text-muted-foreground">
                                                                    0.00h
                                                                </span>
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="border-r border-border text-right font-mono text-xs whitespace-nowrap">
                                                            {row.overtime_amount >
                                                            0 ? (
                                                                <span className="text-primary">
                                                                    {formatMoney(
                                                                        row.overtime_amount,
                                                                    )}
                                                                </span>
                                                            ) : (
                                                                ''
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                            <div className="flex flex-col items-end">
                                                                <span>
                                                                    {formatMoney(
                                                                        row.biweekly_salary,
                                                                        true,
                                                                    )}
                                                                </span>
                                                                {row.pay_full_biweekly ===
                                                                    false && (
                                                                    <span className="font-sans text-[10px] text-muted-foreground">
                                                                        Por
                                                                        horas
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                            <div className="flex flex-col items-end">
                                                                <span>
                                                                    {formatMoney(
                                                                        vacComm,
                                                                        true,
                                                                    )}
                                                                </span>
                                                                {row.commissions_count >
                                                                    0 && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={(
                                                                            e,
                                                                        ) => {
                                                                            e.stopPropagation();
                                                                            setDetailTab(
                                                                                'commissions',
                                                                            );
                                                                            setDetailRow(
                                                                                row,
                                                                            );
                                                                        }}
                                                                        className="mt-0.5 inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-primary hover:bg-primary/20"
                                                                        title="Ver detalle de comisiones"
                                                                    >
                                                                        {
                                                                            row.commissions_count
                                                                        }{' '}
                                                                        com. ·{' '}
                                                                        {formatMoney(
                                                                            row.commissions_amount,
                                                                        )}
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="border-r border-border text-right font-mono text-xs font-medium whitespace-nowrap">
                                                            {formatMoney(
                                                                row.subtotal,
                                                            )}
                                                        </TableCell>
                                                        {hasPresetColumns ? (
                                                            deductionColumns.map(
                                                                (col) => {
                                                                    const presetVal =
                                                                        row
                                                                            .preset_deductions?.[
                                                                            String(
                                                                                col.id,
                                                                            )
                                                                        ] ?? 0;

                                                                    return (
                                                                        <TableCell
                                                                            key={
                                                                                col.id
                                                                            }
                                                                            className="text-right font-mono text-xs whitespace-nowrap"
                                                                        >
                                                                            {formatMoney(
                                                                                presetVal,
                                                                                true,
                                                                            )}
                                                                        </TableCell>
                                                                    );
                                                                },
                                                            )
                                                        ) : (
                                                            <>
                                                                <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                                    {formatMoney(
                                                                        row.ihss_deduction,
                                                                        true,
                                                                    )}
                                                                </TableCell>
                                                                <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                                    {formatMoney(
                                                                        row.isr_deduction,
                                                                        true,
                                                                    )}
                                                                </TableCell>
                                                                <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                                    {formatMoney(
                                                                        row.rap_deduction,
                                                                        true,
                                                                    )}
                                                                </TableCell>
                                                            </>
                                                        )}
                                                        <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                            {formatMoney(
                                                                loansLate,
                                                                true,
                                                            )}
                                                        </TableCell>
                                                        {showUnmappedOther && (
                                                            <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                                {formatMoney(
                                                                    hasPresetColumns
                                                                        ? row.unmapped_other_deductions ||
                                                                              0
                                                                        : row.other_deductions ||
                                                                              0,
                                                                    true,
                                                                )}
                                                            </TableCell>
                                                        )}
                                                        <TableCell className="border-r border-border text-right font-mono text-xs whitespace-nowrap text-destructive">
                                                            {formatMoney(
                                                                row.total_deductions,
                                                                true,
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-right font-mono text-xs font-bold whitespace-nowrap text-foreground">
                                                            {formatMoney(
                                                                row.net_pay,
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-xs whitespace-nowrap">
                                                            {row.bank_account_number ||
                                                            row.bank_name ? (
                                                                <div className="flex flex-col">
                                                                    <span className="font-medium text-foreground">
                                                                        {row.bank_name ||
                                                                            'Sin banco'}
                                                                    </span>
                                                                    <span className="font-mono text-muted-foreground">
                                                                        {row.bank_account_number ||
                                                                            '—'}
                                                                    </span>
                                                                </div>
                                                            ) : (
                                                                <span className="text-muted-foreground">
                                                                    —
                                                                </span>
                                                            )}
                                                        </TableCell>
                                                        <TableCell
                                                            className="z-10 w-[88px] min-w-[88px] border-l border-border bg-card text-right transition-colors group-hover:bg-muted md:sticky md:right-0"
                                                            onClick={(e) =>
                                                                e.stopPropagation()
                                                            }
                                                        >
                                                            <div className="flex items-center justify-end gap-1">
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    className="h-8 w-8"
                                                                    onClick={() => {
                                                                        setDetailTab(
                                                                            'hours',
                                                                        );
                                                                        setDetailRow(
                                                                            row,
                                                                        );
                                                                    }}
                                                                    title="Ver Detalle Completo"
                                                                >
                                                                    <Eye className="h-4 w-4" />
                                                                </Button>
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
                                                                            <MoreHorizontal className="h-4 w-4" />
                                                                        </Button>
                                                                    </DropdownMenuTrigger>
                                                                    <DropdownMenuContent
                                                                        align="end"
                                                                        className="w-60"
                                                                    >
                                                                        {(row.commissions_count >
                                                                            0 ||
                                                                            row.commissions_amount >
                                                                                0) && (
                                                                            <>
                                                                                <DropdownMenuItem
                                                                                    onClick={() => {
                                                                                        setDetailTab(
                                                                                            'commissions',
                                                                                        );
                                                                                        setDetailRow(
                                                                                            row,
                                                                                        );
                                                                                    }}
                                                                                >
                                                                                    <Coins className="mr-2 h-4 w-4 text-primary" />
                                                                                    Comisiones
                                                                                    (
                                                                                    {
                                                                                        row.commissions_count
                                                                                    }

                                                                                    )
                                                                                </DropdownMenuItem>
                                                                                <DropdownMenuSeparator />
                                                                            </>
                                                                        )}
                                                                        <div
                                                                            className="flex items-center justify-between gap-3 px-2 py-2"
                                                                            onClick={(
                                                                                e,
                                                                            ) =>
                                                                                e.stopPropagation()
                                                                            }
                                                                        >
                                                                            <div className="flex flex-col">
                                                                                <span className="text-sm font-medium text-foreground">
                                                                                    Quincena
                                                                                    completa
                                                                                </span>
                                                                                <span className="text-xs text-muted-foreground">
                                                                                    {row.pay_full_biweekly !==
                                                                                    false
                                                                                        ? 'Paga sueldo quincenal fijo'
                                                                                        : 'Solo horas trabajadas'}
                                                                                </span>
                                                                            </div>
                                                                            <Switch
                                                                                checked={
                                                                                    row.pay_full_biweekly !==
                                                                                    false
                                                                                }
                                                                                disabled={
                                                                                    togglingPayModeUserId ===
                                                                                    row.user_id
                                                                                }
                                                                                onCheckedChange={(
                                                                                    checked,
                                                                                ) =>
                                                                                    handleTogglePayMode(
                                                                                        row,
                                                                                        checked,
                                                                                    )
                                                                                }
                                                                            />
                                                                        </div>
                                                                    </DropdownMenuContent>
                                                                </DropdownMenu>
                                                            </div>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })
                                        )}
                                    </TableBody>

                                    {summary.rows.length > 0 && (
                                        <TableFooter>
                                            <TableRow className="bg-muted/60 font-bold">
                                                <TableCell className="border-r border-border bg-muted/60 md:sticky md:left-0 md:z-10">
                                                    TOTALES
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                    {(
                                                        Number(
                                                            summary.totals
                                                                .regular_hours ||
                                                                0,
                                                        ) +
                                                        Number(
                                                            summary.totals
                                                                .total_overtime_hours ||
                                                                0,
                                                        )
                                                    ).toFixed(2)}
                                                    h
                                                </TableCell>
                                                <TableCell className="border-l border-border text-right font-mono text-xs whitespace-nowrap">
                                                    {Number(
                                                        summary.totals
                                                            .total_overtime_hours ||
                                                            0,
                                                    ).toFixed(2)}
                                                    h
                                                </TableCell>
                                                <TableCell className="border-r border-border text-right font-mono text-xs whitespace-nowrap">
                                                    {formatMoney(
                                                        summary.totals
                                                            .overtime_amount,
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                    {formatMoney(
                                                        summary.totals
                                                            .biweekly_salary,
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                    {formatMoney(
                                                        summary.totals
                                                            .vacation_amount +
                                                            summary.totals
                                                                .commissions_amount,
                                                    )}
                                                </TableCell>
                                                <TableCell className="border-r border-border text-right font-mono text-xs whitespace-nowrap">
                                                    {formatMoney(
                                                        summary.totals.subtotal,
                                                    )}
                                                </TableCell>
                                                {hasPresetColumns ? (
                                                    deductionColumns.map(
                                                        (col) => (
                                                            <TableCell
                                                                key={col.id}
                                                                className="text-right font-mono text-xs whitespace-nowrap"
                                                            >
                                                                {formatMoney(
                                                                    summary
                                                                        .totals
                                                                        .preset_deductions?.[
                                                                        String(
                                                                            col.id,
                                                                        )
                                                                    ] ?? 0,
                                                                )}
                                                            </TableCell>
                                                        ),
                                                    )
                                                ) : (
                                                    <>
                                                        <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                            {formatMoney(
                                                                summary.totals
                                                                    .ihss_deduction,
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                            {formatMoney(
                                                                summary.totals
                                                                    .isr_deduction,
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                            {formatMoney(
                                                                summary.totals
                                                                    .rap_deduction,
                                                            )}
                                                        </TableCell>
                                                    </>
                                                )}
                                                <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                    {formatMoney(
                                                        summary.totals
                                                            .loan_advance_deduction +
                                                            summary.totals
                                                                .late_deduction,
                                                    )}
                                                </TableCell>
                                                {showUnmappedOther && (
                                                    <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                                                        {formatMoney(
                                                            hasPresetColumns
                                                                ? summary.totals
                                                                      .unmapped_other_deductions ||
                                                                      0
                                                                : summary.totals
                                                                      .other_deductions ||
                                                                      0,
                                                        )}
                                                    </TableCell>
                                                )}
                                                <TableCell className="border-r border-border text-right font-mono text-xs whitespace-nowrap text-destructive">
                                                    {formatMoney(
                                                        summary.totals
                                                            .total_deductions,
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-right font-mono text-xs whitespace-nowrap text-primary">
                                                    {formatMoney(
                                                        summary.totals.net_pay,
                                                    )}
                                                </TableCell>
                                                <TableCell />
                                                <TableCell className="z-10 w-[88px] min-w-[88px] border-l border-border bg-muted/60 md:sticky md:right-0" />
                                            </TableRow>
                                        </TableFooter>
                                    )}
                                </Table>
                            </div>

                            {/* Official Footnotes Summary Card */}
                            <Card>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm font-semibold">
                                        Observaciones y Resumen de Deducciones
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-1 text-xs font-medium text-foreground">
                                    <p>
                                        *{' '}
                                        {formatMoney(
                                            summary.footnotes.overtime_total,
                                        )}{' '}
                                        Pago de Trabajo Extra del período
                                    </p>
                                    {hasPresetColumns ? (
                                        deductionColumns.map((col) => {
                                            const presetTotal =
                                                summary.totals
                                                    .preset_deductions?.[
                                                    String(col.id)
                                                ] ?? 0;

                                            if (
                                                presetTotal <= 0 &&
                                                ![
                                                    'ihss',
                                                    'isr',
                                                    'rap',
                                                ].includes(col.type)
                                            ) {
                                                return null;
                                            }

                                            return (
                                                <p key={col.id}>
                                                    * {formatMoney(presetTotal)}{' '}
                                                    Deducción Planilla —{' '}
                                                    {col.name}
                                                </p>
                                            );
                                        })
                                    ) : (
                                        <>
                                            <p>
                                                *{' '}
                                                {formatMoney(
                                                    summary.footnotes
                                                        .ihss_total,
                                                )}{' '}
                                                Deducción Planilla del IHSS a
                                                Empleados
                                            </p>
                                            <p>
                                                *{' '}
                                                {formatMoney(
                                                    summary.footnotes.rap_total,
                                                )}{' '}
                                                Deducción Planilla del RAP a
                                                Empleados
                                            </p>
                                            <p>
                                                *{' '}
                                                {formatMoney(
                                                    summary.footnotes.isr_total,
                                                )}{' '}
                                                Deducción Retención en la Fuente
                                                (I.S.R.) Empleados
                                            </p>
                                        </>
                                    )}
                                    {summary.footnotes.deduction_items.map(
                                        (item, idx) => (
                                            <p
                                                key={`${item.user_id}-${idx}`}
                                                className="text-amber-700 dark:text-amber-400"
                                            >
                                                * {formatMoney(item.amount)}{' '}
                                                Deducción a {item.user_name} por{' '}
                                                {item.label}
                                                {item.date_formatted
                                                    ? ` el día ${item.date_formatted}`
                                                    : ''}
                                            </p>
                                        ),
                                    )}
                                </CardContent>
                            </Card>
                        </>
                    )}
                </Deferred>
            </div>

            <UserDeductionsSheet
                open={deductionsSheetOpen}
                onOpenChange={setDeductionsSheetOpen}
                users={users}
                deductions={deductions}
                defaultStartDate={filters.date_from}
                defaultEndDate={filters.date_to}
            />

            <BulkDeductionsSheet
                open={bulkDeductionsSheetOpen}
                onOpenChange={setBulkDeductionsSheetOpen}
                onSuccess={() => {
                    router.reload({
                        only: ['summary', 'deductions'],
                    });
                }}
            />

            <PayrollEmployeeDetailSheet
                open={!!detailRow}
                onOpenChange={(v) => !v && setDetailRow(null)}
                row={detailRow}
                dateFrom={filters.date_from}
                dateTo={filters.date_to}
                customerId={filters.customer_id}
                canManage={canManage}
                canEditCommissions={canEditCommissions}
                initialTab={detailTab}
                onCommissionUpdated={() => {
                    router.reload({
                        only: ['summary'],
                    });
                }}
            />
        </>
    );
}
