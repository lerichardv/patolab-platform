import { Head, Link, router, usePage } from '@inertiajs/react';
import debounce from 'lodash/debounce';
import {
    AlertCircle,
    Calculator,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronsUpDown,
    ChevronUp,
    Clock,
    Coins,
    Copy,
    Edit2,
    ExternalLink,
    Eye,
    FileText,
    Layers,
    MoreVertical,
    Search,
    SlidersHorizontal,
    Trash2,
    Wallet,
    X,
    XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { index as payrollSummaryIndex } from '@/actions/App/Http/Controllers/PayrollSummaryController';
import {
    approve as approveCommission,
    bulkApprove as bulkApproveCommissions,
    destroy as destroyCommission,
    index as userCommissionsIndex,
    summary as userCommissionsSummary,
    update as updateCommission,
} from '@/actions/App/Http/Controllers/UserCommissionController';
import type {
    CommissionCalcType,
    CommissionParticipantRole,
} from '@/components/commissions/specimen-commission-form';
import { SpecimenCommissionsSheet } from '@/components/commissions/specimen-commissions-sheet';
import { DateRangePicker } from '@/components/date-range-picker';
import HeadingSheet from '@/components/heading-sheet';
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
import { Label } from '@/components/ui/label';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import SpecimenViewSheet from '../specimens/specimen-view-sheet';

interface User {
    id: number;
    name: string;
    email: string;
    role?: { id: number; name: string; slug: string } | null;
    commission_exempt?: boolean;
}

interface SpecimenType {
    id: number;
    name: string;
    description?: string;
}

interface SpecimenTypeExamination {
    id: number;
    specimen_type: number;
    name: string;
    description?: string;
}

interface Specimen {
    id: number;
    sequence_code: string;
    is_positive_cytology?: boolean;
    type?: SpecimenType;
    examination?: SpecimenTypeExamination;
}

interface UserCommissionRule {
    id: number;
    user_id: number;
    specimen_type_id: number;
    specimen_type_examination_id: number;
    participant_role?: CommissionParticipantRole;
    macroscopy_commission_enabled: boolean;
    macroscopy_calculation_type: CommissionCalcType;
    macroscopy_commission_value: string;
    macroscopy_percentage?: string;
    macroscopy_split_among_pathologists?: boolean;
    microscopy_commission_enabled: boolean;
    microscopy_calculation_type: CommissionCalcType;
    microscopy_commission_value: string;
    microscopy_percentage?: string;
    microscopy_split_among_pathologists?: boolean;
    specimen_type?: SpecimenType;
    specimen_type_examination?: SpecimenTypeExamination;
}

interface UserCommission {
    id: number;
    user_id: number;
    specimen_id: number;
    user_commission_rule_id: number | null;
    participant_role?: CommissionParticipantRole;
    phase: string;
    calculation_type?: CommissionCalcType;
    fixed_amount?: string | number;
    percentage_value?: string | number;
    split_divisor?: number;
    is_positive_cytology?: boolean;
    specimen_base_amount: string;
    paid_base_amount?: string | number | null;
    calculated_comission_amount: string;
    user_commission_rule_applied: Record<string, any> | null;
    status: 'pending_approval' | 'approved' | 'cancelled';
    approved_at?: string | null;
    notes?: string | null;
    created_at?: string;
    user?: User;
    specimen?: Specimen;
    rule?: UserCommissionRule | null;
    created_by?: User | null;
    updated_by?: User | null;
    approved_by?: User | null;
}

interface SummaryTotals {
    pending_approval_count: number;
    pending_approval_total: number;
    approved_count: number;
    approved_total: number;
    cancelled_count: number;
    total_valid_amount: number;
    positive_cytology_count: number;
    total_records: number;
}

interface UnconfiguredSpecimen {
    id: number;
    sequence_code: string;
    status: string;
    finalized_at?: string | null;
    is_positive_cytology?: boolean;
    customer_relation?: {
        id: number;
        name: string;
    } | null;
    type?: SpecimenType | null;
    examination?: SpecimenTypeExamination | null;
    examinations?: Array<{ id: number; name: string }>;
    users?: Array<{ id: number; name: string; email?: string }>;
    collaborators?: Array<{ id: number; name: string; email?: string }>;
}

const PARTIAL_RELOAD_ONLY = [
    'commissions',
    'unconfiguredSpecimens',
    'tabCounts',
    'filters',
];

interface Props {
    commissions?: {
        data: UserCommission[];
        links: any[];
        current_page: number;
        last_page: number;
        total: number;
        from: number;
        to: number;
    } | null;
    unconfiguredSpecimens?: {
        data: UnconfiguredSpecimen[];
        links: any[];
        current_page: number;
        last_page: number;
        total: number;
        from: number;
        to: number;
    } | null;
    tabCounts?: {
        commissions: number;
        unconfigured: number;
    };
    users: User[];
    specimenTypes: SpecimenType[];
    canViewAllCommissions?: boolean;
    canCreateCommissions?: boolean;
    canApproveCommissions?: boolean;
    canEditCommissions?: boolean;
    canDeleteCommissions?: boolean;
    filters: {
        tab?: 'commissions' | 'unconfigured';
        search?: string;
        status?: string;
        user_id?: string;
        specimen_type_id?: string;
        participant_role?: string;
        calculation_type?: string;
        is_positive_cytology?: string;
        date_from?: string;
        date_to?: string;
        sort_field?: string;
        sort_direction?: 'asc' | 'desc';
        per_page?: number;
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

export default function UserCommissionsIndex({
    commissions,
    unconfiguredSpecimens,
    tabCounts,
    users,
    specimenTypes,
    canViewAllCommissions: canViewAllProp,
    canCreateCommissions: canCreateProp,
    canApproveCommissions: canApproveProp,
    canEditCommissions: canEditProp,
    canDeleteCommissions: canDeleteProp,
    filters,
}: Props) {
    const { auth } = usePage<any>().props;
    const permissions: string[] = auth.permissions || [];
    const canViewAllCommissions =
        canViewAllProp ?? permissions.includes('user_commissions.view_all');
    const canCreateCommissions =
        canCreateProp ??
        (permissions.includes('user_commission_rules.create') ||
            permissions.includes('user_commission_rules.edit') ||
            permissions.includes('payroll.manage'));
    const canApproveCommissions =
        canApproveProp ?? permissions.includes('user_commissions.approve');
    const canEditCommissions =
        canEditProp ??
        (permissions.includes('user_commission_rules.edit') ||
            permissions.includes('payroll.manage'));
    const canDeleteCommissions =
        canDeleteProp ?? permissions.includes('user_commission_rules.delete');
    const canConfigureSpecimenCommissions =
        canCreateCommissions || canEditCommissions || canApproveCommissions;
    const canViewPayroll = permissions.includes('payroll.view');
    const activeTab: 'commissions' | 'unconfigured' =
        filters.tab === 'unconfigured' ? 'unconfigured' : 'commissions';

    const [isUpdateDialogOpen, setIsUpdateDialogOpen] = useState(false);
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [commissionToApprove, setCommissionToApprove] =
        useState<UserCommission | null>(null);
    const [isApprovingSingle, setIsApprovingSingle] = useState(false);
    const [isSelectionMode, setIsSelectionMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [selectedCommissionsById, setSelectedCommissionsById] = useState<
        Record<number, UserCommission>
    >({});
    const [isBulkApproveDialogOpen, setIsBulkApproveDialogOpen] =
        useState(false);
    const [isBulkApproving, setIsBulkApproving] = useState(false);
    const [selectedCommission, setSelectedCommission] =
        useState<UserCommission | null>(null);
    const [commissionToDelete, setCommissionToDelete] =
        useState<UserCommission | null>(null);
    const [search, setSearch] = useState(filters.search || '');
    const [prevFilterSearch, setPrevFilterSearch] = useState(
        filters.search || '',
    );
    const [isTableLoading, setIsTableLoading] = useState(false);
    const [summaryTotals, setSummaryTotals] = useState<SummaryTotals | null>(
        null,
    );
    const [loadedSummaryKey, setLoadedSummaryKey] = useState<string | null>(
        null,
    );
    const [summaryRefreshTick, setSummaryRefreshTick] = useState(0);

    if ((filters.search || '') !== prevFilterSearch) {
        setPrevFilterSearch(filters.search || '');
        setSearch(filters.search || '');
    }

    const summaryFilterQuery = {
        ...(filters.search ? { search: filters.search } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.user_id ? { user_id: filters.user_id } : {}),
        ...(filters.specimen_type_id
            ? { specimen_type_id: filters.specimen_type_id }
            : {}),
        ...(filters.participant_role
            ? { participant_role: filters.participant_role }
            : {}),
        ...(filters.calculation_type
            ? { calculation_type: filters.calculation_type }
            : {}),
        ...(filters.is_positive_cytology
            ? { is_positive_cytology: filters.is_positive_cytology }
            : {}),
        ...(filters.date_from ? { date_from: filters.date_from } : {}),
        ...(filters.date_to ? { date_to: filters.date_to } : {}),
    };
    const serializedSummaryQuery = JSON.stringify(summaryFilterQuery);
    const summaryRequestKey = `${serializedSummaryQuery}#${summaryRefreshTick}`;
    const isSummaryLoading = loadedSummaryKey !== summaryRequestKey;

    useEffect(() => {
        const controller = new AbortController();
        const query = JSON.parse(serializedSummaryQuery) as Record<
            string,
            string
        >;
        const requestKey = `${serializedSummaryQuery}#${summaryRefreshTick}`;
        const url = userCommissionsSummary.url({ query });

        fetch(url, {
            signal: controller.signal,
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
            credentials: 'same-origin',
        })
            .then(async (res) => {
                if (!res.ok) {
                    throw new Error('No se pudieron calcular los totales.');
                }

                return (await res.json()) as SummaryTotals;
            })
            .then((data) => {
                if (!controller.signal.aborted) {
                    setSummaryTotals(data);
                    setLoadedSummaryKey(requestKey);
                }
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.name === 'AbortError') {
                    return;
                }

                setLoadedSummaryKey(requestKey);
            });

        return () => controller.abort();
    }, [serializedSummaryQuery, summaryRefreshTick]);

    const [editStatus, setEditStatus] = useState<
        'pending_approval' | 'approved' | 'cancelled'
    >('pending_approval');
    const [editParticipantRole, setEditParticipantRole] =
        useState<CommissionParticipantRole>('pathologist');
    const [editPhase, setEditPhase] = useState<string>('microscopy');
    const [editCalcType, setEditCalcType] =
        useState<CommissionCalcType>('fixed');
    const [editFixedAmount, setEditFixedAmount] = useState<string>('0');
    const [editPercentageValue, setEditPercentageValue] = useState<string>('0');
    const [editSplitDivisor, setEditSplitDivisor] = useState<string>('1');
    const [editPaidBaseAmount, setEditPaidBaseAmount] = useState<string>('0');
    const [editPositiveCytology, setEditPositiveCytology] = useState(false);
    const [editNotes, setEditNotes] = useState<string>('');
    const [editSubmitting, setEditSubmitting] = useState(false);

    const [approvalSpecimenId, setApprovalSpecimenId] = useState<
        number | string | null
    >(null);
    const [isApprovalDialogOpen, setIsApprovalDialogOpen] = useState(false);

    const [isDetailsOpen, setIsDetailsOpen] = useState(false);
    const [detailsCommission, setDetailsCommission] =
        useState<UserCommission | null>(null);
    const [copied, setCopied] = useState(false);
    const [isSpecimenViewOpen, setIsSpecimenViewOpen] = useState(false);
    const [viewSpecimen, setViewSpecimen] = useState<any | null>(null);

    const handleDetailsClick = (commission: UserCommission) => {
        setDetailsCommission(commission);
        setIsDetailsOpen(true);
    };

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        toast.success('JSON copiado al portapapeles');
        setTimeout(() => setCopied(false), 2000);
    };

    const visitWithFilters = useCallback((nextFilters: Record<string, any>) => {
        setIsTableLoading(true);
        router.get(userCommissionsIndex().url, nextFilters, {
            only: PARTIAL_RELOAD_ONLY,
            preserveState: true,
            replace: true,
            onFinish: () => setIsTableLoading(false),
        });
    }, []);

    const handleFilterChange = useCallback(
        (key: string, value: string) => {
            const newFilters: Record<string, any> = {
                ...filters,
                [key]: value,
                page: 1,
                unconfigured_page: 1,
            };

            if (value === 'all' || value === '') {
                delete newFilters[key];
            }

            visitWithFilters(newFilters);
        },
        [filters, visitWithFilters],
    );

    const currentCommissionsMap = useMemo(() => {
        const map = new Map<number, UserCommission>();
        (commissions?.data ?? []).forEach((c) => map.set(c.id, c));

        return map;
    }, [commissions]);

    const visibleApprovableCommissions = useMemo(() => {
        return (commissions?.data ?? []).filter(
            (c) => c.status === 'pending_approval',
        );
    }, [commissions]);

    const visibleApprovableIds = useMemo(() => {
        return visibleApprovableCommissions.map((c) => c.id);
    }, [visibleApprovableCommissions]);

    const selectedCommissions = useMemo(() => {
        return selectedIds
            .map(
                (id) =>
                    currentCommissionsMap.get(id) ??
                    selectedCommissionsById[id],
            )
            .filter(
                (c): c is UserCommission =>
                    Boolean(c) && c.status === 'pending_approval',
            );
    }, [selectedIds, currentCommissionsMap, selectedCommissionsById]);

    const selectedTotalAmount = useMemo(() => {
        return selectedCommissions.reduce(
            (sum, c) =>
                sum +
                (parseFloat(String(c.calculated_comission_amount || '0')) || 0),
            0,
        );
    }, [selectedCommissions]);

    const isAllVisibleSelected = useMemo(() => {
        if (visibleApprovableIds.length === 0) {
            return false;
        }

        return visibleApprovableIds.every((id) => selectedIds.includes(id));
    }, [visibleApprovableIds, selectedIds]);

    const toggleSelectCommission = useCallback((commission: UserCommission) => {
        if (commission.status !== 'pending_approval') {
            return;
        }

        setSelectedIds((prev) => {
            if (prev.includes(commission.id)) {
                return prev.filter((id) => id !== commission.id);
            }

            return [...prev, commission.id];
        });

        setSelectedCommissionsById((prev) => {
            if (prev[commission.id]) {
                const next = { ...prev };
                delete next[commission.id];

                return next;
            }

            return {
                ...prev,
                [commission.id]: commission,
            };
        });
    }, []);

    const handleSelectAllVisible = useCallback(() => {
        if (isAllVisibleSelected) {
            setSelectedIds((prev) =>
                prev.filter((id) => !visibleApprovableIds.includes(id)),
            );
            setSelectedCommissionsById((prev) => {
                const next = { ...prev };
                visibleApprovableIds.forEach((id) => {
                    delete next[id];
                });

                return next;
            });
        } else {
            setSelectedIds((prev) =>
                Array.from(new Set([...prev, ...visibleApprovableIds])),
            );
            setSelectedCommissionsById((prev) => {
                const next = { ...prev };
                visibleApprovableCommissions.forEach((c) => {
                    next[c.id] = c;
                });

                return next;
            });
        }
    }, [
        isAllVisibleSelected,
        visibleApprovableIds,
        visibleApprovableCommissions,
    ]);

    const handleSelectionModeToggle = useCallback((checked: boolean) => {
        setIsSelectionMode(checked);

        if (!checked) {
            setSelectedIds([]);
            setSelectedCommissionsById({});
        }
    }, []);

    const removeFromSelection = useCallback((id: number) => {
        setSelectedIds((prev) => prev.filter((itemId) => itemId !== id));
        setSelectedCommissionsById((prev) => {
            if (!prev[id]) {
                return prev;
            }

            const next = { ...prev };
            delete next[id];

            return next;
        });
    }, []);

    const confirmBulkApprove = () => {
        const approvableIds = selectedCommissions.map((c) => c.id);

        if (approvableIds.length === 0 || isBulkApproving) {
            return;
        }

        const count = approvableIds.length;
        setIsBulkApproving(true);

        router.post(
            bulkApproveCommissions().url,
            { ids: approvableIds },
            {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success(
                        count === 1
                            ? 'Comisión aprobada con éxito.'
                            : `${count} comisiones aprobadas con éxito.`,
                    );
                    setSelectedIds([]);
                    setSelectedCommissionsById({});
                    setIsSelectionMode(false);
                    setIsBulkApproveDialogOpen(false);
                    setSummaryRefreshTick((tick) => tick + 1);
                },
                onError: (errors: Record<string, string>) => {
                    toast.error(
                        errors.ids ||
                            errors.status ||
                            'No se pudieron aprobar las comisiones seleccionadas.',
                    );
                },
                onFinish: () => {
                    setIsBulkApproving(false);
                },
            },
        );
    };

    const handleTabChange = (nextTab: string) => {
        const resolvedTab =
            nextTab === 'unconfigured' ? 'unconfigured' : 'commissions';

        if (resolvedTab !== 'commissions') {
            setIsSelectionMode(false);
            setSelectedIds([]);
            setSelectedCommissionsById({});
        }

        const newFilters: Record<string, any> = {
            ...filters,
            tab: resolvedTab,
        };
        delete newFilters.page;
        delete newFilters.unconfigured_page;

        visitWithFilters(newFilters);
    };

    const handlePerPageChange = useCallback(
        (perPage: number) => {
            const newFilters: Record<string, any> = {
                ...filters,
                per_page: perPage,
                page: 1,
                unconfigured_page: 1,
            };

            visitWithFilters(newFilters);
        },
        [filters, visitWithFilters],
    );

    const debouncedSearch = useMemo(
        () =>
            debounce((value: string) => {
                handleFilterChange('search', value);
            }, 300),
        [handleFilterChange],
    );

    useEffect(() => {
        return () => debouncedSearch.cancel();
    }, [debouncedSearch]);

    const handleStatusFilterChange = (value: string) => {
        handleFilterChange('status', value === 'all' ? '' : value);
    };

    const userOptions = useMemo(
        () => [
            { label: 'Todos los colaboradores', value: 'all' },
            ...users.map((u) => ({
                label: u.name,
                value: u.id.toString(),
            })),
        ],
        [users],
    );

    const specimenTypeOptions = useMemo(
        () => [
            { label: 'Todos los tipos de muestra', value: 'all' },
            ...specimenTypes.map((st) => ({
                label: st.name,
                value: st.id.toString(),
            })),
        ],
        [specimenTypes],
    );

    const hasActiveFilters = useMemo(() => {
        return !!(
            filters.search ||
            filters.status ||
            filters.user_id ||
            filters.specimen_type_id ||
            filters.participant_role ||
            filters.calculation_type ||
            filters.is_positive_cytology ||
            filters.date_from ||
            filters.date_to
        );
    }, [filters]);

    const handleClearFilters = useCallback(() => {
        debouncedSearch.cancel();
        setSearch('');
        const newFilters: Record<string, any> = { ...filters };
        delete newFilters.search;
        delete newFilters.status;
        delete newFilters.user_id;
        delete newFilters.specimen_type_id;
        delete newFilters.participant_role;
        delete newFilters.calculation_type;
        delete newFilters.is_positive_cytology;
        delete newFilters.date_from;
        delete newFilters.date_to;
        newFilters.page = 1;
        newFilters.unconfigured_page = 1;

        visitWithFilters(newFilters);
    }, [debouncedSearch, filters, visitWithFilters]);

    const handleSort = (field: string) => {
        const isCurrentField = filters.sort_field === field;
        const direction =
            isCurrentField && filters.sort_direction === 'asc' ? 'desc' : 'asc';

        const newFilters = {
            ...filters,
            sort_field: field,
            sort_direction: direction,
            page: 1,
        };

        visitWithFilters(newFilters);
    };

    const renderSortHeader = (
        field: string,
        label: string,
        isRightAlign: boolean = false,
    ) => {
        const isSorted = filters.sort_field === field;
        const direction = isSorted ? filters.sort_direction || 'desc' : null;

        return (
            <button
                type="button"
                onClick={() => handleSort(field)}
                className={`group/btn inline-flex items-center gap-1.5 font-semibold transition-colors hover:text-foreground ${
                    isRightAlign
                        ? 'ml-auto justify-end text-right'
                        : 'text-left'
                }`}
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

    const handleEditClick = (commission: UserCommission) => {
        setSelectedCommission(commission);
        setEditStatus(commission.status);
        setEditParticipantRole(commission.participant_role || 'pathologist');
        setEditPhase(commission.phase || 'microscopy');
        setEditCalcType(commission.calculation_type || 'fixed');
        setEditFixedAmount(String(commission.fixed_amount ?? '0'));
        setEditPercentageValue(String(commission.percentage_value ?? '0'));
        setEditSplitDivisor(String(commission.split_divisor ?? 1));
        setEditPaidBaseAmount(
            String(
                commission.paid_base_amount ??
                    commission.specimen_base_amount ??
                    '0',
            ),
        );
        setEditPositiveCytology(Boolean(commission.is_positive_cytology));
        setEditNotes(commission.notes || '');
        setIsUpdateDialogOpen(true);
    };

    const previewEditCalculatedAmount = useMemo(() => {
        const fixed = Math.max(0, parseFloat(editFixedAmount) || 0);
        const pct = Math.max(0, parseFloat(editPercentageValue) || 0);
        const divisor = Math.max(1, parseInt(editSplitDivisor, 10) || 1);
        const paidBase = Math.max(0, parseFloat(editPaidBaseAmount) || 0);
        const pctAmount =
            Math.round(((paidBase * (pct / 100)) / divisor) * 100) / 100;

        if (editCalcType === 'none') {
            return 0;
        }

        if (editCalcType === 'fixed') {
            return Math.round(fixed * 100) / 100;
        }

        if (editCalcType === 'percentage') {
            return pctAmount;
        }

        return Math.round((fixed + pctAmount) * 100) / 100;
    }, [
        editCalcType,
        editFixedAmount,
        editPercentageValue,
        editSplitDivisor,
        editPaidBaseAmount,
    ]);

    const confirmUpdateCommission = (e: React.FormEvent) => {
        e.preventDefault();

        if (!selectedCommission) {
            return;
        }

        setEditSubmitting(true);
        router.put(
            updateCommission(selectedCommission.id).url,
            {
                status: editStatus,
                participant_role: editParticipantRole,
                phase: editPhase,
                calculation_type: editCalcType,
                fixed_amount: parseFloat(editFixedAmount) || 0,
                percentage_value: parseFloat(editPercentageValue) || 0,
                split_divisor: Math.max(1, parseInt(editSplitDivisor, 10) || 1),
                paid_base_amount: parseFloat(editPaidBaseAmount) || 0,
                is_positive_cytology: editPositiveCytology,
                notes: editNotes.trim() || null,
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Comisión actualizada correctamente');
                    setIsUpdateDialogOpen(false);
                    setSummaryRefreshTick((tick) => tick + 1);
                },
                onError: (err) => {
                    console.error(err);
                    toast.error('Error al actualizar la comisión');
                },
                onFinish: () => setEditSubmitting(false),
            },
        );
    };

    const handleDeleteClick = (commission: UserCommission) => {
        setCommissionToDelete(commission);
        setIsDeleteDialogOpen(true);
    };

    const confirmDelete = () => {
        if (commissionToDelete) {
            const deletedId = commissionToDelete.id;
            router.delete(destroyCommission(deletedId).url, {
                onSuccess: () => {
                    toast.success('Comisión eliminada correctamente');
                    removeFromSelection(deletedId);
                    setIsDeleteDialogOpen(false);
                    setSummaryRefreshTick((tick) => tick + 1);
                },
                onError: (err) => {
                    console.error(err);
                    toast.error('Error al eliminar la comisión');
                    setIsDeleteDialogOpen(false);
                },
            });
        }
    };

    const getStatusBadge = (status: UserCommission['status']) => {
        switch (status) {
            case 'approved':
                return (
                    <Badge className="gap-1 rounded-full bg-emerald-100 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Aprobada
                    </Badge>
                );
            case 'cancelled':
                return (
                    <Badge
                        variant="outline"
                        className="gap-1 rounded-full border-rose-300 bg-rose-50 text-[11px] font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                    >
                        <XCircle className="h-3 w-3" />
                        Anulada
                    </Badge>
                );
            case 'pending_approval':
            default:
                return (
                    <Badge
                        variant="outline"
                        className="gap-1 rounded-full border-amber-300 bg-amber-50 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                        <Clock className="h-3 w-3" />
                        Por aprobar
                    </Badge>
                );
        }
    };

    const formatCurrency = (amount: string | number | null | undefined) => {
        const val =
            typeof amount === 'number'
                ? amount
                : parseFloat(String(amount || '0')) || 0;

        return `L. ${val.toLocaleString('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    };

    const formatDate = (dateStr?: string | null) => {
        if (!dateStr) {
            return '—';
        }

        return new Date(dateStr).toLocaleDateString('es-HN', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    const getPhaseBadge = (phase: string) => {
        switch (phase) {
            case 'macroscopy':
                return (
                    <Badge
                        variant="outline"
                        className="border-purple-500/20 bg-purple-500/10 text-purple-700 dark:text-purple-400"
                    >
                        Macroscopía
                    </Badge>
                );
            case 'collaborator':
                return (
                    <Badge
                        variant="outline"
                        className="border-indigo-500/20 bg-indigo-500/10 text-indigo-700 dark:text-indigo-400"
                    >
                        Colaborador
                    </Badge>
                );
            case 'positive_cytology':
                return (
                    <Badge
                        variant="outline"
                        className="border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-400"
                    >
                        Citología +
                    </Badge>
                );
            case 'microscopy':
            default:
                return (
                    <Badge
                        variant="outline"
                        className="border-blue-500/20 bg-blue-500/10 text-blue-700 dark:text-blue-400"
                    >
                        Microscopía
                    </Badge>
                );
        }
    };

    const getCalcFormulaLabel = (commission: UserCommission) => {
        const type = commission.calculation_type || 'fixed';
        const fixed = parseFloat(String(commission.fixed_amount ?? 0)) || 0;
        const pct = parseFloat(String(commission.percentage_value ?? 0)) || 0;
        const divisor = Math.max(1, Number(commission.split_divisor || 1));

        if (type === 'none') {
            return 'Exento / L. 0.00';
        }

        if (type === 'fixed') {
            return `Fijo: ${formatCurrency(fixed)}`;
        }

        if (type === 'percentage') {
            return divisor > 1 ? `${pct}% ÷ ${divisor}` : `${pct}% pagado`;
        }

        const pctPart = divisor > 1 ? `${pct}% ÷ ${divisor}` : `${pct}%`;

        return `Mixto: ${formatCurrency(fixed)} + ${pctPart}`;
    };

    const renderReportLink = (sequenceCode: string) => (
        <a
            href={`/specimens/${sequenceCode}/report-editor`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-2.5 py-1 text-xs font-semibold text-nowrap text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground"
        >
            <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span>Ver Reporte</span>
            <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
        </a>
    );

    return (
        <>
            <Head title="Comisiones Otorgadas" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">
                            Comisiones Otorgadas
                        </h1>
                        <p className="text-muted-foreground">
                            Visualice, audite, apruebe y edite los honorarios y
                            comisiones por muestra para patólogos y
                            colaboradores.
                        </p>
                    </div>
                    {canViewPayroll && (
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" asChild className="h-10">
                                <Link
                                    href={
                                        payrollSummaryIndex({
                                            query: {
                                                date_from: filters.date_from,
                                                date_to: filters.date_to,
                                            },
                                        }).url
                                    }
                                >
                                    <Wallet className="mr-2 h-4 w-4" />
                                    Ir a Planilla
                                </Link>
                            </Button>
                        </div>
                    )}
                </div>

                {/* KPI Cards */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Por Aprobar
                            </CardTitle>
                            <Clock className="h-4 w-4 text-amber-500" />
                        </CardHeader>
                        <CardContent>
                            {isSummaryLoading || !summaryTotals ? (
                                <div>
                                    <Skeleton className="h-8 w-28" />
                                    <Skeleton className="mt-1 h-3.5 w-44" />
                                </div>
                            ) : (
                                <>
                                    <div className="font-mono text-2xl font-bold text-nowrap text-amber-600 dark:text-amber-400">
                                        {formatCurrency(
                                            summaryTotals.pending_approval_total,
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {summaryTotals.pending_approval_count}{' '}
                                        comisión(es) pendientes de aprobación
                                    </p>
                                </>
                            )}
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Aprobadas
                            </CardTitle>
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        </CardHeader>
                        <CardContent>
                            {isSummaryLoading || !summaryTotals ? (
                                <div>
                                    <Skeleton className="h-8 w-28" />
                                    <Skeleton className="mt-1 h-3.5 w-36" />
                                </div>
                            ) : (
                                <>
                                    <div className="font-mono text-2xl font-bold text-nowrap text-emerald-600 dark:text-emerald-400">
                                        {formatCurrency(
                                            summaryTotals.approved_total,
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {summaryTotals.approved_count} lista(s)
                                        para planilla
                                    </p>
                                </>
                            )}
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Total del Período
                            </CardTitle>
                            <Coins className="h-4 w-4 text-primary" />
                        </CardHeader>
                        <CardContent>
                            {isSummaryLoading || !summaryTotals ? (
                                <div>
                                    <Skeleton className="h-8 w-28" />
                                    <Skeleton className="mt-1 h-3.5 w-36" />
                                </div>
                            ) : (
                                <>
                                    <div className="font-mono text-2xl font-bold text-nowrap text-primary">
                                        {formatCurrency(
                                            summaryTotals.total_valid_amount,
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {summaryTotals.total_records}{' '}
                                        registro(s) en filtro
                                    </p>
                                </>
                            )}
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                            <CardTitle className="text-xs font-medium text-muted-foreground uppercase">
                                Anuladas
                            </CardTitle>
                            <XCircle className="h-4 w-4 text-rose-500" />
                        </CardHeader>
                        <CardContent>
                            {isSummaryLoading || !summaryTotals ? (
                                <div>
                                    <Skeleton className="h-8 w-16" />
                                    <Skeleton className="mt-1 h-3.5 w-44" />
                                </div>
                            ) : (
                                <>
                                    <div className="font-mono text-2xl font-bold text-nowrap text-muted-foreground">
                                        {summaryTotals.cancelled_count}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        Excluidas del cálculo de planilla
                                    </p>
                                </>
                            )}
                        </CardContent>
                    </Card>
                </div>

                {/* Filters Area - Search on Row 1, other filters on Row 2 */}
                <div className="flex w-full flex-col gap-4">
                    {/* Row 1: Search & Date Range */}
                    <div className="flex flex-col justify-stretch gap-4 sm:flex-row sm:items-end">
                        <div className="relative w-full flex-1">
                            <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                placeholder="Buscar por código de muestra, colaborador o paciente..."
                                className="w-full pr-8 pl-8"
                                value={search}
                                onChange={(e) => {
                                    const value = e.target.value;
                                    setSearch(value);
                                    debouncedSearch(value);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        debouncedSearch.cancel();
                                        handleFilterChange('search', search);
                                    }
                                }}
                            />
                            {search && (
                                <button
                                    type="button"
                                    aria-label="Limpiar búsqueda"
                                    onClick={() => {
                                        debouncedSearch.cancel();
                                        setSearch('');
                                        handleFilterChange('search', '');
                                    }}
                                    className="absolute top-2.5 right-2.5 text-muted-foreground hover:text-foreground"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                        <div className="flex w-full max-w-[320px] flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Rango de Fechas
                            </span>
                            <DateRangePicker
                                cookieKey="date_filter_user_commissions"
                                value={{
                                    from: filters.date_from || '',
                                    to: filters.date_to || '',
                                }}
                                onChange={(range) => {
                                    const newFilters: Record<string, any> = {
                                        ...filters,
                                        page: 1,
                                        unconfigured_page: 1,
                                    };

                                    if (range.from) {
                                        newFilters.date_from = range.from;
                                    } else {
                                        delete newFilters.date_from;
                                    }

                                    if (range.to) {
                                        newFilters.date_to = range.to;
                                    } else {
                                        delete newFilters.date_to;
                                    }

                                    visitWithFilters(newFilters);
                                }}
                            />
                        </div>
                    </div>

                    {/* Row 2: Advanced filters */}
                    <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
                        {/* Collaborator Filter */}
                        {canViewAllCommissions && (
                            <div className="flex w-full min-w-0 flex-col gap-1.5">
                                <span className="text-xs font-semibold text-muted-foreground">
                                    Colaborador
                                </span>
                                <FilterCombobox
                                    placeholder="Todos los colaboradores"
                                    value={filters.user_id || 'all'}
                                    onChange={(val) =>
                                        handleFilterChange('user_id', val)
                                    }
                                    options={userOptions}
                                />
                            </div>
                        )}

                        {/* Specimen Type Filter */}
                        <div className="flex w-full min-w-0 flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Tipo de Muestra
                            </span>
                            <FilterCombobox
                                placeholder="Todos los tipos"
                                value={filters.specimen_type_id || 'all'}
                                onChange={(val) =>
                                    handleFilterChange('specimen_type_id', val)
                                }
                                options={specimenTypeOptions}
                            />
                        </div>

                        {/* Participant Role Filter */}
                        <div className="flex w-full min-w-0 flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Rol
                            </span>
                            <Select
                                value={filters.participant_role || 'all'}
                                onValueChange={(val) =>
                                    handleFilterChange('participant_role', val)
                                }
                            >
                                <SelectTrigger className="w-full min-w-0">
                                    <SelectValue placeholder="Todos" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Todos</SelectItem>
                                    <SelectItem value="pathologist">
                                        Patólogo
                                    </SelectItem>
                                    <SelectItem value="collaborator">
                                        Colaborador
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Calculation Type Filter */}
                        <div className="flex w-full min-w-0 flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Modalidad
                            </span>
                            <Select
                                value={filters.calculation_type || 'all'}
                                onValueChange={(val) =>
                                    handleFilterChange('calculation_type', val)
                                }
                            >
                                <SelectTrigger className="w-full min-w-0">
                                    <SelectValue placeholder="Todas" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">Todas</SelectItem>
                                    <SelectItem value="fixed">
                                        Monto Fijo
                                    </SelectItem>
                                    <SelectItem value="percentage">
                                        Porcentaje (%)
                                    </SelectItem>
                                    <SelectItem value="mixed">
                                        Mixto (Fijo + %)
                                    </SelectItem>
                                    <SelectItem value="none">
                                        Exento / Sin monto
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Unified Status Filter */}
                        <div className="flex w-full min-w-0 flex-col gap-1.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                                Estado
                            </span>
                            <Select
                                value={filters.status || 'all'}
                                onValueChange={handleStatusFilterChange}
                            >
                                <SelectTrigger className="w-full min-w-0">
                                    <SelectValue placeholder="Todos los estados" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">
                                        Todos los estados
                                    </SelectItem>
                                    <SelectItem value="pending_approval">
                                        Por aprobar
                                    </SelectItem>
                                    <SelectItem value="approved">
                                        Aprobada
                                    </SelectItem>
                                    <SelectItem value="cancelled">
                                        Anulada
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    {hasActiveFilters && (
                        <div className="flex justify-end">
                            <Button
                                variant="outline"
                                onClick={handleClearFilters}
                                className="h-9 gap-2 border-dashed text-muted-foreground hover:border-solid hover:bg-background hover:text-foreground"
                            >
                                <X className="h-4 w-4" /> Limpiar Filtros
                            </Button>
                        </div>
                    )}
                </div>

                <Tabs
                    value={activeTab}
                    onValueChange={handleTabChange}
                    className="w-full space-y-4"
                >
                    <TabsList className="h-10">
                        <TabsTrigger value="commissions" className="gap-2">
                            <Coins className="h-4 w-4" />
                            <span>Comisiones Otorgadas</span>
                            <Badge
                                variant="secondary"
                                className="h-5 rounded-full px-1.5 font-mono text-[10px]"
                            >
                                {tabCounts?.commissions ??
                                    commissions?.total ??
                                    0}
                            </Badge>
                        </TabsTrigger>
                        <TabsTrigger value="unconfigured" className="gap-2">
                            <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                            <span>Muestras sin Comisiones</span>
                            <Badge
                                variant="outline"
                                className="h-5 rounded-full border-amber-300 bg-amber-50 px-1.5 font-mono text-[10px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                            >
                                {tabCounts?.unconfigured ??
                                    unconfiguredSpecimens?.total ??
                                    0}
                            </Badge>
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="commissions" className="mt-0 space-y-4">
                        {/* Selection Mode & Bulk Actions Bar */}
                        {canApproveCommissions && (
                            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
                                <div
                                    className="flex h-10 w-fit shrink-0 cursor-pointer items-center gap-2 rounded-md border bg-card px-3 shadow-xs transition-colors select-none hover:bg-accent/45"
                                    onClick={() =>
                                        handleSelectionModeToggle(
                                            !isSelectionMode,
                                        )
                                    }
                                >
                                    <span className="text-sm font-medium">
                                        Seleccionar
                                    </span>
                                    <Switch
                                        checked={isSelectionMode}
                                        onCheckedChange={
                                            handleSelectionModeToggle
                                        }
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                </div>

                                {isSelectionMode && (
                                    <div className="flex w-full flex-1 animate-in flex-col justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50 p-2 px-3 duration-200 select-none fade-in slide-in-from-top-2 sm:flex-row sm:items-center sm:p-0 sm:py-2 sm:pr-2 sm:pl-3 dark:border-border/60 dark:bg-muted/10">
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:flex-nowrap sm:text-sm">
                                            <span>
                                                <span className="font-semibold text-primary">
                                                    {selectedCommissions.length}
                                                </span>{' '}
                                                <span>
                                                    {selectedCommissions.length ===
                                                    1
                                                        ? 'comisión seleccionada'
                                                        : 'comisiones seleccionadas'}
                                                </span>
                                                {selectedCommissions.length >
                                                    0 && (
                                                    <span className="ml-1.5 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                                        (
                                                        {formatCurrency(
                                                            selectedTotalAmount,
                                                        )}
                                                        )
                                                    </span>
                                                )}
                                            </span>
                                            {visibleApprovableIds.length >
                                                0 && (
                                                <>
                                                    <span className="text-muted-foreground/30">
                                                        |
                                                    </span>
                                                    <Button
                                                        type="button"
                                                        variant="link"
                                                        onClick={
                                                            handleSelectAllVisible
                                                        }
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
                                                            selectedCommissions.length ===
                                                            0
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
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            setIsBulkApproveDialogOpen(
                                                                true,
                                                            )
                                                        }
                                                        className="cursor-pointer text-emerald-700 focus:text-emerald-700 dark:text-emerald-400"
                                                    >
                                                        <CheckCircle2 className="mr-2 h-4 w-4" />
                                                        <span>
                                                            Aprobar
                                                            seleccionadas
                                                        </span>
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="relative overflow-x-auto rounded-md border bg-card">
                            {isTableLoading && (
                                <div className="absolute top-0 right-0 left-0 z-10 h-0.5 animate-pulse bg-primary" />
                            )}
                            <Table
                                className={
                                    isTableLoading
                                        ? 'pointer-events-none opacity-60 transition-opacity'
                                        : 'transition-opacity'
                                }
                            >
                                <TableHeader>
                                    <TableRow>
                                        {isSelectionMode && (
                                            <TableHead className="w-[50px] text-center">
                                                <Checkbox
                                                    checked={
                                                        isAllVisibleSelected
                                                    }
                                                    disabled={
                                                        visibleApprovableIds.length ===
                                                        0
                                                    }
                                                    onCheckedChange={
                                                        handleSelectAllVisible
                                                    }
                                                    aria-label="Seleccionar todas las comisiones pendientes visibles"
                                                />
                                            </TableHead>
                                        )}
                                        <TableHead className="min-w-[170px]">
                                            {renderSortHeader(
                                                'name',
                                                'Colaborador',
                                            )}
                                        </TableHead>
                                        <TableHead className="min-w-[160px]">
                                            {renderSortHeader(
                                                'specimen',
                                                'Muestra',
                                            )}
                                        </TableHead>
                                        <TableHead>Reporte</TableHead>
                                        <TableHead>Fase</TableHead>
                                        <TableHead className="text-right">
                                            {renderSortHeader(
                                                'base_amount',
                                                'Base Pagada',
                                                true,
                                            )}
                                        </TableHead>
                                        <TableHead>Fórmula</TableHead>
                                        <TableHead className="text-right">
                                            {renderSortHeader(
                                                'amount',
                                                'Comisión',
                                                true,
                                            )}
                                        </TableHead>
                                        <TableHead>Estado</TableHead>
                                        <TableHead className="text-right">
                                            Acciones
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {!commissions ||
                                    commissions.data.length === 0 ? (
                                        <TableRow>
                                            <TableCell
                                                colSpan={
                                                    isSelectionMode ? 10 : 9
                                                }
                                                className="h-24 text-center text-sm text-muted-foreground"
                                            >
                                                No se encontraron registros de
                                                comisiones.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        commissions.data.map((commission) => {
                                            const isApprovable =
                                                commission.status ===
                                                'pending_approval';
                                            const isSelected =
                                                isApprovable &&
                                                selectedIds.includes(
                                                    commission.id,
                                                );
                                            const paidBase =
                                                commission.paid_base_amount ??
                                                commission.specimen_base_amount;
                                            const invoicedBase =
                                                commission.specimen_base_amount;
                                            const showInvoicedDiff =
                                                Math.abs(
                                                    parseFloat(
                                                        String(paidBase || 0),
                                                    ) -
                                                        parseFloat(
                                                            String(
                                                                invoicedBase ||
                                                                    0,
                                                            ),
                                                        ),
                                                ) > 0.01;

                                            return (
                                                <TableRow
                                                    key={commission.id}
                                                    className={cn(
                                                        'transition-colors',
                                                        isSelectionMode &&
                                                            isApprovable
                                                            ? 'cursor-pointer hover:bg-muted/30'
                                                            : 'hover:bg-muted/10',
                                                        isSelectionMode &&
                                                            isSelected &&
                                                            'border-primary/20 bg-primary/[0.04] hover:bg-primary/[0.06]',
                                                    )}
                                                    onClick={() => {
                                                        if (
                                                            isSelectionMode &&
                                                            isApprovable
                                                        ) {
                                                            toggleSelectCommission(
                                                                commission,
                                                            );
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
                                                            {isApprovable ? (
                                                                <Checkbox
                                                                    checked={
                                                                        isSelected
                                                                    }
                                                                    onCheckedChange={() =>
                                                                        toggleSelectCommission(
                                                                            commission,
                                                                        )
                                                                    }
                                                                    aria-label={`Seleccionar comisión de ${commission.user?.name || 'usuario'}`}
                                                                />
                                                            ) : (
                                                                <Tooltip>
                                                                    <TooltipTrigger
                                                                        asChild
                                                                    >
                                                                        <span className="inline-flex">
                                                                            <Checkbox
                                                                                disabled
                                                                                checked={
                                                                                    false
                                                                                }
                                                                                aria-label="Comisión no elegible para aprobación"
                                                                            />
                                                                        </span>
                                                                    </TooltipTrigger>
                                                                    <TooltipContent>
                                                                        {commission.status ===
                                                                        'approved'
                                                                            ? 'Esta comisión ya fue aprobada'
                                                                            : 'No se puede aprobar una comisión anulada'}
                                                                    </TooltipContent>
                                                                </Tooltip>
                                                            )}
                                                        </TableCell>
                                                    )}
                                                    <TableCell>
                                                        <div className="flex flex-col gap-1">
                                                            <span className="font-semibold text-foreground">
                                                                {commission.user
                                                                    ?.name ||
                                                                    'Usuario desconocido'}
                                                            </span>
                                                            <div className="flex flex-wrap items-center gap-1">
                                                                <Badge
                                                                    variant={
                                                                        commission.participant_role ===
                                                                        'collaborator'
                                                                            ? 'secondary'
                                                                            : 'outline'
                                                                    }
                                                                    className="px-1.5 py-0 text-[10px]"
                                                                >
                                                                    {commission.participant_role ===
                                                                    'collaborator'
                                                                        ? 'Colaborador'
                                                                        : 'Patólogo'}
                                                                </Badge>
                                                                {commission.user
                                                                    ?.commission_exempt && (
                                                                    <Badge
                                                                        variant="secondary"
                                                                        className="px-1.5 py-0 text-[10px]"
                                                                    >
                                                                        Exento
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>
                                                        {commission.specimen ? (
                                                            <div className="flex flex-col gap-1">
                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                    <span className="w-max rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary dark:bg-primary/10">
                                                                        {
                                                                            commission
                                                                                .specimen
                                                                                .sequence_code
                                                                        }
                                                                    </span>
                                                                    {commission.is_positive_cytology && (
                                                                        <Badge
                                                                            variant="outline"
                                                                            className="border-rose-500/30 bg-rose-500/10 px-1.5 py-0 text-[10px] text-rose-700 dark:text-rose-400"
                                                                        >
                                                                            Citología
                                                                            +
                                                                        </Badge>
                                                                    )}
                                                                    <button
                                                                        type="button"
                                                                        className="inline-flex h-5 w-5 items-center justify-center rounded-md hover:bg-muted"
                                                                        title="Ver Muestra"
                                                                        onClick={(
                                                                            e,
                                                                        ) => {
                                                                            e.stopPropagation();
                                                                            setViewSpecimen(
                                                                                commission.specimen,
                                                                            );
                                                                            setIsSpecimenViewOpen(
                                                                                true,
                                                                            );
                                                                        }}
                                                                    >
                                                                        <Eye className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                                                                    </button>
                                                                </div>
                                                                <span className="text-[10px] text-muted-foreground">
                                                                    {commission
                                                                        .specimen
                                                                        .type
                                                                        ?.name ||
                                                                        'N/A'}{' '}
                                                                    -{' '}
                                                                    {commission
                                                                        .specimen
                                                                        .examination
                                                                        ?.name ||
                                                                        'N/A'}
                                                                </span>
                                                            </div>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground italic">
                                                                Muestra
                                                                eliminada
                                                            </span>
                                                        )}
                                                    </TableCell>
                                                    <TableCell
                                                        onClick={(e) =>
                                                            e.stopPropagation()
                                                        }
                                                    >
                                                        {commission.specimen ? (
                                                            renderReportLink(
                                                                commission
                                                                    .specimen
                                                                    .sequence_code,
                                                            )
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground italic">
                                                                —
                                                            </span>
                                                        )}
                                                    </TableCell>
                                                    <TableCell>
                                                        {getPhaseBadge(
                                                            commission.phase,
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="text-right font-mono text-xs">
                                                        <div className="flex flex-col items-end">
                                                            <span>
                                                                {formatCurrency(
                                                                    paidBase,
                                                                )}
                                                            </span>
                                                            {showInvoicedDiff && (
                                                                <span className="text-[10px] text-muted-foreground">
                                                                    Fact:{' '}
                                                                    {formatCurrency(
                                                                        invoicedBase,
                                                                    )}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell className="text-xs text-muted-foreground">
                                                        <span className="font-mono">
                                                            {getCalcFormulaLabel(
                                                                commission,
                                                            )}
                                                        </span>
                                                    </TableCell>
                                                    <TableCell className="text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                                        {formatCurrency(
                                                            commission.calculated_comission_amount,
                                                        )}
                                                    </TableCell>
                                                    <TableCell>
                                                        <div className="flex flex-col items-start gap-1">
                                                            {getStatusBadge(
                                                                commission.status,
                                                            )}
                                                            {commission.status ===
                                                                'approved' &&
                                                                commission.approved_by && (
                                                                    <span className="text-[10px] text-muted-foreground">
                                                                        Aprobó:{' '}
                                                                        {
                                                                            commission
                                                                                .approved_by
                                                                                .name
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
                                                        <div className="flex justify-end">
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
                                                                        onClick={() =>
                                                                            handleDetailsClick(
                                                                                commission,
                                                                            )
                                                                        }
                                                                        className="cursor-pointer"
                                                                    >
                                                                        <Eye className="mr-2 h-4 w-4" />
                                                                        <span>
                                                                            Ver
                                                                            Detalles
                                                                        </span>
                                                                    </DropdownMenuItem>
                                                                    {canApproveCommissions &&
                                                                        commission.status ===
                                                                            'pending_approval' && (
                                                                            <DropdownMenuItem
                                                                                onClick={() =>
                                                                                    setCommissionToApprove(
                                                                                        commission,
                                                                                    )
                                                                                }
                                                                                className="cursor-pointer text-emerald-700 focus:text-emerald-700 dark:text-emerald-400"
                                                                            >
                                                                                <CheckCircle2 className="mr-2 h-4 w-4" />
                                                                                <span>
                                                                                    Aprobar
                                                                                    Comisión
                                                                                </span>
                                                                            </DropdownMenuItem>
                                                                        )}
                                                                    {canEditCommissions && (
                                                                        <DropdownMenuItem
                                                                            onClick={() =>
                                                                                handleEditClick(
                                                                                    commission,
                                                                                )
                                                                            }
                                                                            className="cursor-pointer"
                                                                        >
                                                                            <Edit2 className="mr-2 h-4 w-4" />
                                                                            <span>
                                                                                Editar
                                                                                Comisión
                                                                            </span>
                                                                        </DropdownMenuItem>
                                                                    )}
                                                                    {(canEditCommissions ||
                                                                        canApproveCommissions) &&
                                                                        commission.specimen_id && (
                                                                            <DropdownMenuItem
                                                                                onClick={() => {
                                                                                    setApprovalSpecimenId(
                                                                                        commission.specimen_id,
                                                                                    );
                                                                                    setIsApprovalDialogOpen(
                                                                                        true,
                                                                                    );
                                                                                }}
                                                                                className="cursor-pointer"
                                                                            >
                                                                                <SlidersHorizontal className="mr-2 h-4 w-4" />
                                                                                <span>
                                                                                    Editar
                                                                                    /
                                                                                    Aprobar
                                                                                    todas
                                                                                    las
                                                                                    de
                                                                                    la
                                                                                    muestra
                                                                                </span>
                                                                            </DropdownMenuItem>
                                                                        )}
                                                                    {canDeleteCommissions && (
                                                                        <>
                                                                            <DropdownMenuSeparator />
                                                                            <DropdownMenuItem
                                                                                onClick={() =>
                                                                                    handleDeleteClick(
                                                                                        commission,
                                                                                    )
                                                                                }
                                                                                className="cursor-pointer text-destructive focus:text-destructive"
                                                                            >
                                                                                <Trash2 className="mr-2 h-4 w-4" />
                                                                                <span>
                                                                                    Eliminar
                                                                                    Comisión
                                                                                </span>
                                                                            </DropdownMenuItem>
                                                                        </>
                                                                    )}
                                                                </DropdownMenuContent>
                                                            </DropdownMenu>
                                                        </div>
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })
                                    )}
                                </TableBody>
                            </Table>
                        </div>

                        {commissions && commissions.total > 0 && (
                            <Pagination
                                links={commissions.links}
                                meta={{
                                    from: commissions.from,
                                    to: commissions.to,
                                    total: commissions.total,
                                }}
                                perPageOptions={[15, 25, 50, 100]}
                                currentPerPage={filters.per_page || 15}
                                onPerPageChange={handlePerPageChange}
                                only={PARTIAL_RELOAD_ONLY}
                            />
                        )}
                    </TabsContent>

                    <TabsContent
                        value="unconfigured"
                        className="mt-0 space-y-4"
                    >
                        <div className="relative overflow-x-auto rounded-md border bg-card">
                            {isTableLoading && (
                                <div className="absolute top-0 right-0 left-0 z-10 h-0.5 animate-pulse bg-primary" />
                            )}
                            <Table
                                className={
                                    isTableLoading
                                        ? 'pointer-events-none opacity-60 transition-opacity'
                                        : 'transition-opacity'
                                }
                            >
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="min-w-[180px]">
                                            Muestra
                                        </TableHead>
                                        <TableHead className="min-w-[180px]">
                                            Paciente
                                        </TableHead>
                                        <TableHead className="min-w-[200px]">
                                            Patólogos / Colaboradores
                                        </TableHead>
                                        <TableHead>Reporte</TableHead>
                                        <TableHead className="whitespace-nowrap">
                                            Fecha Finalización
                                        </TableHead>
                                        <TableHead className="text-right">
                                            Acciones
                                        </TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {!unconfiguredSpecimens ||
                                    unconfiguredSpecimens.data.length === 0 ? (
                                        <TableRow>
                                            <TableCell
                                                colSpan={6}
                                                className="h-24 text-center text-sm text-muted-foreground"
                                            >
                                                No hay muestras finalizadas sin
                                                comisiones configuradas en el
                                                filtro seleccionado.
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        unconfiguredSpecimens.data.map(
                                            (specimen) => {
                                                const examNames =
                                                    specimen.examinations &&
                                                    specimen.examinations
                                                        .length > 0
                                                        ? specimen.examinations
                                                              .map(
                                                                  (e) => e.name,
                                                              )
                                                              .join(', ')
                                                        : specimen.examination
                                                              ?.name;

                                                return (
                                                    <TableRow key={specimen.id}>
                                                        <TableCell>
                                                            <div className="flex flex-col gap-0.5">
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs font-bold text-primary">
                                                                        {
                                                                            specimen.sequence_code
                                                                        }
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setViewSpecimen(
                                                                                specimen,
                                                                            );
                                                                            setIsSpecimenViewOpen(
                                                                                true,
                                                                            );
                                                                        }}
                                                                        className="inline-flex h-5 w-5 items-center justify-center rounded-md hover:bg-muted"
                                                                        title="Ver Muestra"
                                                                    >
                                                                        <Eye className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                                                                    </button>
                                                                </div>
                                                                <span className="text-[11px] text-muted-foreground">
                                                                    {specimen
                                                                        .type
                                                                        ?.name ||
                                                                        'Sin tipo'}
                                                                    {examNames
                                                                        ? ` - ${examNames}`
                                                                        : ''}
                                                                </span>
                                                                {specimen.is_positive_cytology && (
                                                                    <Badge
                                                                        variant="outline"
                                                                        className="mt-0.5 w-fit border-rose-500/30 bg-rose-500/10 px-1.5 py-0 text-[10px] text-rose-700 dark:text-rose-400"
                                                                    >
                                                                        Citología
                                                                        +
                                                                    </Badge>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-sm font-medium">
                                                            {specimen
                                                                .customer_relation
                                                                ?.name ||
                                                                'Sin paciente'}
                                                        </TableCell>
                                                        <TableCell>
                                                            <div className="flex flex-wrap gap-1">
                                                                {specimen.users?.map(
                                                                    (u) => (
                                                                        <Badge
                                                                            key={`path-${u.id}`}
                                                                            variant="secondary"
                                                                            className="text-[11px] font-normal"
                                                                        >
                                                                            {
                                                                                u.name
                                                                            }{' '}
                                                                            <span className="ml-1 text-[10px] text-muted-foreground">
                                                                                (Pat.)
                                                                            </span>
                                                                        </Badge>
                                                                    ),
                                                                )}
                                                                {specimen.collaborators?.map(
                                                                    (c) => (
                                                                        <Badge
                                                                            key={`col-${c.id}`}
                                                                            variant="outline"
                                                                            className="text-[11px] font-normal"
                                                                        >
                                                                            {
                                                                                c.name
                                                                            }{' '}
                                                                            <span className="ml-1 text-[10px] text-muted-foreground">
                                                                                (Colab.)
                                                                            </span>
                                                                        </Badge>
                                                                    ),
                                                                )}
                                                                {(!specimen.users ||
                                                                    specimen
                                                                        .users
                                                                        .length ===
                                                                        0) &&
                                                                    (!specimen.collaborators ||
                                                                        specimen
                                                                            .collaborators
                                                                            .length ===
                                                                            0) && (
                                                                        <span className="text-xs text-muted-foreground italic">
                                                                            Sin
                                                                            asignar
                                                                        </span>
                                                                    )}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell>
                                                            {renderReportLink(
                                                                specimen.sequence_code,
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="font-mono text-xs text-nowrap text-muted-foreground">
                                                            {formatDate(
                                                                specimen.finalized_at,
                                                            )}
                                                        </TableCell>
                                                        <TableCell
                                                            className="text-right"
                                                            onClick={(e) =>
                                                                e.stopPropagation()
                                                            }
                                                        >
                                                            {canConfigureSpecimenCommissions ? (
                                                                <Button
                                                                    type="button"
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="h-8 gap-1.5 text-xs"
                                                                    onClick={() => {
                                                                        setApprovalSpecimenId(
                                                                            specimen.sequence_code,
                                                                        );
                                                                        setIsApprovalDialogOpen(
                                                                            true,
                                                                        );
                                                                    }}
                                                                >
                                                                    <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                                                                    Configurar
                                                                    Comisiones
                                                                </Button>
                                                            ) : (
                                                                <span className="text-xs text-muted-foreground">
                                                                    Sin permiso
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

                        {unconfiguredSpecimens &&
                            unconfiguredSpecimens.total > 0 && (
                                <Pagination
                                    links={unconfiguredSpecimens.links}
                                    meta={{
                                        from: unconfiguredSpecimens.from,
                                        to: unconfiguredSpecimens.to,
                                        total: unconfiguredSpecimens.total,
                                    }}
                                    perPageOptions={[15, 25, 50, 100]}
                                    currentPerPage={filters.per_page || 15}
                                    onPerPageChange={handlePerPageChange}
                                    only={PARTIAL_RELOAD_ONLY}
                                />
                            )}
                    </TabsContent>
                </Tabs>
            </div>

            {/* Edit Commission Sheet */}
            <Sheet
                open={isUpdateDialogOpen}
                onOpenChange={setIsUpdateDialogOpen}
            >
                <SheetContent className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[540px] md:max-w-[600px]">
                    <div className="flex-none border-b border-border pb-4">
                        <HeadingSheet
                            title="Editar Comisión Otorgada"
                            description={`Ajuste la modalidad, valores, estado o notas de la comisión de ${selectedCommission?.user?.name || ''}${selectedCommission?.specimen?.sequence_code ? ` (Muestra ${selectedCommission.specimen.sequence_code})` : ''}.`}
                        />
                    </div>
                    <form
                        onSubmit={confirmUpdateCommission}
                        className="flex min-h-0 flex-1 flex-col"
                    >
                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="grid gap-2">
                                    <Label htmlFor="commission-status">
                                        Estado
                                    </Label>
                                    <Select
                                        value={editStatus}
                                        onValueChange={(val: any) =>
                                            setEditStatus(val)
                                        }
                                    >
                                        <SelectTrigger
                                            id="commission-status"
                                            className="w-full"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="pending_approval">
                                                Por aprobar
                                            </SelectItem>
                                            <SelectItem
                                                value="approved"
                                                disabled={
                                                    !canApproveCommissions &&
                                                    selectedCommission?.status !==
                                                        'approved'
                                                }
                                            >
                                                Aprobada
                                                {!canApproveCommissions &&
                                                selectedCommission?.status !==
                                                    'approved'
                                                    ? ' (Sin permiso)'
                                                    : ''}
                                            </SelectItem>
                                            <SelectItem value="cancelled">
                                                Anulada
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="grid gap-2">
                                    <Label htmlFor="commission-role">Rol</Label>
                                    <Select
                                        value={editParticipantRole}
                                        onValueChange={(
                                            val: CommissionParticipantRole,
                                        ) => setEditParticipantRole(val)}
                                    >
                                        <SelectTrigger
                                            id="commission-role"
                                            className="w-full"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="pathologist">
                                                Patólogo
                                            </SelectItem>
                                            <SelectItem value="collaborator">
                                                Colaborador
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="grid gap-2">
                                    <Label htmlFor="commission-phase">
                                        Fase
                                    </Label>
                                    <Select
                                        value={editPhase}
                                        onValueChange={setEditPhase}
                                    >
                                        <SelectTrigger
                                            id="commission-phase"
                                            className="w-full"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="macroscopy">
                                                Macroscopía
                                            </SelectItem>
                                            <SelectItem value="microscopy">
                                                Microscopía
                                            </SelectItem>
                                            <SelectItem value="collaborator">
                                                Colaborador
                                            </SelectItem>
                                            <SelectItem value="positive_cytology">
                                                Citología +
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="grid gap-2">
                                    <Label htmlFor="commission-calc-type">
                                        Modalidad de Cálculo
                                    </Label>
                                    <Select
                                        value={editCalcType}
                                        onValueChange={(
                                            val: CommissionCalcType,
                                        ) => setEditCalcType(val)}
                                    >
                                        <SelectTrigger
                                            id="commission-calc-type"
                                            className="w-full"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="fixed">
                                                Monto Fijo (L.)
                                            </SelectItem>
                                            <SelectItem value="percentage">
                                                Porcentaje (%)
                                            </SelectItem>
                                            <SelectItem value="mixed">
                                                Mixto (Fijo + %)
                                            </SelectItem>
                                            <SelectItem value="none">
                                                Exento / Sin comisión
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="grid gap-2">
                                    <Label htmlFor="commission-paid-base">
                                        Base Pagada Muestra (L.)
                                    </Label>
                                    <Input
                                        id="commission-paid-base"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={editPaidBaseAmount}
                                        onChange={(e) =>
                                            setEditPaidBaseAmount(
                                                e.target.value,
                                            )
                                        }
                                    />
                                </div>

                                <div className="flex items-center justify-between rounded-md border px-3 py-2 sm:mt-6">
                                    <Label
                                        htmlFor="commission-positive-cytology"
                                        className="cursor-pointer text-xs font-medium"
                                    >
                                        Citología Positiva
                                    </Label>
                                    <Switch
                                        id="commission-positive-cytology"
                                        checked={editPositiveCytology}
                                        onCheckedChange={
                                            setEditPositiveCytology
                                        }
                                    />
                                </div>
                            </div>

                            {editCalcType !== 'none' && (
                                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                    {(editCalcType === 'fixed' ||
                                        editCalcType === 'mixed') && (
                                        <div className="grid gap-2">
                                            <Label htmlFor="commission-fixed">
                                                Honorario Fijo (L.)
                                            </Label>
                                            <Input
                                                id="commission-fixed"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={editFixedAmount}
                                                onChange={(e) =>
                                                    setEditFixedAmount(
                                                        e.target.value,
                                                    )
                                                }
                                            />
                                        </div>
                                    )}
                                    {(editCalcType === 'percentage' ||
                                        editCalcType === 'mixed') && (
                                        <>
                                            <div className="grid gap-2">
                                                <Label htmlFor="commission-pct">
                                                    Porcentaje (%)
                                                </Label>
                                                <Input
                                                    id="commission-pct"
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    step="0.01"
                                                    value={editPercentageValue}
                                                    onChange={(e) =>
                                                        setEditPercentageValue(
                                                            e.target.value,
                                                        )
                                                    }
                                                />
                                            </div>
                                            <div className="grid gap-2">
                                                <Label htmlFor="commission-divisor">
                                                    Divisor Patólogos
                                                </Label>
                                                <Input
                                                    id="commission-divisor"
                                                    type="number"
                                                    min="1"
                                                    max="50"
                                                    step="1"
                                                    value={editSplitDivisor}
                                                    onChange={(e) =>
                                                        setEditSplitDivisor(
                                                            e.target.value,
                                                        )
                                                    }
                                                />
                                            </div>
                                        </>
                                    )}
                                </div>
                            )}

                            <div className="grid gap-2">
                                <Label htmlFor="commission-notes">Notas</Label>
                                <Input
                                    id="commission-notes"
                                    placeholder="Observación opcional..."
                                    value={editNotes}
                                    onChange={(e) =>
                                        setEditNotes(e.target.value)
                                    }
                                />
                            </div>

                            <div className="flex items-center justify-between rounded-md border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm">
                                <span className="font-medium text-emerald-800 dark:text-emerald-300">
                                    Total Calculado:
                                </span>
                                <span className="font-mono text-lg font-bold text-emerald-700 dark:text-emerald-400">
                                    {formatCurrency(
                                        previewEditCalculatedAmount,
                                    )}
                                </span>
                            </div>
                        </div>
                        <div className="flex flex-none flex-col gap-2 border-t border-border bg-muted/20 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                            {selectedCommission?.specimen_id ? (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    onClick={() => {
                                        const specimenId =
                                            selectedCommission.specimen_id;
                                        setIsUpdateDialogOpen(false);
                                        setApprovalSpecimenId(specimenId);
                                        setIsApprovalDialogOpen(true);
                                    }}
                                >
                                    <SlidersHorizontal className="mr-2 h-4 w-4" />
                                    Editar toda la muestra
                                </Button>
                            ) : (
                                <div />
                            )}
                            <div className="flex justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setIsUpdateDialogOpen(false)}
                                >
                                    Cancelar
                                </Button>
                                <Button type="submit" disabled={editSubmitting}>
                                    {editSubmitting
                                        ? 'Guardando...'
                                        : 'Guardar Cambios'}
                                </Button>
                            </div>
                        </div>
                    </form>
                </SheetContent>
            </Sheet>

            {/* Delete Confirmation Dialog */}
            <AlertDialog
                open={isDeleteDialogOpen}
                onOpenChange={setIsDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Está seguro de que desea eliminar este registro?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Esta acción eliminará de forma permanente la
                            comisión de{' '}
                            <strong>{commissionToDelete?.user?.name}</strong>{' '}
                            correspondiente al caso{' '}
                            <strong>
                                {commissionToDelete?.specimen?.sequence_code}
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
                            Eliminar Registro
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Details Sheet */}
            <Sheet open={isDetailsOpen} onOpenChange={setIsDetailsOpen}>
                <SheetContent className="w-full overflow-y-auto sm:max-w-[540px] md:max-w-[600px]">
                    {detailsCommission && (
                        <div className="flex h-full flex-col gap-6 pb-8">
                            <HeadingSheet
                                title={`Comisión #${detailsCommission.id}`}
                                description="Detalle completo de los cálculos, estado y regla aplicada."
                            />

                            <div className="space-y-6 px-5">
                                {/* General Information Card */}
                                <div className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
                                    <h3 className="flex items-center gap-2 text-xs font-bold tracking-wider text-muted-foreground uppercase">
                                        Información General
                                    </h3>
                                    <Separator />
                                    <div className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-2">
                                        <div>
                                            <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                                                Patólogo
                                            </span>
                                            <span className="font-semibold text-foreground">
                                                {detailsCommission.user?.name ||
                                                    'N/A'}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                                                Muestra
                                            </span>
                                            {detailsCommission.specimen ? (
                                                <a
                                                    href={`/specimens/${detailsCommission.specimen.sequence_code}/report-editor`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                                                >
                                                    {
                                                        detailsCommission
                                                            .specimen
                                                            .sequence_code
                                                    }{' '}
                                                    <ExternalLink className="h-3 w-3" />
                                                </a>
                                            ) : (
                                                <span className="text-muted-foreground italic">
                                                    Muestra eliminada
                                                </span>
                                            )}
                                        </div>
                                        <div>
                                            <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                                                Fase de Trabajo
                                            </span>
                                            <div className="mt-1 flex flex-wrap gap-1.5">
                                                {getPhaseBadge(
                                                    detailsCommission.phase,
                                                )}
                                                <Badge variant="outline">
                                                    {detailsCommission.participant_role ===
                                                    'collaborator'
                                                        ? 'Colaborador'
                                                        : 'Patólogo'}
                                                </Badge>
                                                {detailsCommission.is_positive_cytology && (
                                                    <Badge
                                                        variant="outline"
                                                        className="border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-400"
                                                    >
                                                        Citología +
                                                    </Badge>
                                                )}
                                            </div>
                                        </div>
                                        <div>
                                            <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                                                Fecha Generada
                                            </span>
                                            <span className="font-semibold text-foreground">
                                                {formatDate(
                                                    detailsCommission.created_at,
                                                )}
                                            </span>
                                        </div>
                                    </div>

                                    {(detailsCommission.specimen?.type ||
                                        detailsCommission.specimen
                                            ?.examination) && (
                                        <>
                                            <Separator className="my-2" />
                                            <div className="space-y-1.5 text-xs">
                                                {detailsCommission.specimen
                                                    ?.type && (
                                                    <div>
                                                        <span className="font-semibold text-muted-foreground">
                                                            Tipo de Muestra:
                                                        </span>{' '}
                                                        <span className="text-foreground">
                                                            {
                                                                detailsCommission
                                                                    .specimen
                                                                    .type.name
                                                            }
                                                        </span>
                                                    </div>
                                                )}
                                                {detailsCommission.specimen
                                                    ?.examination && (
                                                    <div>
                                                        <span className="font-semibold text-muted-foreground">
                                                            Examen:
                                                        </span>{' '}
                                                        <span className="text-foreground">
                                                            {
                                                                detailsCommission
                                                                    .specimen
                                                                    .examination
                                                                    .name
                                                            }
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* Unified Status Card */}
                                <div className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
                                    <h3 className="flex items-center gap-2 text-xs font-bold tracking-wider text-muted-foreground uppercase">
                                        Estado de la Comisión
                                    </h3>
                                    <Separator />
                                    <div className="flex items-center justify-between">
                                        <div className="space-y-1">
                                            <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                                                Estado Actual
                                            </span>
                                            <div className="mt-0.5">
                                                {getStatusBadge(
                                                    detailsCommission.status,
                                                )}
                                            </div>
                                        </div>
                                        {detailsCommission.status ===
                                            'approved' &&
                                            detailsCommission.approved_at && (
                                                <div className="text-right text-xs">
                                                    <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                                                        Fecha de Aprobación
                                                    </span>
                                                    <span className="font-semibold text-foreground">
                                                        {formatDate(
                                                            detailsCommission.approved_at,
                                                        )}
                                                    </span>
                                                    {detailsCommission.approved_by && (
                                                        <span className="mt-0.5 block text-[10px] text-muted-foreground">
                                                            por{' '}
                                                            {
                                                                detailsCommission
                                                                    .approved_by
                                                                    .name
                                                            }
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                    </div>
                                </div>

                                {/* Calculation Breakdown Card */}
                                <div className="space-y-4 rounded-lg border bg-card p-4 shadow-xs">
                                    <div className="flex items-center justify-between">
                                        <h3 className="flex items-center gap-2 text-xs font-bold tracking-wider text-muted-foreground uppercase">
                                            <Calculator className="h-4 w-4 text-primary" />
                                            Cálculo de la Comisión
                                        </h3>
                                        {canEditCommissions && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-7 gap-1 px-2 text-xs"
                                                onClick={() => {
                                                    setIsDetailsOpen(false);
                                                    handleEditClick(
                                                        detailsCommission,
                                                    );
                                                }}
                                            >
                                                <Edit2 className="h-3 w-3" />
                                                Editar
                                            </Button>
                                        )}
                                    </div>
                                    <Separator />
                                    <div className="space-y-2.5 text-xs">
                                        <div className="flex justify-between">
                                            <span className="text-muted-foreground">
                                                Base Facturada (Referencia):
                                            </span>
                                            <span className="font-mono font-semibold">
                                                {formatCurrency(
                                                    detailsCommission.specimen_base_amount,
                                                )}
                                            </span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-muted-foreground">
                                                Base Pagada Aplicada:
                                            </span>
                                            <span className="font-mono font-semibold">
                                                {formatCurrency(
                                                    detailsCommission.paid_base_amount ??
                                                        detailsCommission.specimen_base_amount,
                                                )}
                                            </span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-muted-foreground">
                                                Modalidad / Fórmula:
                                            </span>
                                            <span className="font-mono font-semibold">
                                                {getCalcFormulaLabel(
                                                    detailsCommission,
                                                )}
                                            </span>
                                        </div>
                                        {detailsCommission.approved_by && (
                                            <div className="flex justify-between">
                                                <span className="text-muted-foreground">
                                                    Aprobado por:
                                                </span>
                                                <span className="font-medium">
                                                    {
                                                        detailsCommission
                                                            .approved_by.name
                                                    }
                                                    {detailsCommission.approved_at
                                                        ? ` · ${formatDate(detailsCommission.approved_at)}`
                                                        : ''}
                                                </span>
                                            </div>
                                        )}
                                        {detailsCommission.notes && (
                                            <div className="rounded-md bg-muted/40 p-2 text-xs text-muted-foreground">
                                                <strong>Notas:</strong>{' '}
                                                {detailsCommission.notes}
                                            </div>
                                        )}

                                        <div className="mt-2 rounded-md border border-muted-foreground/10 bg-muted/50 p-3.5">
                                            <div className="flex justify-between font-bold text-emerald-600 dark:text-emerald-400">
                                                <span>Comisión Final:</span>
                                                <span className="font-mono text-sm">
                                                    {formatCurrency(
                                                        detailsCommission.calculated_comission_amount,
                                                    )}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Rule applied details */}
                                {detailsCommission.user_commission_rule_applied && (
                                    <div className="space-y-3 rounded-lg border bg-card p-4 shadow-xs">
                                        <h3 className="flex items-center gap-2 text-xs font-bold tracking-wider text-muted-foreground uppercase">
                                            Regla de Comisión Utilizada
                                            (Histórica)
                                        </h3>
                                        <Separator />
                                        <div className="grid grid-cols-2 gap-3 text-xs">
                                            <div>
                                                <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                                                    ID de Regla
                                                </span>
                                                <span className="font-mono text-foreground">
                                                    #
                                                    {detailsCommission
                                                        .user_commission_rule_applied
                                                        .id ||
                                                        detailsCommission.user_commission_rule_id}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                                                    Estado de la Regla en BD
                                                </span>
                                                <span className="font-semibold text-foreground">
                                                    {detailsCommission.rule ? (
                                                        <span className="text-emerald-600 dark:text-emerald-400">
                                                            Activa en el sistema
                                                        </span>
                                                    ) : (
                                                        <span className="font-semibold text-rose-500 italic">
                                                            Eliminada
                                                            (Histórica)
                                                        </span>
                                                    )}
                                                </span>
                                            </div>
                                            <div className="col-span-2 mt-1 space-y-2 rounded-md bg-muted/30 p-2.5">
                                                <div>
                                                    <span className="block text-[9px] font-bold tracking-wider text-muted-foreground uppercase">
                                                        Macroscopía
                                                    </span>
                                                    <span className="text-xs">
                                                        {detailsCommission
                                                            .user_commission_rule_applied
                                                            .macroscopy_commission_enabled ? (
                                                            <span>
                                                                Habilitado (
                                                                {detailsCommission
                                                                    .user_commission_rule_applied
                                                                    .macroscopy_calculation_type ===
                                                                'fixed'
                                                                    ? 'Fijo'
                                                                    : 'Porcentaje'}
                                                                :{' '}
                                                                <strong>
                                                                    {detailsCommission
                                                                        .user_commission_rule_applied
                                                                        .macroscopy_calculation_type ===
                                                                    'fixed'
                                                                        ? formatCurrency(
                                                                              String(
                                                                                  detailsCommission
                                                                                      .user_commission_rule_applied
                                                                                      .macroscopy_commission_value,
                                                                              ),
                                                                          )
                                                                        : `${detailsCommission.user_commission_rule_applied.macroscopy_commission_value}%`}
                                                                </strong>
                                                                )
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted-foreground italic">
                                                                Deshabilitado
                                                            </span>
                                                        )}
                                                    </span>
                                                </div>
                                                <div>
                                                    <span className="block text-[9px] font-bold tracking-wider text-muted-foreground uppercase">
                                                        Microscopía
                                                    </span>
                                                    <span className="text-xs">
                                                        {detailsCommission
                                                            .user_commission_rule_applied
                                                            .microscopy_commission_enabled ? (
                                                            <span>
                                                                Habilitado (
                                                                {detailsCommission
                                                                    .user_commission_rule_applied
                                                                    .microscopy_calculation_type ===
                                                                'fixed'
                                                                    ? 'Fijo'
                                                                    : 'Porcentaje'}
                                                                :{' '}
                                                                <strong>
                                                                    {detailsCommission
                                                                        .user_commission_rule_applied
                                                                        .microscopy_commission_value !==
                                                                    undefined
                                                                        ? detailsCommission
                                                                              .user_commission_rule_applied
                                                                              .microscopy_calculation_type ===
                                                                          'fixed'
                                                                            ? formatCurrency(
                                                                                  String(
                                                                                      detailsCommission
                                                                                          .user_commission_rule_applied
                                                                                          .microscopy_commission_value,
                                                                                  ),
                                                                              )
                                                                            : `${detailsCommission.user_commission_rule_applied.microscopy_commission_value}%`
                                                                        : '0'}
                                                                </strong>
                                                                )
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted-foreground italic">
                                                                Deshabilitado
                                                            </span>
                                                        )}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Raw JSON Snapshot code-like view */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <h3 className="text-xs font-bold tracking-wider text-muted-foreground uppercase">
                                            Registro de Snapshot JSON
                                            (Histórico)
                                        </h3>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-7 gap-1 px-2 text-[10px] hover:bg-muted"
                                            onClick={() =>
                                                copyToClipboard(
                                                    JSON.stringify(
                                                        detailsCommission.user_commission_rule_applied,
                                                        null,
                                                        4,
                                                    ),
                                                )
                                            }
                                        >
                                            {copied ? (
                                                <>
                                                    <Check className="h-3 w-3 text-emerald-500" />
                                                    Copiado
                                                </>
                                            ) : (
                                                <>
                                                    <Copy className="h-3 w-3" />
                                                    Copiar JSON
                                                </>
                                            )}
                                        </Button>
                                    </div>
                                    <div className="relative rounded-md border bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100 dark:border-slate-800 dark:bg-slate-900/60">
                                        <pre className="max-h-[200px] scrollbar-thin scrollbar-thumb-muted-foreground/20 overflow-auto">
                                            <code>
                                                {JSON.stringify(
                                                    detailsCommission.user_commission_rule_applied,
                                                    null,
                                                    4,
                                                )}
                                            </code>
                                        </pre>
                                    </div>
                                    <p className="text-[10px] text-muted-foreground italic">
                                        * Este JSON es de solo lectura y
                                        contiene los valores exactos aplicados
                                        en la regla de comisión en la fecha de
                                        finalización.
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}
                </SheetContent>
            </Sheet>

            {/* Specimen View Sheet */}
            <SpecimenViewSheet
                specimenId={viewSpecimen?.id ?? null}
                specimen={viewSpecimen}
                open={isSpecimenViewOpen}
                onOpenChange={setIsSpecimenViewOpen}
                onEditClick={() => {
                    setIsSpecimenViewOpen(false);

                    if (viewSpecimen) {
                        window.open(
                            `/specimens?specimen=${viewSpecimen.sequence_code}&action=edit`,
                            '_blank',
                        );
                    }
                }}
            />

            <SpecimenCommissionsSheet
                open={isApprovalDialogOpen}
                onOpenChange={setIsApprovalDialogOpen}
                specimenIdOrCode={approvalSpecimenId}
                onSaved={() => {
                    router.reload({ only: PARTIAL_RELOAD_ONLY });
                    setSummaryRefreshTick((tick) => tick + 1);
                }}
                onApproved={() => {
                    router.reload({ only: PARTIAL_RELOAD_ONLY });
                    setSummaryRefreshTick((tick) => tick + 1);
                }}
            />

            {/* Single Commission Approval Prompt */}
            <AlertDialog
                open={commissionToApprove !== null}
                onOpenChange={(open) => {
                    if (!open && !isApprovingSingle) {
                        setCommissionToApprove(null);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Aprobar esta comisión?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se aprobará la comisión de{' '}
                            <strong className="text-foreground">
                                {commissionToApprove?.user?.name}
                            </strong>
                            {commissionToApprove?.specimen?.sequence_code
                                ? ` en la muestra ${commissionToApprove.specimen.sequence_code}`
                                : ''}{' '}
                            por{' '}
                            <strong className="font-mono text-foreground">
                                {formatCurrency(
                                    commissionToApprove?.calculated_comission_amount ||
                                        0,
                                )}
                            </strong>
                            .
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isApprovingSingle}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={isApprovingSingle}
                            className="bg-emerald-600 text-white hover:bg-emerald-700"
                            onClick={(e) => {
                                e.preventDefault();

                                if (!commissionToApprove) {
                                    return;
                                }

                                setIsApprovingSingle(true);
                                router.post(
                                    approveCommission.url(
                                        commissionToApprove.id,
                                    ),
                                    {},
                                    {
                                        preserveScroll: true,
                                        onSuccess: () => {
                                            toast.success(
                                                'Comisión aprobada con éxito.',
                                            );
                                            removeFromSelection(
                                                commissionToApprove.id,
                                            );
                                            setCommissionToApprove(null);
                                            setSummaryRefreshTick(
                                                (tick) => tick + 1,
                                            );
                                        },
                                        onError: () => {
                                            toast.error(
                                                'No se pudo aprobar la comisión.',
                                            );
                                        },
                                        onFinish: () => {
                                            setIsApprovingSingle(false);
                                        },
                                    },
                                );
                            }}
                        >
                            {isApprovingSingle
                                ? 'Aprobando...'
                                : 'Confirmar Aprobación'}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Bulk Approve Confirmation Dialog */}
            <AlertDialog
                open={isBulkApproveDialogOpen}
                onOpenChange={(open) => {
                    if (!isBulkApproving) {
                        setIsBulkApproveDialogOpen(open);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Aprobar {selectedCommissions.length}{' '}
                            {selectedCommissions.length === 1
                                ? 'comisión'
                                : 'comisiones'}
                            ?
                        </AlertDialogTitle>
                        <AlertDialogDescription asChild>
                            <div className="space-y-3 text-sm text-muted-foreground">
                                <p>
                                    Se aprobarán{' '}
                                    <strong className="text-foreground">
                                        {selectedCommissions.length}{' '}
                                        {selectedCommissions.length === 1
                                            ? 'comisión pendiente'
                                            : 'comisiones pendientes'}
                                    </strong>{' '}
                                    por un monto total de{' '}
                                    <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                                        {formatCurrency(selectedTotalAmount)}
                                    </strong>{' '}
                                    y quedarán listas para planilla.
                                </p>
                                {selectedCommissions.length > 0 && (
                                    <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-md border border-border bg-muted/40 p-2.5 text-xs">
                                        {selectedCommissions
                                            .slice(0, 6)
                                            .map((item) => (
                                                <div
                                                    key={item.id}
                                                    className="flex items-center justify-between gap-2 text-foreground"
                                                >
                                                    <div className="flex min-w-0 items-center gap-1.5">
                                                        <span className="truncate font-medium">
                                                            {item.user?.name ||
                                                                'Usuario'}
                                                        </span>
                                                        {item.specimen
                                                            ?.sequence_code && (
                                                            <span className="shrink-0 font-mono text-[10px] text-primary">
                                                                (
                                                                {
                                                                    item
                                                                        .specimen
                                                                        .sequence_code
                                                                }
                                                                )
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className="shrink-0 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                                        {formatCurrency(
                                                            item.calculated_comission_amount,
                                                        )}
                                                    </span>
                                                </div>
                                            ))}
                                        {selectedCommissions.length > 6 && (
                                            <p className="pt-1 text-center font-medium text-muted-foreground">
                                                y{' '}
                                                {selectedCommissions.length - 6}{' '}
                                                {selectedCommissions.length -
                                                    6 ===
                                                1
                                                    ? 'comisión más'
                                                    : 'comisiones más'}
                                                ...
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isBulkApproving}>
                            Cancelar
                        </AlertDialogCancel>
                        <AlertDialogAction
                            disabled={
                                isBulkApproving ||
                                selectedCommissions.length === 0
                            }
                            className="bg-emerald-600 text-white hover:bg-emerald-700"
                            onClick={(e) => {
                                e.preventDefault();
                                confirmBulkApprove();
                            }}
                        >
                            {isBulkApproving && <Spinner className="mr-2" />}
                            {isBulkApproving
                                ? 'Aprobando...'
                                : `Confirmar Aprobación (${selectedCommissions.length})`}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
