import {
    AlertTriangle,
    CheckCircle2,
    Layers,
    Plus,
    RefreshCw,
    Replace,
    Search,
    SlidersHorizontal,
    Trash2,
    Users,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
    bulkAssign,
    bulkPreview,
} from '@/actions/App/Http/Controllers/UserDeductionController';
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
import { Checkbox } from '@/components/ui/checkbox';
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
import { Spinner } from '@/components/ui/spinner';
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
import { getCsrfToken } from '@/pages/specimens/report-editor/actions/client';

interface DeductionPresetItem {
    id: number;
    type: 'ihss' | 'isr' | 'rap' | 'other' | string;
    name: string;
    calculation_type: 'fixed' | 'percentage';
    min_salary: string | number | null;
    max_salary: string | number | null;
    default_amount: string | number | null;
    percentage: string | number | null;
    notes: string | null;
}

interface EmployeeProfileDeduction {
    id: number;
    preset_id: number | null;
    type: string;
    name: string;
    calculation_type: 'fixed' | 'percentage';
    installment_amount: number;
    percentage: number | null;
    status: string;
}

interface BulkPreviewEmployee {
    id: number;
    name: string;
    email: string;
    employee_code: string | null;
    role_name: string | null;
    receives_payroll: boolean;
    monthly_salary: number | null;
    profile_deductions: EmployeeProfileDeduction[];
}

interface BulkPreviewResponse {
    presets: DeductionPresetItem[];
    employees: BulkPreviewEmployee[];
    can_view_salaries: boolean;
}

interface BulkAssignResponse {
    success: boolean;
    message: string;
    updated_employees: number;
    applied_count: number;
    skipped_by_bracket: number;
}

interface DeductionDraftRow {
    rowKey: string;
    preset_id: string;
    name: string;
    calculation_type: 'fixed' | 'percentage';
    installment_amount: string;
    percentage: string;
}

type BulkMode = 'merge' | 'replace';
type EmployeeScope = 'payroll' | 'all';

interface Props {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSuccess: () => void;
}

const PRESET_TYPE_LABELS: Record<string, string> = {
    ihss: 'IHSS',
    isr: 'I.S.R.',
    rap: 'RAP',
    other: 'Otra',
};

function formatCurrency(val: number): string {
    return `L. ${val.toLocaleString('es-HN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
}

function formatNumberTrimmed(val: number): string {
    return Number(val.toFixed(4)).toString();
}

function createRowKey(): string {
    return `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createDraftRowFromPreset(
    preset?: DeductionPresetItem,
): DeductionDraftRow {
    if (!preset) {
        return {
            rowKey: createRowKey(),
            preset_id: '',
            name: '',
            calculation_type: 'fixed',
            installment_amount: '',
            percentage: '',
        };
    }

    const calcType: 'fixed' | 'percentage' =
        preset.calculation_type === 'percentage' ? 'percentage' : 'fixed';
    const defaultAmount =
        preset.default_amount !== null && preset.default_amount !== undefined
            ? Number(preset.default_amount)
            : 0;
    const defaultPercentage =
        preset.percentage !== null && preset.percentage !== undefined
            ? Number(preset.percentage)
            : 0;

    return {
        rowKey: createRowKey(),
        preset_id: String(preset.id),
        name: preset.name,
        calculation_type: calcType,
        installment_amount:
            calcType === 'fixed' && defaultAmount > 0
                ? String(defaultAmount)
                : '',
        percentage:
            calcType === 'percentage' && defaultPercentage > 0
                ? formatNumberTrimmed(defaultPercentage)
                : '',
    };
}

function formatPresetRange(preset: DeductionPresetItem): string | null {
    const min =
        preset.min_salary !== null && preset.min_salary !== ''
            ? Number(preset.min_salary)
            : null;
    const max =
        preset.max_salary !== null && preset.max_salary !== ''
            ? Number(preset.max_salary)
            : null;

    if (min === null && max === null) {
        return null;
    }

    if (min !== null && max !== null) {
        return `${formatCurrency(min)} - ${formatCurrency(max)}`;
    }

    if (min !== null && min > 0) {
        return `Desde ${formatCurrency(min)}`;
    }

    if (max !== null) {
        return `Hasta ${formatCurrency(max)}`;
    }

    return null;
}

function BulkDeductionsSkeleton() {
    return (
        <div className="space-y-6 p-6">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Skeleton className="h-24 rounded-lg" />
                <Skeleton className="h-24 rounded-lg" />
            </div>
            <Skeleton className="h-12 rounded-lg" />
            <div className="space-y-3">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-20 rounded-lg" />
                <Skeleton className="h-20 rounded-lg" />
            </div>
            <div className="space-y-3">
                <Skeleton className="h-10 rounded-md" />
                <Skeleton className="h-64 rounded-md" />
            </div>
        </div>
    );
}

export function BulkDeductionsSheet({ open, onOpenChange, onSuccess }: Props) {
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [presets, setPresets] = useState<DeductionPresetItem[]>([]);
    const [employees, setEmployees] = useState<BulkPreviewEmployee[]>([]);
    const [canViewSalaries, setCanViewSalaries] = useState(false);

    const [mode, setMode] = useState<BulkMode>('merge');
    const [respectBrackets, setRespectBrackets] = useState(false);
    const [rows, setRows] = useState<DeductionDraftRow[]>([]);
    const [quickPresetValue, setQuickPresetValue] = useState('');

    const [scope, setScope] = useState<EmployeeScope>('payroll');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedIds, setSelectedIds] = useState<number[]>([]);

    const [confirmOpen, setConfirmOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [validationError, setValidationError] = useState<string | null>(null);

    const fetchPreviewData = useCallback(async () => {
        setLoading(true);
        setLoadError(null);

        try {
            const response = await fetch(bulkPreview.url(), {
                method: 'GET',
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            if (!response.ok) {
                throw new Error(
                    `No se pudieron cargar los datos (${response.status}).`,
                );
            }

            const data = (await response.json()) as BulkPreviewResponse;

            setPresets(data.presets ?? []);
            setEmployees(data.employees ?? []);
            setCanViewSalaries(Boolean(data.can_view_salaries));

            const defaultPayrollIds = (data.employees ?? [])
                .filter((e) => e.receives_payroll)
                .map((e) => e.id);

            setSelectedIds(
                defaultPayrollIds.length > 0
                    ? defaultPayrollIds
                    : (data.employees ?? []).map((e) => e.id),
            );
            setScope(defaultPayrollIds.length > 0 ? 'payroll' : 'all');
        } catch (err) {
            const message =
                err instanceof Error
                    ? err.message
                    : 'Error al cargar colaboradores y tipos de deducción.';
            setLoadError(message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!open) {
            return;
        }

        const timer = window.setTimeout(() => {
            setMode('merge');
            setRespectBrackets(false);
            setRows([]);
            setQuickPresetValue('');
            setSearchQuery('');
            setValidationError(null);
            setConfirmOpen(false);
            void fetchPreviewData();
        }, 0);

        return () => window.clearTimeout(timer);
    }, [open, fetchPreviewData]);

    const payrollCount = employees.filter((e) => e.receives_payroll).length;

    const normalizedSearch = searchQuery.trim().toLowerCase();
    const visibleEmployees = employees.filter((employee) => {
        if (scope === 'payroll' && !employee.receives_payroll) {
            return false;
        }

        if (!normalizedSearch) {
            return true;
        }

        return (
            employee.name.toLowerCase().includes(normalizedSearch) ||
            (employee.employee_code ?? '')
                .toLowerCase()
                .includes(normalizedSearch) ||
            (employee.role_name ?? '').toLowerCase().includes(normalizedSearch)
        );
    });

    const selectedSet = new Set(selectedIds);
    const visibleIds = visibleEmployees.map((e) => e.id);
    const allVisibleSelected =
        visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
    const someVisibleSelected =
        !allVisibleSelected && visibleIds.some((id) => selectedSet.has(id));

    const toggleEmployee = (id: number) => {
        setSelectedIds((prev) =>
            prev.includes(id)
                ? prev.filter((item) => item !== id)
                : [...prev, id],
        );
    };

    const toggleAllVisible = () => {
        if (allVisibleSelected) {
            const visibleSet = new Set(visibleIds);
            setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
        } else {
            setSelectedIds((prev) =>
                Array.from(new Set([...prev, ...visibleIds])),
            );
        }
    };

    const handleQuickAddPreset = (presetIdStr: string) => {
        const preset = presets.find((p) => String(p.id) === presetIdStr);

        if (!preset) {
            return;
        }

        setRows((prev) => [...prev, createDraftRowFromPreset(preset)]);
        setQuickPresetValue('');
        setValidationError(null);
    };

    const handleAddEmptyRow = () => {
        setRows((prev) => [...prev, createDraftRowFromPreset()]);
        setValidationError(null);
    };

    const handleUpdateRow = (
        rowKey: string,
        patch: Partial<DeductionDraftRow>,
    ) => {
        setRows((prev) =>
            prev.map((row) =>
                row.rowKey === rowKey ? { ...row, ...patch } : row,
            ),
        );
        setValidationError(null);
    };

    const handleRowPresetChange = (rowKey: string, presetIdStr: string) => {
        const preset = presets.find((p) => String(p.id) === presetIdStr);

        if (!preset) {
            return;
        }

        const calcType: 'fixed' | 'percentage' =
            preset.calculation_type === 'percentage' ? 'percentage' : 'fixed';
        const defaultAmount =
            preset.default_amount !== null &&
            preset.default_amount !== undefined
                ? Number(preset.default_amount)
                : 0;
        const defaultPercentage =
            preset.percentage !== null && preset.percentage !== undefined
                ? Number(preset.percentage)
                : 0;

        handleUpdateRow(rowKey, {
            preset_id: String(preset.id),
            name: preset.name,
            calculation_type: calcType,
            installment_amount:
                calcType === 'fixed' && defaultAmount > 0
                    ? String(defaultAmount)
                    : '',
            percentage:
                calcType === 'percentage' && defaultPercentage > 0
                    ? formatNumberTrimmed(defaultPercentage)
                    : '',
        });
    };

    const handleRowCalcTypeChange = (
        rowKey: string,
        nextType: 'fixed' | 'percentage',
    ) => {
        handleUpdateRow(rowKey, {
            calculation_type: nextType,
            installment_amount: nextType === 'fixed' ? '' : '',
            percentage: nextType === 'percentage' ? '' : '',
        });
    };

    const handleRemoveRow = (rowKey: string) => {
        setRows((prev) => prev.filter((row) => row.rowKey !== rowKey));
        setValidationError(null);
    };

    const presetMap = new Map<number, DeductionPresetItem>(
        presets.map((p) => [p.id, p]),
    );

    const validateBeforeConfirm = (): string | null => {
        if (selectedIds.length === 0) {
            return 'Seleccione al menos un colaborador para continuar.';
        }

        if (mode === 'merge' && rows.length === 0) {
            return 'Agregue al menos una deducción para aplicar en modo Aplicar / Actualizar.';
        }

        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const indexLabel = `Fila #${i + 1}`;

            if (!row.preset_id) {
                return `${indexLabel}: seleccione un tipo de deducción.`;
            }

            if (!row.name.trim()) {
                return `${indexLabel}: ingrese el nombre o concepto.`;
            }

            if (row.calculation_type === 'fixed') {
                const amount = Number(row.installment_amount);

                if (!Number.isFinite(amount) || amount <= 0) {
                    return `${indexLabel}: el valor fijo quincenal debe ser mayor a 0.`;
                }
            } else {
                const pct = Number(row.percentage);

                if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
                    return `${indexLabel}: el porcentaje debe estar entre 0.01% y 100%.`;
                }
            }
        }

        return null;
    };

    const handleRequestConfirm = () => {
        const error = validateBeforeConfirm();

        if (error) {
            setValidationError(error);
            toast.error(error);

            return;
        }

        setValidationError(null);
        setConfirmOpen(true);
    };

    const handleConfirmSubmit = async () => {
        setSubmitting(true);

        const payload = {
            mode,
            user_ids: selectedIds,
            respect_salary_brackets: respectBrackets,
            deductions: rows.map((row) => ({
                preset_id: Number(row.preset_id),
                name: row.name.trim(),
                calculation_type: row.calculation_type,
                installment_amount:
                    row.calculation_type === 'fixed'
                        ? Number(row.installment_amount)
                        : null,
                percentage:
                    row.calculation_type === 'percentage'
                        ? Number(row.percentage)
                        : null,
            })),
        };

        try {
            const response = await fetch(bulkAssign.url(), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': getCsrfToken(),
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify(payload),
            });

            const data = (await response.json().catch(() => ({}))) as Partial<
                BulkAssignResponse & {
                    message?: string;
                    errors?: Record<string, string[]>;
                }
            >;

            if (!response.ok) {
                const firstFieldError = data.errors
                    ? Object.values(data.errors)[0]?.[0]
                    : null;
                const message =
                    firstFieldError ||
                    data.message ||
                    `Error al asignar deducciones (${response.status}).`;

                setValidationError(message);
                toast.error(message);
                setConfirmOpen(false);

                return;
            }

            const successMessage =
                data.message || 'Deducciones masivas aplicadas correctamente.';

            if (data.skipped_by_bracket && data.skipped_by_bracket > 0) {
                toast.success(
                    `${successMessage} (${data.skipped_by_bracket} omitida(s) por rango salarial).`,
                );
            } else {
                toast.success(successMessage);
            }

            setConfirmOpen(false);
            onOpenChange(false);
            onSuccess();
        } catch (err) {
            const message =
                err instanceof Error
                    ? err.message
                    : 'No se pudo completar la asignación masiva.';
            toast.error(message);
            setConfirmOpen(false);
        } finally {
            setSubmitting(false);
        }
    };

    const computeEmployeePreview = (employee: BulkPreviewEmployee) => {
        const monthlySalary = employee.monthly_salary;
        const biweeklySalary =
            monthlySalary !== null ? monthlySalary / 2 : null;

        type PreviewItem = {
            key: string;
            preset_id: number | null;
            name: string;
            calculation_type: 'fixed' | 'percentage';
            amount: number | null;
            percentage: number | null;
            isNewOrUpdated: boolean;
        };

        const baseItems: PreviewItem[] =
            mode === 'merge'
                ? employee.profile_deductions.map((d) => ({
                      key: `existing-${d.id}`,
                      preset_id: d.preset_id,
                      name: d.name,
                      calculation_type: d.calculation_type,
                      amount:
                          d.calculation_type === 'percentage' &&
                          d.percentage !== null
                              ? biweeklySalary !== null
                                  ? Math.round(
                                        biweeklySalary *
                                            (d.percentage / 100) *
                                            100,
                                    ) / 100
                                  : null
                              : d.installment_amount,
                      percentage: d.percentage,
                      isNewOrUpdated: false,
                  }))
                : [];

        const result = [...baseItems];
        let skippedCount = 0;

        for (const row of rows) {
            const presetId = Number(row.preset_id);

            if (!presetId || !row.name.trim()) {
                continue;
            }

            const preset = presetMap.get(presetId);

            if (respectBrackets && preset && monthlySalary !== null) {
                const minSal =
                    preset.min_salary !== null ? Number(preset.min_salary) : 0;
                const maxSal =
                    preset.max_salary !== null
                        ? Number(preset.max_salary)
                        : null;

                if (
                    monthlySalary < minSal ||
                    (maxSal !== null && monthlySalary > maxSal)
                ) {
                    skippedCount++;
                    continue;
                }
            }

            const pct =
                row.calculation_type === 'percentage'
                    ? Number(row.percentage)
                    : null;
            const fixedVal =
                row.calculation_type === 'fixed'
                    ? Number(row.installment_amount)
                    : null;

            const computedAmount =
                row.calculation_type === 'percentage'
                    ? pct && biweeklySalary !== null
                        ? Math.round(biweeklySalary * (pct / 100) * 100) / 100
                        : null
                    : fixedVal && Number.isFinite(fixedVal)
                      ? Math.round(fixedVal * 100) / 100
                      : null;

            const nextItem: PreviewItem = {
                key: `draft-${row.rowKey}`,
                preset_id: presetId,
                name: row.name.trim(),
                calculation_type: row.calculation_type,
                amount: computedAmount,
                percentage: pct && Number.isFinite(pct) ? pct : null,
                isNewOrUpdated: true,
            };

            if (mode === 'merge') {
                const exactIdx = result.findIndex(
                    (it) =>
                        it.preset_id === presetId &&
                        it.name.toLowerCase() === nextItem.name.toLowerCase(),
                );
                const presetIdx =
                    exactIdx >= 0
                        ? exactIdx
                        : result.findIndex((it) => it.preset_id === presetId);

                if (presetIdx >= 0) {
                    result[presetIdx] = nextItem;
                } else {
                    result.push(nextItem);
                }
            } else {
                result.push(nextItem);
            }
        }

        const hasUnknownAmount = result.some((item) => item.amount === null);
        const totalQuincenal = result.reduce(
            (sum, item) => sum + (item.amount ?? 0),
            0,
        );

        return {
            items: result,
            totalQuincenal,
            hasUnknownAmount,
            skippedCount,
        };
    };

    const selectedEmployeesCount = selectedIds.length;

    return (
        <>
            <Sheet open={open} onOpenChange={onOpenChange}>
                <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-[95vw] md:max-w-[980px] lg:max-w-[1180px]">
                    <div className="border-b pb-4">
                        <HeadingSheet
                            title={
                                <span className="flex items-center gap-2">
                                    <SlidersHorizontal className="h-5 w-5 text-primary" />
                                    Deducciones Masivas
                                </span>
                            }
                            description="Asigne o sobrescriba deducciones quincenales recurrentes de perfil para múltiples colaboradores en una sola operación."
                        />
                    </div>

                    <div className="flex-1 overflow-y-auto">
                        {loading ? (
                            <BulkDeductionsSkeleton />
                        ) : loadError ? (
                            <div className="flex flex-col items-center justify-center gap-3 p-10 text-center">
                                <AlertTriangle className="h-8 w-8 text-destructive" />
                                <p className="text-sm font-medium text-destructive">
                                    {loadError}
                                </p>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => void fetchPreviewData()}
                                >
                                    <RefreshCw className="mr-2 h-4 w-4" />
                                    Reintentar
                                </Button>
                            </div>
                        ) : (
                            <div className="space-y-6 p-6">
                                {/* Section 1: Mode & Options */}
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <h2 className="text-sm font-semibold">
                                                1. Modo de Aplicación
                                            </h2>
                                            <p className="text-xs text-muted-foreground">
                                                Elija si desea sumar/actualizar
                                                o reemplazar las deducciones de
                                                perfil existentes.
                                            </p>
                                        </div>
                                    </div>

                                    <div
                                        className="grid grid-cols-1 gap-3 md:grid-cols-2"
                                        role="radiogroup"
                                        aria-label="Modo de aplicación de deducciones"
                                    >
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={mode === 'merge'}
                                            onClick={() => {
                                                setMode('merge');
                                                setValidationError(null);
                                            }}
                                            className={cn(
                                                'flex items-start gap-3 rounded-lg border p-4 text-left transition-colors',
                                                mode === 'merge'
                                                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                                                    : 'border-border bg-card hover:bg-muted/40',
                                            )}
                                        >
                                            <div
                                                className={cn(
                                                    'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                                                    mode === 'merge'
                                                        ? 'bg-primary text-primary-foreground'
                                                        : 'bg-muted text-muted-foreground',
                                                )}
                                            >
                                                <Layers className="h-4 w-4" />
                                            </div>
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-sm font-semibold">
                                                        Aplicar / Actualizar
                                                    </span>
                                                    <Badge
                                                        variant="secondary"
                                                        className="text-[10px]"
                                                    >
                                                        Recomendado
                                                    </Badge>
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                    Agrega las deducciones
                                                    configuradas o actualiza las
                                                    que coincidan con el mismo
                                                    tipo, conservando las demás
                                                    deducciones activas del
                                                    colaborador.
                                                </p>
                                            </div>
                                        </button>

                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={mode === 'replace'}
                                            onClick={() => {
                                                setMode('replace');
                                                setValidationError(null);
                                            }}
                                            className={cn(
                                                'flex items-start gap-3 rounded-lg border p-4 text-left transition-colors',
                                                mode === 'replace'
                                                    ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500 dark:bg-amber-950/30'
                                                    : 'border-border bg-card hover:bg-muted/40',
                                            )}
                                        >
                                            <div
                                                className={cn(
                                                    'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                                                    mode === 'replace'
                                                        ? 'bg-amber-500 text-white'
                                                        : 'bg-muted text-muted-foreground',
                                                )}
                                            >
                                                <Replace className="h-4 w-4" />
                                            </div>
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-sm font-semibold">
                                                        Sobrescribir Todas
                                                    </span>
                                                    <Badge
                                                        variant="outline"
                                                        className="border-amber-300 bg-amber-100/70 text-[10px] text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                                    >
                                                        Reemplazo total
                                                    </Badge>
                                                </div>
                                                <p className="text-xs text-muted-foreground">
                                                    Elimina las deducciones de
                                                    perfil previas de los
                                                    colaboradores seleccionados
                                                    y asigna únicamente las
                                                    configuradas abajo.
                                                </p>
                                            </div>
                                        </button>
                                    </div>

                                    {mode === 'replace' && (
                                        <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                            <div>
                                                <span className="font-semibold">
                                                    Modo sobrescribir activo:
                                                </span>{' '}
                                                Se reemplazarán todas las
                                                deducciones recurrentes de
                                                perfil (IHSS, ISR, RAP, otras)
                                                de los colaboradores marcados.
                                                Los préstamos y anticipos NO se
                                                verán afectados.
                                            </div>
                                        </div>
                                    )}

                                    <div className="flex items-center justify-between gap-4 rounded-md border bg-muted/30 px-4 py-3">
                                        <div className="space-y-0.5">
                                            <Label
                                                htmlFor="respect-salary-brackets"
                                                className="cursor-pointer text-sm font-medium"
                                            >
                                                Respetar rangos salariales de
                                                cada tipo de deducción
                                            </Label>
                                            <p className="text-xs text-muted-foreground">
                                                Cuando está activo, los tipos de
                                                deducción con salario mínimo o
                                                máximo solo se aplican a
                                                colaboradores dentro de ese
                                                rango.
                                            </p>
                                        </div>
                                        <Switch
                                            id="respect-salary-brackets"
                                            checked={respectBrackets}
                                            onCheckedChange={setRespectBrackets}
                                        />
                                    </div>
                                </div>

                                <Separator />

                                {/* Section 2: Deductions Builder */}
                                <div className="space-y-3">
                                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div>
                                            <h2 className="flex items-center gap-2 text-sm font-semibold">
                                                2. Deducciones a Asignar
                                                <Badge
                                                    variant="secondary"
                                                    className="font-mono text-xs"
                                                >
                                                    {rows.length}
                                                </Badge>
                                            </h2>
                                            <p className="text-xs text-muted-foreground">
                                                Seleccione tipos de deducción
                                                preconfigurados o personalice el
                                                monto quincenal o porcentaje.
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            <Select
                                                value={quickPresetValue}
                                                onValueChange={
                                                    handleQuickAddPreset
                                                }
                                            >
                                                <SelectTrigger className="h-10 w-full sm:w-[260px]">
                                                    <SelectValue placeholder="Agregar tipo de deducción..." />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {presets.map((preset) => {
                                                        const typeLabel =
                                                            PRESET_TYPE_LABELS[
                                                                preset.type
                                                            ] || preset.type;
                                                        const valLabel =
                                                            preset.calculation_type ===
                                                            'percentage'
                                                                ? `${formatNumberTrimmed(Number(preset.percentage ?? 0))}%`
                                                                : formatCurrency(
                                                                      Number(
                                                                          preset.default_amount ??
                                                                              0,
                                                                      ),
                                                                  );

                                                        return (
                                                            <SelectItem
                                                                key={preset.id}
                                                                value={String(
                                                                    preset.id,
                                                                )}
                                                            >
                                                                <span className="font-medium">
                                                                    {
                                                                        preset.name
                                                                    }
                                                                </span>{' '}
                                                                <span className="text-xs text-muted-foreground">
                                                                    ({typeLabel}{' '}
                                                                    · {valLabel}
                                                                    )
                                                                </span>
                                                            </SelectItem>
                                                        );
                                                    })}
                                                </SelectContent>
                                            </Select>

                                            <Button
                                                type="button"
                                                variant="outline"
                                                className="h-10"
                                                onClick={handleAddEmptyRow}
                                            >
                                                <Plus className="mr-1.5 h-4 w-4" />
                                                Agregar fila
                                            </Button>
                                        </div>
                                    </div>

                                    {rows.length === 0 ? (
                                        <div className="rounded-md border border-dashed bg-muted/20 p-6 text-center">
                                            <p className="text-sm font-medium text-foreground">
                                                No hay deducciones configuradas
                                                aún
                                            </p>
                                            <p className="mt-1 text-xs text-muted-foreground">
                                                {mode === 'replace'
                                                    ? 'Agregue las deducciones que reemplazarán las actuales, o deje la lista vacía si desea limpiar todas las deducciones de perfil de los colaboradores seleccionados.'
                                                    : 'Seleccione un tipo de deducción del selector superior o haga clic en "Agregar fila".'}
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="space-y-2.5">
                                            {rows.map((row) => {
                                                const preset = row.preset_id
                                                    ? presetMap.get(
                                                          Number(row.preset_id),
                                                      )
                                                    : undefined;
                                                const rangeLabel = preset
                                                    ? formatPresetRange(preset)
                                                    : null;

                                                return (
                                                    <div
                                                        key={row.rowKey}
                                                        className="rounded-md border bg-card p-3"
                                                    >
                                                        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
                                                            <div className="space-y-1.5 md:col-span-4">
                                                                <Label className="text-xs text-muted-foreground">
                                                                    Tipo de
                                                                    Deducción *
                                                                </Label>
                                                                <Select
                                                                    value={
                                                                        row.preset_id
                                                                    }
                                                                    onValueChange={(
                                                                        val,
                                                                    ) =>
                                                                        handleRowPresetChange(
                                                                            row.rowKey,
                                                                            val,
                                                                        )
                                                                    }
                                                                >
                                                                    <SelectTrigger className="h-10">
                                                                        <SelectValue placeholder="Seleccionar tipo..." />
                                                                    </SelectTrigger>
                                                                    <SelectContent>
                                                                        {presets.map(
                                                                            (
                                                                                p,
                                                                            ) => (
                                                                                <SelectItem
                                                                                    key={
                                                                                        p.id
                                                                                    }
                                                                                    value={String(
                                                                                        p.id,
                                                                                    )}
                                                                                >
                                                                                    {
                                                                                        p.name
                                                                                    }
                                                                                </SelectItem>
                                                                            ),
                                                                        )}
                                                                    </SelectContent>
                                                                </Select>
                                                            </div>

                                                            <div className="space-y-1.5 md:col-span-3">
                                                                <Label className="text-xs text-muted-foreground">
                                                                    Nombre /
                                                                    Concepto *
                                                                </Label>
                                                                <Input
                                                                    className="h-10"
                                                                    placeholder="Ej. IHSS, RAP, ISR..."
                                                                    value={
                                                                        row.name
                                                                    }
                                                                    onChange={(
                                                                        e,
                                                                    ) =>
                                                                        handleUpdateRow(
                                                                            row.rowKey,
                                                                            {
                                                                                name: e
                                                                                    .target
                                                                                    .value,
                                                                            },
                                                                        )
                                                                    }
                                                                />
                                                            </div>

                                                            <div className="space-y-1.5 md:col-span-2">
                                                                <Label className="text-xs text-muted-foreground">
                                                                    Cálculo *
                                                                </Label>
                                                                <Select
                                                                    value={
                                                                        row.calculation_type
                                                                    }
                                                                    onValueChange={(
                                                                        val:
                                                                            | 'fixed'
                                                                            | 'percentage',
                                                                    ) =>
                                                                        handleRowCalcTypeChange(
                                                                            row.rowKey,
                                                                            val,
                                                                        )
                                                                    }
                                                                >
                                                                    <SelectTrigger className="h-10">
                                                                        <SelectValue />
                                                                    </SelectTrigger>
                                                                    <SelectContent>
                                                                        <SelectItem value="fixed">
                                                                            Valor
                                                                            Fijo
                                                                            (L.)
                                                                        </SelectItem>
                                                                        <SelectItem value="percentage">
                                                                            Porcentaje
                                                                            (%)
                                                                        </SelectItem>
                                                                    </SelectContent>
                                                                </Select>
                                                            </div>

                                                            <div className="space-y-1.5 md:col-span-2">
                                                                <Label className="text-xs text-muted-foreground">
                                                                    {row.calculation_type ===
                                                                    'percentage'
                                                                        ? 'Porcentaje (%) *'
                                                                        : 'Cuota Quincenal (L.) *'}
                                                                </Label>
                                                                {row.calculation_type ===
                                                                'percentage' ? (
                                                                    <div className="relative">
                                                                        <Input
                                                                            type="number"
                                                                            step="0.01"
                                                                            min="0.01"
                                                                            max="100"
                                                                            placeholder="0.00"
                                                                            className="h-10 pr-7 font-mono"
                                                                            value={
                                                                                row.percentage
                                                                            }
                                                                            onChange={(
                                                                                e,
                                                                            ) =>
                                                                                handleUpdateRow(
                                                                                    row.rowKey,
                                                                                    {
                                                                                        percentage:
                                                                                            e
                                                                                                .target
                                                                                                .value,
                                                                                    },
                                                                                )
                                                                            }
                                                                        />
                                                                        <span className="pointer-events-none absolute top-2.5 right-2.5 font-mono text-xs text-muted-foreground">
                                                                            %
                                                                        </span>
                                                                    </div>
                                                                ) : (
                                                                    <div className="relative">
                                                                        <span className="pointer-events-none absolute top-2.5 left-2.5 font-mono text-xs text-muted-foreground">
                                                                            L.
                                                                        </span>
                                                                        <Input
                                                                            type="number"
                                                                            step="0.01"
                                                                            min="0.01"
                                                                            placeholder="0.00"
                                                                            className="h-10 pl-7 font-mono"
                                                                            value={
                                                                                row.installment_amount
                                                                            }
                                                                            onChange={(
                                                                                e,
                                                                            ) =>
                                                                                handleUpdateRow(
                                                                                    row.rowKey,
                                                                                    {
                                                                                        installment_amount:
                                                                                            e
                                                                                                .target
                                                                                                .value,
                                                                                    },
                                                                                )
                                                                            }
                                                                        />
                                                                    </div>
                                                                )}
                                                            </div>

                                                            <div className="flex justify-end md:col-span-1">
                                                                <Button
                                                                    type="button"
                                                                    variant="ghost"
                                                                    size="icon"
                                                                    className="h-10 w-10 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                                    onClick={() =>
                                                                        handleRemoveRow(
                                                                            row.rowKey,
                                                                        )
                                                                    }
                                                                    title="Eliminar fila"
                                                                >
                                                                    <Trash2 className="h-4 w-4" />
                                                                </Button>
                                                            </div>
                                                        </div>

                                                        {rangeLabel && (
                                                            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                                                <Badge
                                                                    variant="outline"
                                                                    className="font-mono text-[11px] font-normal"
                                                                >
                                                                    Rango
                                                                    salarial
                                                                    mensual:{' '}
                                                                    {rangeLabel}
                                                                </Badge>
                                                                {!respectBrackets && (
                                                                    <span>
                                                                        (Ignorado
                                                                        porque
                                                                        el
                                                                        filtro
                                                                        de
                                                                        rangos
                                                                        está
                                                                        desactivado)
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}

                                    {validationError && (
                                        <p className="text-xs font-medium text-destructive">
                                            {validationError}
                                        </p>
                                    )}
                                </div>

                                <Separator />

                                {/* Section 3: Employee Selection & Live Preview */}
                                <div className="space-y-3">
                                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div>
                                            <h2 className="flex items-center gap-2 text-sm font-semibold">
                                                <Users className="h-4 w-4 text-primary" />
                                                3. Colaboradores Destino y Vista
                                                Previa
                                            </h2>
                                            <p className="text-xs text-muted-foreground">
                                                Marque los colaboradores a los
                                                que se aplicará esta
                                                configuración.
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setScope('payroll')
                                                    }
                                                    className={cn(
                                                        'rounded-sm px-3 py-1.5 text-xs font-medium transition-colors',
                                                        scope === 'payroll'
                                                            ? 'bg-background text-foreground shadow-xs'
                                                            : 'text-muted-foreground hover:text-foreground',
                                                    )}
                                                >
                                                    Solo en planilla (
                                                    {payrollCount})
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setScope('all')
                                                    }
                                                    className={cn(
                                                        'rounded-sm px-3 py-1.5 text-xs font-medium transition-colors',
                                                        scope === 'all'
                                                            ? 'bg-background text-foreground shadow-xs'
                                                            : 'text-muted-foreground hover:text-foreground',
                                                    )}
                                                >
                                                    Todos los activos (
                                                    {employees.length})
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="relative flex-1">
                                            <Search className="absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
                                            <Input
                                                className="h-10 pl-9"
                                                placeholder="Buscar colaborador por nombre, código o rol..."
                                                value={searchQuery}
                                                onChange={(e) =>
                                                    setSearchQuery(
                                                        e.target.value,
                                                    )
                                                }
                                            />
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="h-10"
                                                onClick={() =>
                                                    setSelectedIds((prev) =>
                                                        Array.from(
                                                            new Set([
                                                                ...prev,
                                                                ...visibleIds,
                                                            ]),
                                                        ),
                                                    )
                                                }
                                                disabled={
                                                    visibleIds.length === 0
                                                }
                                            >
                                                Seleccionar visibles
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="h-10"
                                                onClick={() =>
                                                    setSelectedIds([])
                                                }
                                                disabled={
                                                    selectedIds.length === 0
                                                }
                                            >
                                                Limpiar
                                            </Button>
                                        </div>
                                    </div>

                                    <div className="overflow-x-auto rounded-md border bg-card">
                                        <Table>
                                            <TableHeader>
                                                <TableRow className="bg-muted/40">
                                                    <TableHead className="w-10">
                                                        <Checkbox
                                                            checked={
                                                                allVisibleSelected
                                                                    ? true
                                                                    : someVisibleSelected
                                                                      ? 'indeterminate'
                                                                      : false
                                                            }
                                                            onCheckedChange={
                                                                toggleAllVisible
                                                            }
                                                            aria-label="Seleccionar todos los colaboradores visibles"
                                                        />
                                                    </TableHead>
                                                    <TableHead className="min-w-[200px]">
                                                        Colaborador
                                                    </TableHead>
                                                    <TableHead className="min-w-[220px]">
                                                        Deducciones Actuales
                                                    </TableHead>
                                                    <TableHead className="min-w-[240px]">
                                                        Vista Previa Resultante
                                                    </TableHead>
                                                    <TableHead className="text-right whitespace-nowrap">
                                                        Est. Quincenal
                                                    </TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {visibleEmployees.length ===
                                                0 ? (
                                                    <TableRow>
                                                        <TableCell
                                                            colSpan={5}
                                                            className="py-8 text-center text-sm text-muted-foreground"
                                                        >
                                                            No se encontraron
                                                            colaboradores con
                                                            los filtros
                                                            actuales.
                                                        </TableCell>
                                                    </TableRow>
                                                ) : (
                                                    visibleEmployees.map(
                                                        (employee) => {
                                                            const isSelected =
                                                                selectedSet.has(
                                                                    employee.id,
                                                                );
                                                            const preview =
                                                                computeEmployeePreview(
                                                                    employee,
                                                                );

                                                            return (
                                                                <TableRow
                                                                    key={
                                                                        employee.id
                                                                    }
                                                                    className={cn(
                                                                        'cursor-pointer',
                                                                        isSelected &&
                                                                            'bg-primary/[0.03]',
                                                                    )}
                                                                    onClick={() =>
                                                                        toggleEmployee(
                                                                            employee.id,
                                                                        )
                                                                    }
                                                                >
                                                                    <TableCell
                                                                        onClick={(
                                                                            e,
                                                                        ) =>
                                                                            e.stopPropagation()
                                                                        }
                                                                    >
                                                                        <Checkbox
                                                                            checked={
                                                                                isSelected
                                                                            }
                                                                            onCheckedChange={() =>
                                                                                toggleEmployee(
                                                                                    employee.id,
                                                                                )
                                                                            }
                                                                            aria-label={`Seleccionar a ${employee.name}`}
                                                                        />
                                                                    </TableCell>

                                                                    <TableCell>
                                                                        <div className="font-medium">
                                                                            {
                                                                                employee.name
                                                                            }
                                                                        </div>
                                                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                                                            {employee.employee_code && (
                                                                                <span className="font-mono">
                                                                                    {
                                                                                        employee.employee_code
                                                                                    }
                                                                                </span>
                                                                            )}
                                                                            {employee.role_name && (
                                                                                <span>
                                                                                    ·{' '}
                                                                                    {
                                                                                        employee.role_name
                                                                                    }
                                                                                </span>
                                                                            )}
                                                                            {!employee.receives_payroll && (
                                                                                <Badge
                                                                                    variant="outline"
                                                                                    className="text-[10px]"
                                                                                >
                                                                                    Sin
                                                                                    planilla
                                                                                </Badge>
                                                                            )}
                                                                        </div>
                                                                    </TableCell>

                                                                    <TableCell>
                                                                        {employee
                                                                            .profile_deductions
                                                                            .length ===
                                                                        0 ? (
                                                                            <span className="text-xs text-muted-foreground">
                                                                                Sin
                                                                                deducciones
                                                                            </span>
                                                                        ) : (
                                                                            <div className="flex flex-wrap gap-1">
                                                                                {employee.profile_deductions.map(
                                                                                    (
                                                                                        ded,
                                                                                    ) => (
                                                                                        <Badge
                                                                                            key={
                                                                                                ded.id
                                                                                            }
                                                                                            variant="secondary"
                                                                                            className="text-[11px] font-normal text-nowrap"
                                                                                        >
                                                                                            {
                                                                                                ded.name
                                                                                            }

                                                                                            :{' '}
                                                                                            <span className="ml-1 font-mono">
                                                                                                {ded.calculation_type ===
                                                                                                    'percentage' &&
                                                                                                ded.percentage !==
                                                                                                    null
                                                                                                    ? `${formatNumberTrimmed(ded.percentage)}%`
                                                                                                    : formatCurrency(
                                                                                                          ded.installment_amount,
                                                                                                      )}
                                                                                            </span>
                                                                                        </Badge>
                                                                                    ),
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </TableCell>

                                                                    <TableCell>
                                                                        {!isSelected ? (
                                                                            <span className="text-xs text-muted-foreground italic">
                                                                                No
                                                                                seleccionado
                                                                            </span>
                                                                        ) : preview
                                                                              .items
                                                                              .length ===
                                                                          0 ? (
                                                                            <span className="text-xs text-amber-700 dark:text-amber-400">
                                                                                {mode ===
                                                                                'replace'
                                                                                    ? 'Se eliminarán deducciones de perfil'
                                                                                    : 'Sin cambios'}
                                                                            </span>
                                                                        ) : (
                                                                            <div className="flex flex-wrap gap-1">
                                                                                {preview.items.map(
                                                                                    (
                                                                                        item,
                                                                                    ) => (
                                                                                        <Badge
                                                                                            key={
                                                                                                item.key
                                                                                            }
                                                                                            variant={
                                                                                                item.isNewOrUpdated
                                                                                                    ? 'default'
                                                                                                    : 'outline'
                                                                                            }
                                                                                            className="text-[11px] font-normal text-nowrap"
                                                                                        >
                                                                                            {
                                                                                                item.name
                                                                                            }

                                                                                            :{' '}
                                                                                            <span className="ml-1 font-mono">
                                                                                                {item.calculation_type ===
                                                                                                    'percentage' &&
                                                                                                item.percentage !==
                                                                                                    null
                                                                                                    ? item.amount !==
                                                                                                          null &&
                                                                                                      canViewSalaries
                                                                                                        ? `${formatNumberTrimmed(item.percentage)}% (${formatCurrency(item.amount)})`
                                                                                                        : `${formatNumberTrimmed(item.percentage)}%`
                                                                                                    : item.amount !==
                                                                                                        null
                                                                                                      ? formatCurrency(
                                                                                                            item.amount,
                                                                                                        )
                                                                                                      : '—'}
                                                                                            </span>
                                                                                        </Badge>
                                                                                    ),
                                                                                )}
                                                                                {preview.skippedCount >
                                                                                    0 && (
                                                                                    <Badge
                                                                                        variant="outline"
                                                                                        className="border-amber-300 text-[10px] text-amber-700 dark:text-amber-400"
                                                                                    >
                                                                                        {
                                                                                            preview.skippedCount
                                                                                        }{' '}
                                                                                        omitida(s)
                                                                                        por
                                                                                        rango
                                                                                    </Badge>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </TableCell>

                                                                    <TableCell className="text-right font-mono text-xs font-medium text-nowrap">
                                                                        {!isSelected ? (
                                                                            <span className="text-muted-foreground">
                                                                                —
                                                                            </span>
                                                                        ) : preview.hasUnknownAmount &&
                                                                          !canViewSalaries ? (
                                                                            <span className="text-muted-foreground">
                                                                                Según
                                                                                salario
                                                                            </span>
                                                                        ) : (
                                                                            <span className="text-destructive">
                                                                                {formatCurrency(
                                                                                    preview.totalQuincenal,
                                                                                )}
                                                                            </span>
                                                                        )}
                                                                    </TableCell>
                                                                </TableRow>
                                                            );
                                                        },
                                                    )
                                                )}
                                            </TableBody>
                                        </Table>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Sticky Footer */}
                    <div className="flex flex-col gap-3 border-t bg-muted/20 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <Badge
                                variant="secondary"
                                className="font-mono text-xs"
                            >
                                {selectedEmployeesCount} colaborador(es)
                            </Badge>
                            <span>·</span>
                            <Badge
                                variant="outline"
                                className="font-mono text-xs"
                            >
                                {rows.length} deducción(es)
                            </Badge>
                            <span>·</span>
                            <span>
                                Modo:{' '}
                                <strong className="text-foreground">
                                    {mode === 'replace'
                                        ? 'Sobrescribir Todas'
                                        : 'Aplicar / Actualizar'}
                                </strong>
                            </span>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => onOpenChange(false)}
                                disabled={submitting}
                            >
                                Cancelar
                            </Button>
                            <Button
                                type="button"
                                variant={
                                    mode === 'replace'
                                        ? 'destructive'
                                        : 'default'
                                }
                                onClick={handleRequestConfirm}
                                disabled={
                                    loading ||
                                    submitting ||
                                    selectedEmployeesCount === 0
                                }
                            >
                                <CheckCircle2 className="mr-2 h-4 w-4" />
                                {mode === 'replace'
                                    ? 'Sobrescribir Deducciones'
                                    : 'Aplicar Deducciones'}
                            </Button>
                        </div>
                    </div>
                </SheetContent>
            </Sheet>

            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {mode === 'replace'
                                ? '¿Confirmar sobrescritura masiva de deducciones?'
                                : '¿Confirmar aplicación masiva de deducciones?'}
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-3 text-sm text-muted-foreground">
                                <p>
                                    {mode === 'replace' ? (
                                        <>
                                            Se{' '}
                                            <strong className="text-foreground">
                                                reemplazarán todas las
                                                deducciones recurrentes de
                                                perfil
                                            </strong>{' '}
                                            de{' '}
                                            <strong className="text-foreground">
                                                {selectedEmployeesCount}{' '}
                                                colaborador(es)
                                            </strong>
                                            .
                                        </>
                                    ) : (
                                        <>
                                            Se aplicarán o actualizarán las
                                            siguientes deducciones en{' '}
                                            <strong className="text-foreground">
                                                {selectedEmployeesCount}{' '}
                                                colaborador(es)
                                            </strong>
                                            :
                                        </>
                                    )}
                                </p>

                                {rows.length > 0 ? (
                                    <ul className="list-disc space-y-1 pl-5 text-xs text-foreground">
                                        {rows.map((row) => (
                                            <li key={row.rowKey}>
                                                <span className="font-medium">
                                                    {row.name.trim()}
                                                </span>{' '}
                                                —{' '}
                                                <span className="font-mono">
                                                    {row.calculation_type ===
                                                    'percentage'
                                                        ? `${row.percentage}% quincenal`
                                                        : `${formatCurrency(Number(row.installment_amount || 0))} / quinc.`}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                                        No ha agregado nuevas deducciones. Se
                                        eliminarán todas las deducciones de
                                        perfil existentes en los colaboradores
                                        seleccionados.
                                    </p>
                                )}

                                {respectBrackets && (
                                    <p className="text-xs">
                                        Se respetarán los rangos salariales
                                        configurados en cada tipo de deducción.
                                    </p>
                                )}

                                <p className="text-xs">
                                    Los préstamos y anticipos existentes no
                                    sufrirán ningún cambio.
                                </p>
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={submitting}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(e) => {
                                e.preventDefault();
                                void handleConfirmSubmit();
                            }}
                            disabled={submitting}
                            className={
                                mode === 'replace'
                                    ? 'bg-destructive text-white hover:bg-destructive/90'
                                    : undefined
                            }
                        >
                            {submitting && <Spinner className="mr-2 h-4 w-4" />}
                            {mode === 'replace'
                                ? 'Sí, sobrescribir'
                                : 'Sí, aplicar'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
