import { Head, router, usePage } from '@inertiajs/react';
import debounce from 'lodash/debounce';
import {
    Edit2,
    Plus,
    Search,
    Trash2,
    Copy,
    ChevronUp,
    ChevronDown,
    ChevronsUpDown,
    Check,
    Layers,
    X,
} from 'lucide-react';
import { useState, useCallback, useEffect, useMemo } from 'react';
import { toast } from 'sonner';
import {
    bulkDestroy as bulkDestroyRules,
    index as rulesIndex,
    destroy as destroyRule,
} from '@/actions/App/Http/Controllers/UserCommissionRuleController';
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
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from '@/components/ui/command';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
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
import CommissionRuleSheet from './commission-rule-sheet';

interface User {
    id: number;
    name: string;
    email: string;
    commission_exempt?: boolean;
}

interface SpecimenType {
    id: number;
    name: string;
}

interface SpecimenTypeExamination {
    id: number;
    specimen_type: number;
    name: string;
}

interface CommissionRule {
    id: number;
    user_id: number;
    participant_role?: 'pathologist' | 'collaborator' | 'both';
    specimen_type_id: number;
    specimen_type_examination_id: number;
    macroscopy_commission_enabled: boolean;
    macroscopy_calculation_type:
        | 'none'
        | 'fixed'
        | 'percentage'
        | 'mixed'
        | null;
    macroscopy_commission_value: string;
    macroscopy_percentage?: string;
    macroscopy_split_among_pathologists?: boolean;
    microscopy_commission_enabled: boolean;
    microscopy_calculation_type:
        | 'none'
        | 'fixed'
        | 'percentage'
        | 'mixed'
        | null;
    microscopy_commission_value: string;
    microscopy_percentage?: string;
    microscopy_split_among_pathologists?: boolean;
    collaborator_commission_enabled?: boolean;
    collaborator_calculation_type?:
        | 'none'
        | 'fixed'
        | 'percentage'
        | 'mixed'
        | null;
    collaborator_fixed_amount?: string;
    collaborator_percentage?: string;
    applies_on_positive_cytology_only?: boolean;
    positive_cytology_pathologist_pct?: string | null;
    positive_cytology_collaborator_pct?: string | null;
    positive_cytology_split?: boolean;
    user?: User;
    specimen_type?: SpecimenType;
    specimen_type_examination?: SpecimenTypeExamination;
}

interface Props {
    rules: {
        data: CommissionRule[];
        links: any[];
        current_page: number;
        last_page: number;
        total: number;
        from: number;
        to: number;
    };
    users: User[];
    specimenTypes: SpecimenType[];
    examinations: SpecimenTypeExamination[];
    filters: {
        search?: string;
        user_id?: string;
        specimen_type_id?: string;
        specimen_type_examination_id?: string;
        sort_field?: string;
        sort_direction?: 'asc' | 'desc';
    };
}
function FilterCombobox({
    options,
    value,
    onChange,
    placeholder,
    emptyMessage = 'No se encontraron resultados.',
    disabled = false,
}: {
    options: { label: string; value: string }[];
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    emptyMessage?: string;
    disabled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const selectedOption = options.find((opt) => opt.value === value);

    return (
        <Popover open={open} onOpenChange={setOpen} modal={true}>
            <PopoverTrigger asChild className="w-full">
                <button
                    type="button"
                    role="combobox"
                    aria-expanded={open}
                    className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-left text-sm font-normal whitespace-nowrap text-foreground shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50"
                    disabled={disabled}
                >
                    <span className="truncate">
                        {selectedOption ? selectedOption.label : placeholder}
                    </span>
                    <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
                </button>
            </PopoverTrigger>
            <PopoverContent
                className="z-[120] w-[var(--radix-popover-trigger-width)] p-0"
                align="start"
            >
                <Command>
                    <CommandInput placeholder="Buscar..." />
                    <CommandList>
                        <CommandEmpty>{emptyMessage}</CommandEmpty>
                        <CommandGroup>
                            {options.map((option) => (
                                <CommandItem
                                    key={option.value}
                                    value={option.label}
                                    onSelect={() => {
                                        onChange(option.value);
                                        setOpen(false);
                                    }}
                                >
                                    <Check
                                        className={cn(
                                            'mr-2 h-4 w-4 shrink-0',
                                            value === option.value
                                                ? 'opacity-100'
                                                : 'opacity-0',
                                        )}
                                    />
                                    <span className="truncate">
                                        {option.label}
                                    </span>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}

export default function CommissionRulesIndex({
    rules,
    users,
    specimenTypes,
    examinations,
    filters,
}: Props) {
    const { auth } = usePage<any>().props;
    const canCreate = Boolean(
        auth.permissions?.includes('user_commission_rules.create'),
    );
    const canEdit = Boolean(
        auth.permissions?.includes('user_commission_rules.edit'),
    );
    const canDelete = Boolean(
        auth.permissions?.includes('user_commission_rules.delete'),
    );
    const canUseSelectionMode = canEdit || canDelete;

    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
    const [isBulkDeleting, setIsBulkDeleting] = useState(false);
    const [selectedRule, setSelectedRule] = useState<CommissionRule | null>(
        null,
    );
    const [isDuplicateMode, setIsDuplicateMode] = useState(false);
    const [isBulkEditMode, setIsBulkEditMode] = useState(false);
    const [ruleToDelete, setRuleToDelete] = useState<CommissionRule | null>(
        null,
    );
    const [isSelectionMode, setIsSelectionMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [selectedRulesById, setSelectedRulesById] = useState<
        Record<number, CommissionRule>
    >({});
    const [search, setSearch] = useState(filters.search || '');

    const currentRulesMap = useMemo(() => {
        const map = new Map<number, CommissionRule>();
        rules.data.forEach((r) => map.set(r.id, r));

        return map;
    }, [rules.data]);

    const selectedRules = useMemo(() => {
        return selectedIds
            .map((id) => currentRulesMap.get(id) ?? selectedRulesById[id])
            .filter((r): r is CommissionRule => Boolean(r));
    }, [selectedIds, currentRulesMap, selectedRulesById]);

    const visibleRuleIds = useMemo(() => {
        return rules.data.map((r) => r.id);
    }, [rules.data]);

    const isAllVisibleSelected = useMemo(() => {
        if (visibleRuleIds.length === 0) {
            return false;
        }

        return visibleRuleIds.every((id) => selectedIds.includes(id));
    }, [visibleRuleIds, selectedIds]);

    const toggleSelectRule = useCallback((rule: CommissionRule) => {
        setSelectedIds((prev) => {
            const exists = prev.includes(rule.id);

            if (exists) {
                return prev.filter((id) => id !== rule.id);
            }

            return [...prev, rule.id];
        });

        setSelectedRulesById((prev) => {
            if (prev[rule.id]) {
                const next = { ...prev };
                delete next[rule.id];

                return next;
            }

            return {
                ...prev,
                [rule.id]: rule,
            };
        });
    }, []);

    const handleSelectAllVisible = useCallback(() => {
        if (isAllVisibleSelected) {
            setSelectedIds((prev) =>
                prev.filter((id) => !visibleRuleIds.includes(id)),
            );
            setSelectedRulesById((prev) => {
                const next = { ...prev };
                visibleRuleIds.forEach((id) => {
                    delete next[id];
                });

                return next;
            });
        } else {
            setSelectedIds((prev) =>
                Array.from(new Set([...prev, ...visibleRuleIds])),
            );
            setSelectedRulesById((prev) => {
                const next = { ...prev };
                rules.data.forEach((r) => {
                    next[r.id] = r;
                });

                return next;
            });
        }
    }, [isAllVisibleSelected, visibleRuleIds, rules.data]);

    const handleSelectionModeToggle = useCallback((checked: boolean) => {
        setIsSelectionMode(checked);

        if (!checked) {
            setSelectedIds([]);
            setSelectedRulesById({});
        }
    }, []);

    const handleFilterChange = useCallback(
        (key: string, value: string) => {
            const newFilters: Record<string, any> = {
                ...filters,
                [key]: value,
            };

            if (value === 'all' || value === '') {
                delete newFilters[key];
            }

            router.get(rulesIndex().url, newFilters, {
                preserveState: true,
                replace: true,
            });
        },
        [filters],
    );

    const handleSpecimenTypeFilterChange = useCallback(
        (val: string) => {
            const newFilters: Record<string, any> = {
                ...filters,
                specimen_type_id: val,
            };
            // Reset examination filter on specimen type change
            delete newFilters.specimen_type_examination_id;

            if (val === 'all' || val === '') {
                delete newFilters.specimen_type_id;
            }

            router.get(rulesIndex().url, newFilters, {
                preserveState: true,
                replace: true,
            });
        },
        [filters],
    );

    const handleSort = useCallback(
        (field: string) => {
            const isCurrentField = filters.sort_field === field;
            const direction =
                isCurrentField && filters.sort_direction === 'asc'
                    ? 'desc'
                    : 'asc';

            const newFilters: Record<string, any> = {
                ...filters,
                sort_field: field,
                sort_direction: direction,
            };

            router.get(rulesIndex().url, newFilters, {
                preserveState: true,
                replace: true,
            });
        },
        [filters],
    );

    const hasActiveFilters = useMemo(() => {
        return !!(
            filters.search ||
            filters.user_id ||
            filters.specimen_type_id ||
            filters.specimen_type_examination_id
        );
    }, [filters]);

    const handleClearFilters = useCallback(() => {
        setSearch('');
        const newFilters: Record<string, any> = { ...filters };
        delete newFilters.search;
        delete newFilters.user_id;
        delete newFilters.specimen_type_id;
        delete newFilters.specimen_type_examination_id;

        router.get(rulesIndex().url, newFilters, {
            preserveState: true,
            replace: true,
        });
    }, [filters]);

    const renderSortHeader = (field: string, label: string) => {
        const isSorted = filters.sort_field === field;
        const direction = isSorted ? filters.sort_direction || 'desc' : null;

        return (
            <button
                onClick={() => handleSort(field)}
                className="group/btn flex items-center gap-1.5 text-left font-semibold transition-colors hover:text-foreground"
            >
                <span>{label}</span>
                {direction === 'asc' ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-primary" />
                ) : direction === 'desc' ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-primary" />
                ) : (
                    <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground/30 opacity-0 transition-opacity group-hover/btn:opacity-100" />
                )}
            </button>
        );
    };

    const debouncedSearch = useMemo(
        () =>
            debounce((value: string) => {
                handleFilterChange('search', value);
            }, 300),
        [handleFilterChange],
    );

    useEffect(() => {
        if (search !== (filters.search || '')) {
            debouncedSearch(search);
        }

        return () => {
            debouncedSearch.cancel();
        };
    }, [search, debouncedSearch, filters.search]);

    const handleCreate = () => {
        setSelectedRule(null);
        setIsDuplicateMode(false);
        setIsBulkEditMode(false);
        setIsSheetOpen(true);
    };

    const handleEdit = (rule: CommissionRule) => {
        setSelectedRule(rule);
        setIsDuplicateMode(false);
        setIsBulkEditMode(false);
        setIsSheetOpen(true);
    };

    const handleDuplicate = (rule: CommissionRule) => {
        setSelectedRule(rule);
        setIsDuplicateMode(true);
        setIsBulkEditMode(false);
        setIsSheetOpen(true);
    };

    const handleBulkEdit = () => {
        if (selectedRules.length === 0) {
            return;
        }

        setSelectedRule(null);
        setIsDuplicateMode(false);
        setIsBulkEditMode(true);
        setIsSheetOpen(true);
    };

    const handleDeleteClick = (rule: CommissionRule) => {
        setRuleToDelete(rule);
        setIsDeleteDialogOpen(true);
    };

    const confirmDelete = () => {
        if (ruleToDelete) {
            const deletedId = ruleToDelete.id;
            router.delete(destroyRule(deletedId).url, {
                onSuccess: () => {
                    toast.success('Regla de comisión eliminada correctamente');
                    setSelectedIds((prev) =>
                        prev.filter((id) => id !== deletedId),
                    );
                    setSelectedRulesById((prev) => {
                        if (!prev[deletedId]) {
                            return prev;
                        }

                        const next = { ...prev };
                        delete next[deletedId];

                        return next;
                    });
                    setIsDeleteDialogOpen(false);
                },
                onError: (errors: any) => {
                    if (errors.error) {
                        toast.error(errors.error);
                    }

                    setIsDeleteDialogOpen(false);
                },
            });
        }
    };

    const confirmBulkDelete = () => {
        if (selectedIds.length === 0 || isBulkDeleting) {
            return;
        }

        const count = selectedIds.length;
        setIsBulkDeleting(true);

        router.delete(bulkDestroyRules().url, {
            data: { ids: selectedIds },
            preserveScroll: true,
            onSuccess: () => {
                toast.success(
                    count === 1
                        ? 'Regla de comisión eliminada correctamente'
                        : `${count} reglas de comisión eliminadas correctamente`,
                );
                setSelectedIds([]);
                setSelectedRulesById({});
                setIsSelectionMode(false);
                setIsBulkDeleteDialogOpen(false);
            },
            onError: (errors: Record<string, string>) => {
                toast.error(
                    errors.error ||
                        errors.ids ||
                        'No se pudieron eliminar las reglas seleccionadas.',
                );
            },
            onFinish: () => {
                setIsBulkDeleting(false);
            },
        });
    };

    const renderCommissionCell = (
        enabled: boolean,
        type: string | null | undefined,
        fixedValue: string | undefined,
        pctValue?: string | undefined,
        splitAmong?: boolean,
    ) => {
        if (!enabled || type === 'none') {
            return (
                <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-800 dark:bg-gray-800/30 dark:text-gray-400">
                    Deshabilitado
                </span>
            );
        }

        const fixedFormatted = parseFloat(fixedValue || '0').toLocaleString(
            'es-HN',
            {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            },
        );
        const pctNum = parseFloat(pctValue || '0');
        const resolvedPct =
            pctNum > 0
                ? pctNum
                : type === 'percentage'
                  ? parseFloat(fixedValue || '0')
                  : 0;
        const pctFormatted = resolvedPct.toLocaleString('es-HN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });

        let summary = `Fijo: L. ${fixedFormatted}`;

        if (type === 'percentage') {
            summary = `${pctFormatted}%${splitAmong ? ' (÷ Patólogos)' : ''}`;
        } else if (type === 'mixed') {
            summary = `Mixto: L. ${fixedFormatted} + ${pctFormatted}%${splitAmong ? ' (÷)' : ''}`;
        }

        return (
            <div className="flex flex-col items-start gap-1">
                <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400">
                    {summary}
                </span>
            </div>
        );
    };

    // Filter lists
    const userOptions = [
        { label: 'Todos los usuarios', value: 'all' },
        ...users.map((u) => ({
            label: `${u.name} (${u.email})`,
            value: u.id.toString(),
        })),
    ];

    const specimenTypeOptions = [
        { label: 'Todos los tipos de muestra', value: 'all' },
        ...specimenTypes.map((st) => ({
            label: st.name,
            value: st.id.toString(),
        })),
    ];

    const filteredExaminations = filters.specimen_type_id
        ? examinations.filter(
              (e) => e.specimen_type.toString() === filters.specimen_type_id,
          )
        : [];

    const examinationOptions = [
        { label: 'Todos los exámenes', value: 'all' },
        ...filteredExaminations.map((e) => ({
            label: e.name,
            value: e.id.toString(),
        })),
    ];

    return (
        <>
            <Head title="Comisiones de Usuarios" />
            <div className="flex h-full flex-1 flex-col gap-4 p-6 md:p-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">
                            Comisiones de Usuarios
                        </h1>
                        <p className="text-muted-foreground">
                            Configure las reglas de comisión para patólogos por
                            tipos de muestras y exámenes.
                        </p>
                    </div>
                    {canCreate && (
                        <Button
                            onClick={handleCreate}
                            className="h-10 w-full px-5 text-sm md:w-auto"
                        >
                            <Plus className="mr-2 h-4 w-4" /> Nueva Regla
                        </Button>
                    )}
                </div>

                {/* Advanced Filters Area */}
                <div className="flex w-full flex-col gap-4">
                    {/* Row 1: Search */}
                    <div className="relative w-full">
                        <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            placeholder="Buscar por usuario, muestra o examen en texto libre..."
                            className="max-w-[500px] pl-9"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>

                    {/* Row 2: Select/Combobox filters */}
                    <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                        {/* User Filter */}
                        <div className="flex w-full flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Filtrar por Usuario
                            </span>
                            <FilterCombobox
                                placeholder="Todos los usuarios"
                                value={filters.user_id || 'all'}
                                onChange={(val) =>
                                    handleFilterChange('user_id', val)
                                }
                                options={userOptions}
                            />
                        </div>

                        {/* Specimen Type Filter */}
                        <div className="flex w-full flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Tipo de Muestra
                            </span>
                            <FilterCombobox
                                placeholder="Todos los tipos"
                                value={filters.specimen_type_id || 'all'}
                                onChange={handleSpecimenTypeFilterChange}
                                options={specimenTypeOptions}
                            />
                        </div>

                        {/* Examination Filter */}
                        <div className="flex w-full flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Examen
                            </span>
                            <FilterCombobox
                                placeholder="Todos los exámenes"
                                value={
                                    filters.specimen_type_examination_id ||
                                    'all'
                                }
                                onChange={(val) =>
                                    handleFilterChange(
                                        'specimen_type_examination_id',
                                        val,
                                    )
                                }
                                options={examinationOptions}
                                disabled={!filters.specimen_type_id}
                            />
                        </div>

                        {/* Clear Filters Button */}
                        {hasActiveFilters && (
                            <div className="flex w-full">
                                <Button
                                    variant="outline"
                                    onClick={handleClearFilters}
                                    className="h-10 w-full gap-2 border-dashed text-muted-foreground hover:border-solid hover:bg-background hover:text-foreground"
                                >
                                    <X className="h-4 w-4" /> Limpiar Filtros
                                </Button>
                            </div>
                        )}
                    </div>
                </div>

                {/* Selection Mode & Bulk Actions Bar */}
                {canUseSelectionMode && (
                    <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
                        <div
                            className="flex h-10 w-fit shrink-0 cursor-pointer items-center gap-2 rounded-md border bg-card px-3 shadow-xs transition-colors select-none hover:bg-accent/45"
                            onClick={() =>
                                handleSelectionModeToggle(!isSelectionMode)
                            }
                        >
                            <span className="text-sm font-medium">
                                Seleccionar
                            </span>
                            <Switch
                                checked={isSelectionMode}
                                onCheckedChange={handleSelectionModeToggle}
                                onClick={(e) => e.stopPropagation()}
                            />
                        </div>

                        {isSelectionMode && (
                            <div className="flex w-full flex-1 animate-in flex-col justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50 p-2 px-3 duration-200 select-none fade-in slide-in-from-top-2 sm:flex-row sm:items-center sm:p-0 sm:py-2 sm:pr-2 sm:pl-3 dark:border-border/60 dark:bg-muted/10">
                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:flex-nowrap sm:text-sm">
                                    <span>
                                        <span className="font-semibold text-primary">
                                            {selectedIds.length}
                                        </span>{' '}
                                        <span>
                                            {selectedIds.length === 1
                                                ? 'regla seleccionada'
                                                : 'reglas seleccionadas'}
                                        </span>
                                    </span>
                                    {visibleRuleIds.length > 0 && (
                                        <>
                                            <span className="text-muted-foreground/30">
                                                |
                                            </span>
                                            <Button
                                                type="button"
                                                variant="link"
                                                onClick={handleSelectAllVisible}
                                                className="h-auto p-0 text-xs font-semibold text-primary transition-colors hover:text-primary/80 sm:text-sm"
                                            >
                                                <span className="sm:hidden">
                                                    {isAllVisibleSelected
                                                        ? 'Deseleccionar'
                                                        : 'Seleccionar todas'}
                                                </span>
                                                <span className="hidden sm:inline">
                                                    {isAllVisibleSelected
                                                        ? 'Deseleccionar todas'
                                                        : 'Seleccionar todas'}
                                                </span>
                                            </Button>
                                        </>
                                    )}
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                disabled={
                                                    selectedIds.length === 0
                                                }
                                                className="flex h-8 w-full items-center gap-2 px-3 text-xs sm:w-auto sm:px-4"
                                            >
                                                <Layers className="h-4 w-4" />{' '}
                                                Acciones en Bulk{' '}
                                                <ChevronDown className="h-4 w-4" />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            align="end"
                                            className="w-56"
                                        >
                                            <DropdownMenuLabel>
                                                Acciones en Lote
                                            </DropdownMenuLabel>
                                            <DropdownMenuSeparator />

                                            {canEdit && (
                                                <DropdownMenuItem
                                                    onClick={handleBulkEdit}
                                                    className="cursor-pointer"
                                                >
                                                    <Edit2 className="mr-2 h-4 w-4" />
                                                    <span>
                                                        Editar reglas
                                                        seleccionadas
                                                    </span>
                                                </DropdownMenuItem>
                                            )}

                                            {canEdit && canDelete && (
                                                <DropdownMenuSeparator />
                                            )}

                                            {canDelete && (
                                                <DropdownMenuItem
                                                    onClick={() =>
                                                        setIsBulkDeleteDialogOpen(
                                                            true,
                                                        )
                                                    }
                                                    className="cursor-pointer text-destructive focus:text-destructive"
                                                >
                                                    <Trash2 className="mr-2 h-4 w-4" />
                                                    <span>
                                                        Eliminar seleccionadas
                                                    </span>
                                                </DropdownMenuItem>
                                            )}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                <div className="rounded-md border bg-card">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                {isSelectionMode && (
                                    <TableHead className="w-[50px] text-center">
                                        <Checkbox
                                            checked={isAllVisibleSelected}
                                            onCheckedChange={
                                                handleSelectAllVisible
                                            }
                                            aria-label="Seleccionar todas las reglas visibles"
                                        />
                                    </TableHead>
                                )}
                                <TableHead>
                                    {renderSortHeader('name', 'Usuario')}
                                </TableHead>
                                <TableHead>
                                    {renderSortHeader(
                                        'specimen_type',
                                        'Tipo de Muestra',
                                    )}
                                </TableHead>
                                <TableHead>
                                    {renderSortHeader('examination', 'Examen')}
                                </TableHead>
                                <TableHead>Comisión Macroscopía</TableHead>
                                <TableHead>Comisión Microscopía</TableHead>
                                <TableHead>Colaborador / Citología +</TableHead>
                                <TableHead className="text-right">
                                    Acciones
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rules.data.length === 0 ? (
                                <TableRow>
                                    <TableCell
                                        colSpan={isSelectionMode ? 8 : 7}
                                        className="h-24 text-center text-muted-foreground"
                                    >
                                        No se encontraron reglas de comisión.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                rules.data.map((rule) => (
                                    <TableRow
                                        key={rule.id}
                                        className={cn(
                                            isSelectionMode &&
                                                'cursor-pointer transition-colors hover:bg-muted/30',
                                            isSelectionMode &&
                                                selectedIds.includes(rule.id) &&
                                                'border-primary/20 bg-primary/[0.04] hover:bg-primary/[0.06]',
                                        )}
                                        onClick={() => {
                                            if (isSelectionMode) {
                                                toggleSelectRule(rule);
                                            }
                                        }}
                                    >
                                        {isSelectionMode && (
                                            <TableCell
                                                className="w-[50px] text-center"
                                                onClick={(e) =>
                                                    e.stopPropagation()
                                                }
                                            >
                                                <Checkbox
                                                    checked={selectedIds.includes(
                                                        rule.id,
                                                    )}
                                                    onCheckedChange={() =>
                                                        toggleSelectRule(rule)
                                                    }
                                                    aria-label={`Seleccionar regla de ${rule.user?.name || 'usuario'}`}
                                                />
                                            </TableCell>
                                        )}
                                        <TableCell>
                                            <div className="flex flex-col gap-0.5">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="font-semibold text-foreground">
                                                        {rule.user?.name ||
                                                            'Desconocido'}
                                                    </span>
                                                    {rule.user
                                                        ?.commission_exempt && (
                                                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                                            Exento
                                                        </span>
                                                    )}
                                                </div>
                                                <span className="text-xs text-muted-foreground">
                                                    {rule.participant_role ===
                                                    'collaborator'
                                                        ? 'Colaborador'
                                                        : rule.participant_role ===
                                                            'both'
                                                          ? 'Patólogo / Colaborador'
                                                          : 'Patólogo'}{' '}
                                                    · {rule.user?.email || ''}
                                                </span>
                                            </div>
                                        </TableCell>
                                        <TableCell className="font-medium">
                                            {rule.specimen_type?.name ||
                                                'Desconocido'}
                                        </TableCell>
                                        <TableCell>
                                            {rule.specimen_type_examination
                                                ?.name || 'Desconocido'}
                                        </TableCell>
                                        <TableCell>
                                            {renderCommissionCell(
                                                rule.macroscopy_commission_enabled,
                                                rule.macroscopy_calculation_type,
                                                rule.macroscopy_commission_value,
                                                rule.macroscopy_percentage,
                                                rule.macroscopy_split_among_pathologists,
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            {renderCommissionCell(
                                                rule.microscopy_commission_enabled,
                                                rule.microscopy_calculation_type,
                                                rule.microscopy_commission_value,
                                                rule.microscopy_percentage,
                                                rule.microscopy_split_among_pathologists,
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex flex-col gap-1">
                                                {rule.collaborator_commission_enabled ? (
                                                    renderCommissionCell(
                                                        true,
                                                        rule.collaborator_calculation_type,
                                                        rule.collaborator_fixed_amount,
                                                        rule.collaborator_percentage,
                                                        false,
                                                    )
                                                ) : (
                                                    <span className="text-xs text-muted-foreground">
                                                        —
                                                    </span>
                                                )}
                                                {(Number(
                                                    rule.positive_cytology_pathologist_pct ||
                                                        0,
                                                ) > 0 ||
                                                    Number(
                                                        rule.positive_cytology_collaborator_pct ||
                                                            0,
                                                    ) > 0) && (
                                                    <span className="inline-flex w-fit items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                                                        Cit. +:{' '}
                                                        {Number(
                                                            rule.positive_cytology_pathologist_pct ||
                                                                0,
                                                        ) > 0
                                                            ? `Pat ${rule.positive_cytology_pathologist_pct}%`
                                                            : ''}
                                                        {Number(
                                                            rule.positive_cytology_pathologist_pct ||
                                                                0,
                                                        ) > 0 &&
                                                        Number(
                                                            rule.positive_cytology_collaborator_pct ||
                                                                0,
                                                        ) > 0
                                                            ? ' / '
                                                            : ''}
                                                        {Number(
                                                            rule.positive_cytology_collaborator_pct ||
                                                                0,
                                                        ) > 0
                                                            ? `Col ${rule.positive_cytology_collaborator_pct}%`
                                                            : ''}
                                                    </span>
                                                )}
                                            </div>
                                        </TableCell>
                                        <TableCell
                                            className="text-right"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <div className="flex justify-end gap-2">
                                                {canCreate && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() =>
                                                            handleDuplicate(
                                                                rule,
                                                            )
                                                        }
                                                        title="Duplicar regla"
                                                    >
                                                        <Copy className="h-4 w-4" />
                                                    </Button>
                                                )}
                                                {canEdit && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() =>
                                                            handleEdit(rule)
                                                        }
                                                        title="Editar regla"
                                                    >
                                                        <Edit2 className="h-4 w-4" />
                                                    </Button>
                                                )}
                                                {canDelete && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="text-destructive"
                                                        onClick={() =>
                                                            handleDeleteClick(
                                                                rule,
                                                            )
                                                        }
                                                        title="Eliminar regla"
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                )}
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </div>

                <Pagination
                    links={rules.links}
                    meta={{
                        from: rules.from,
                        to: rules.to,
                        total: rules.total,
                    }}
                />
            </div>

            <CommissionRuleSheet
                rule={isBulkEditMode ? null : selectedRule}
                bulkRules={isBulkEditMode ? selectedRules : null}
                users={users}
                specimenTypes={specimenTypes}
                examinations={examinations}
                isDuplicate={isBulkEditMode ? false : isDuplicateMode}
                open={isSheetOpen}
                onOpenChange={(open) => {
                    setIsSheetOpen(open);

                    if (!open) {
                        setIsBulkEditMode(false);
                    }
                }}
                onSuccess={() => {
                    if (isBulkEditMode) {
                        setSelectedIds([]);
                        setSelectedRulesById({});
                        setIsSelectionMode(false);
                        setIsBulkEditMode(false);
                    }
                }}
            />

            <AlertDialog
                open={isDeleteDialogOpen}
                onOpenChange={setIsDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Eliminar regla de comisión?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Esta acción eliminará de forma permanente la regla
                            de comisión asignada al usuario{' '}
                            <strong>{ruleToDelete?.user?.name}</strong> para la
                            muestra{' '}
                            <strong>{ruleToDelete?.specimen_type?.name}</strong>{' '}
                            y examen{' '}
                            <strong>
                                {ruleToDelete?.specimen_type_examination?.name}
                            </strong>
                            . Esta acción no se puede deshacer.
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

            <AlertDialog
                open={isBulkDeleteDialogOpen}
                onOpenChange={(open) => {
                    if (!isBulkDeleting) {
                        setIsBulkDeleteDialogOpen(open);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Eliminar {selectedIds.length}{' '}
                            {selectedIds.length === 1
                                ? 'regla de comisión'
                                : 'reglas de comisión'}
                            ?
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-3 text-sm text-muted-foreground">
                                <p>
                                    Esta acción eliminará de forma permanente{' '}
                                    {selectedIds.length === 1 ? (
                                        <>
                                            la <strong>1 regla</strong> de
                                            comisión seleccionada
                                        </>
                                    ) : (
                                        <>
                                            las{' '}
                                            <strong>
                                                {selectedIds.length} reglas
                                            </strong>{' '}
                                            de comisión seleccionadas
                                        </>
                                    )}
                                    . Esta acción no se puede deshacer.
                                </p>
                                {selectedRules.length > 0 && (
                                    <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-border bg-muted/40 p-2.5 text-xs">
                                        {selectedRules
                                            .slice(0, 6)
                                            .map((item) => (
                                                <div
                                                    key={item.id}
                                                    className="flex items-center justify-between gap-2 text-foreground"
                                                >
                                                    <span className="truncate font-medium">
                                                        {item.user?.name ||
                                                            `Usuario #${item.user_id}`}
                                                    </span>
                                                    <span className="shrink-0 truncate text-muted-foreground">
                                                        {item.specimen_type
                                                            ?.name ||
                                                            `#${item.specimen_type_id}`}{' '}
                                                        ·{' '}
                                                        {item
                                                            .specimen_type_examination
                                                            ?.name ||
                                                            `#${item.specimen_type_examination_id}`}
                                                    </span>
                                                </div>
                                            ))}
                                        {selectedRules.length > 6 && (
                                            <p className="pt-1 text-center font-medium text-muted-foreground">
                                                y {selectedRules.length - 6}{' '}
                                                {selectedRules.length - 6 === 1
                                                    ? 'regla más'
                                                    : 'reglas más'}
                                                ...
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isBulkDeleting}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={isBulkDeleting}
                            onClick={(e) => {
                                e.preventDefault();
                                confirmBulkDelete();
                            }}
                            className="bg-destructive text-white hover:bg-destructive/90"
                        >
                            {isBulkDeleting && <Spinner className="mr-2" />}
                            Eliminar ({selectedIds.length})
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
