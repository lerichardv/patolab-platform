import { Head, router, usePage, Deferred } from '@inertiajs/react';
import axios from 'axios';
import {
    Plus,
    Microscope,
    Trash2,
    Tag,
    CalendarClock,
    FileText,
    UserPlus,
    ChevronDown,
    Layers,
    Check,
    Filter,
    Search,
    Ban,
    RotateCw,
    ArrowUp,
    ArrowDown,
    X,
    CheckCircle2,
} from 'lucide-react';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { toast } from 'sonner';
import {
    destroy as destroySpecimen,
    loadMore as loadMoreSpecimens,
} from '@/actions/App/Http/Controllers/SpecimenController';
import CancelSpecimenDialog from '@/components/cancel-specimen-dialog';
import { CommissionApprovalDialog } from '@/components/commissions/commission-approval-dialog';
import {
    DateRangePicker,
    setCookie,
    getLast2WeeksRange,
} from '@/components/date-range-picker';
import InvoicePreviewDialog from '@/components/invoice-preview-dialog';
import SelectSpecimenGroupDialog from '@/components/select-specimen-group-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
    DropdownMenuTrigger,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubTrigger,
    DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useIsMobile } from '@/hooks/use-mobile';
import { usePersistedSpecimenSelection } from '@/hooks/use-persisted-specimen-selection';
import { cn, matchesSearch } from '@/lib/utils';
import {
    getSpecimenDueDate,
    getSpecimenDueDateInfo,
} from '@/services/specimen-delivery-date';
import InvoiceSheet from '../invoices/invoice-sheet';
import { KanbanBoard } from './kanban/kanban-board';
import KanbanBoardSkeleton from './kanban/kanban-board-skeleton';
import SendReportSheet from './send-report/send-report-sheet';
import SpecimenBulkCollaboratorSheet from './specimen-bulk-collaborator-sheet';
import SpecimenBulkPathologistSheet from './specimen-bulk-pathologist-sheet';
import SpecimenCollaboratorSheet from './specimen-collaborator-sheet';
import SpecimenGroupSheet from './specimen-group-sheet';
import SpecimenPathologistSheet from './specimen-pathologist-sheet';
import SpecimenSheet from './specimen-sheet';
import SpecimenViewSheet from './specimen-view-sheet';

export interface Specimen {
    id: number;
    priority_id: number;
    sample_collection_date?: string;
    sample_collection_date_na?: boolean;
    specimen_type?: number;
    specimen_type_examination?: number;
    customer_relation: any;
    type: any;
    examination: any;
    examinations?: any[];
    category: any;
    referrer_relation: any;
    anatomic_site: string;
    diagnosis: string | null;
    clinical_notes: string | null;
    status: string;
    status_color?: string;
    sequence_code?: string;
    created_at: string;
    invoice_relation?: any;
    users?: any[];
    collaborators?: any[];
    group?: any;
    group_id?: any;
    is_group?: any;
    is_manual_delivery_date_enabled?: boolean;
    delivery_date_unit?: 'minutes' | 'hours' | 'days' | 'weeks' | null;
    delivery_date_quantity?: number | null;
    is_manual_delivery_date_intern_enabled?: boolean;
    delivery_date_intern_unit?: 'minutes' | 'hours' | 'days' | 'weeks' | null;
    delivery_date_intern_quantity?: number | null;
    is_exact_search_match?: boolean;
    exact_match_bypassed_filters?: boolean;
}

export interface PriorityPagination {
    current_page: number;
    per_page: number;
    total: number;
    has_more: boolean;
    next_page: number | null;
}

export interface Priority {
    id: number;
    name: string;
    color: string;
    order?: number;
    specimens: Specimen[];
    pagination?: PriorityPagination;
}

interface Props {
    priorities?: Priority[];
    availableGroups?: Array<{ id: number; name: string }>;
    specimenTypes: any[];
    examinations: any[];
    pathologists?: any[];
    usersList?: any[];
    banks?: any[];
    categories?: any[];
    referrers?: any[];
    referrerTypes?: any[];
    locations?: any[];
    sequences?: any[];
    activeLocationId?: number | null;
    products?: any[];
    filters: {
        status?: string[];
        specimen_type_id?: string | string[];
        examination_id?: string | string[];
        date_from?: string;
        date_to?: string;
        search?: string | null;
        group_id?: string;
        expired_only?: boolean;
        sort_order?: 'asc' | 'desc';
    };
}

export const getDueDate = (specimen: Specimen): Date => {
    return getSpecimenDueDate(specimen);
};

export const getDueDateInfo = (specimen: Specimen) => {
    return getSpecimenDueDateInfo(specimen);
};

const ALL_STATUSES = [
    { value: 'received', label: 'Recibida' },
    { value: 'macroscopic_review', label: 'Rev. Macroscópica' },
    { value: 'processing', label: 'En Proceso' },
    { value: 'microscopic_review', label: 'Rev. Microscópica' },
    { value: 'finalized', label: 'Finalizada' },
    { value: 'delivered', label: 'Entregada' },
    { value: 'cancelled', label: 'Cancelada' },
];

export const deduplicateSpecimens = (
    prioritiesList: Priority[],
): Priority[] => {
    const seenIds = new Set<number>();

    return prioritiesList.map((priority) => {
        const uniqueSpecimens = (priority.specimens || []).filter(
            (specimen) => {
                if (seenIds.has(specimen.id)) {
                    return false;
                }

                seenIds.add(specimen.id);

                return true;
            },
        );

        return {
            ...priority,
            specimens: uniqueSpecimens,
        };
    });
};

export default function SpecimensIndex({
    priorities: initialPriorities,
    availableGroups: initialAvailableGroups = [],
    specimenTypes,
    examinations,
    categories,
    referrers,
    referrerTypes,
    locations,
    sequences,
    activeLocationId,
    products,
    pathologists = [],
    usersList = [],
    banks = [],
    filters,
}: Props) {
    const { props } = usePage() as any;
    const auth = props.auth || {};
    const flash = props.flash || {};
    const isMobile = useIsMobile();
    const isAdmin = auth.user?.role?.slug === 'admin';
    const canManageStatus = Boolean(
        isAdmin ||
        auth.permissions?.includes('specimens.manage_status') ||
        auth.permissions?.includes('specimens.manage_finalized_status'),
    );
    const canManageFinalizedStatus = Boolean(
        isAdmin ||
        auth.permissions?.includes('specimens.manage_finalized_status'),
    );

    const [priorities, setPriorities] = useState<Priority[]>(() =>
        deduplicateSpecimens(initialPriorities || []),
    );
    const [loadingMoreByPriority, setLoadingMoreByPriority] = useState<
        Record<number, boolean>
    >({});
    const loadingMoreIdsRef = useRef<Set<number>>(new Set());
    const [isReloading, setIsReloading] = useState(false);
    const lastReloadTimeRef = useRef<number>(Date.now());

    const handleReload = useCallback(() => {
        setIsReloading(true);
        lastReloadTimeRef.current = Date.now();
        router.reload({
            only: ['priorities', 'availableGroups'],
            onFinish: () => setIsReloading(false),
        });
    }, []);
    const [isSheetOpen, setIsSheetOpen] = useState(false);
    const [isGroupSheetOpen, setIsGroupSheetOpen] = useState(false);
    const [selectedGroup, setSelectedGroup] = useState<any | null>(null);
    const [isSelectGroupDialogOpen, setIsSelectGroupDialogOpen] =
        useState(false);
    const [selectedSpecimen, setSelectedSpecimen] = useState<Specimen | null>(
        null,
    );
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [specimenToDelete, setSpecimenToDelete] = useState<Specimen | null>(
        null,
    );
    const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
    const [specimenToCancel, setSpecimenToCancel] = useState<Specimen | null>(
        null,
    );

    const getSpecimensInGroupToCancel = () => {
        if (!specimenToCancel || !specimenToCancel.group_id) {
            return [];
        }

        const list: Specimen[] = [];
        const seenIds = new Set<number>();

        priorities.forEach((priority) => {
            priority.specimens?.forEach((specimen) => {
                if (
                    specimen.group_id === specimenToCancel.group_id &&
                    !seenIds.has(specimen.id)
                ) {
                    list.push(specimen);
                    seenIds.add(specimen.id);
                }
            });
        });

        return list;
    };

    const specimensInGroupToCancel = getSpecimensInGroupToCancel();

    const [isAssignSheetOpen, setIsAssignSheetOpen] = useState(false);
    const [selectedSpecimenForAssign, setSelectedSpecimenForAssign] =
        useState<Specimen | null>(null);

    const [isCollaboratorSheetOpen, setIsCollaboratorSheetOpen] =
        useState(false);
    const [
        selectedSpecimenForCollaborator,
        setSelectedSpecimenForCollaborator,
    ] = useState<Specimen | null>(null);

    const [selectedSpecimenForView, setSelectedSpecimenForView] =
        useState<Specimen | null>(null);
    const [isViewSheetOpen, setIsViewSheetOpen] = useState(false);

    const [selectedSpecimenForSendReport, setSelectedSpecimenForSendReport] =
        useState<Specimen | null>(null);
    const [isSendReportSheetOpen, setIsSendReportSheetOpen] = useState(false);

    const [invoiceUrl, setInvoiceUrl] = useState<string | null>(null);
    const [paymentInvoiceUrl, setPaymentInvoiceUrl] = useState<string | null>(
        null,
    );
    const [showInvoiceModal, setShowInvoiceModal] = useState(false);

    const {
        isSelectionMode,
        selectedIds,
        selectedSpecimens,
        offScreenSelectedCount,
        setSelectionMode: setIsSelectionMode,
        toggleSelectionMode,
        toggleSpecimen,
        removeSelectedSpecimen,
        toggleSelectVisible,
        clearSelection,
    } = usePersistedSpecimenSelection(auth.user?.id, priorities);
    const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
    const [isBulkAssignSheetOpen, setIsBulkAssignSheetOpen] = useState(false);
    const [isBulkCollaboratorSheetOpen, setIsBulkCollaboratorSheetOpen] =
        useState(false);

    const [selectedInvoice, setSelectedInvoice] = useState<any | null>(null);
    const [isInvoiceSheetOpen, setIsInvoiceSheetOpen] = useState(false);

    const [selectedStatuses, setSelectedStatuses] = useState<string[]>(
        () =>
            filters.status || [
                'received',
                'macroscopic_review',
                'processing',
                'microscopic_review',
            ],
    );

    const [dateRange, setDateRange] = useState<{ from: string; to: string }>(
        () => ({
            from: filters.date_from || '',
            to: filters.date_to || '',
        }),
    );

    const [selectedGroupId, setSelectedGroupId] = useState<string>(
        () => filters.group_id || 'all',
    );
    const [isGroupFilterOpen, setIsGroupFilterOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState(() => {
        if (typeof window !== 'undefined') {
            const urlParams = new URLSearchParams(window.location.search);

            return urlParams.get('search') || filters.search || '';
        }

        return filters.search || '';
    });

    const [showExpiredOnly, setShowExpiredOnly] = useState<boolean>(() =>
        Boolean(filters.expired_only),
    );
    const [dueDateSortOrder, setDueDateSortOrder] = useState<'asc' | 'desc'>(
        () => (filters.sort_order === 'asc' ? 'asc' : 'desc'),
    );

    const parseInitialIds = (rawFilter: any, allItems: any[]): string[] => {
        if (
            rawFilter === 'none' ||
            (Array.isArray(rawFilter) && rawFilter.length === 0)
        ) {
            return [];
        }

        if (
            rawFilter === undefined ||
            rawFilter === null ||
            rawFilter === 'all'
        ) {
            return allItems.map((item) => item.id.toString());
        }

        if (Array.isArray(rawFilter)) {
            return rawFilter.map((id) => id.toString());
        }

        return [rawFilter.toString()];
    };

    const [selectedSpecimenTypeIds, setSelectedSpecimenTypeIds] = useState<
        string[]
    >(() => parseInitialIds(filters.specimen_type_id, specimenTypes));

    const [selectedExaminationIds, setSelectedExaminationIds] = useState<
        string[]
    >(() => parseInitialIds(filters.examination_id, examinations));

    const getSpecimenTypeId = (exam: any): string | null => {
        const typeId =
            exam.specimen_type || exam.specimen_type_id || exam.type?.id;

        return typeId ? typeId.toString() : null;
    };

    const filteredExaminationsForDropdown =
        selectedSpecimenTypeIds.length === specimenTypes.length
            ? examinations
            : examinations.filter((exam) => {
                  const typeId = getSpecimenTypeId(exam);

                  return typeId && selectedSpecimenTypeIds.includes(typeId);
              });

    const buildServerParams = useCallback(
        (overrides: Record<string, any> = {}) => {
            const typeParam =
                selectedSpecimenTypeIds.length === specimenTypes.length
                    ? 'all'
                    : selectedSpecimenTypeIds.length === 0
                      ? 'none'
                      : selectedSpecimenTypeIds;

            const examParam =
                selectedExaminationIds.length === examinations.length
                    ? 'all'
                    : selectedExaminationIds.length === 0
                      ? 'none'
                      : selectedExaminationIds;

            const trimmedSearch = searchQuery.trim();
            const searchParam =
                trimmedSearch.length >= 4 ? trimmedSearch : undefined;

            const baseParams: Record<string, any> = {
                status: selectedStatuses,
                specimen_type_id: typeParam,
                examination_id: examParam,
                date_from: dateRange.from,
                date_to: dateRange.to,
                group_id: selectedGroupId,
                expired_only: showExpiredOnly ? 1 : 0,
                sort_order: dueDateSortOrder,
                ...(searchParam ? { search: searchParam } : {}),
            };

            const merged = { ...baseParams, ...overrides };

            if (merged.search === undefined || merged.search === '') {
                delete merged.search;
            }

            return merged;
        },
        [
            selectedSpecimenTypeIds,
            specimenTypes.length,
            selectedExaminationIds,
            examinations.length,
            searchQuery,
            selectedStatuses,
            dateRange.from,
            dateRange.to,
            selectedGroupId,
            showExpiredOnly,
            dueDateSortOrder,
        ],
    );

    const applyServerFilters = useCallback(
        (overrides: Record<string, any> = {}) => {
            router.get('/specimens', buildServerParams(overrides), {
                preserveState: true,
                replace: true,
                only: ['priorities', 'availableGroups', 'filters'],
            });
        },
        [buildServerParams],
    );

    const applyServerFiltersRef = useRef(applyServerFilters);
    useEffect(() => {
        applyServerFiltersRef.current = applyServerFilters;
    }, [applyServerFilters]);

    const activeServerSearchRef = useRef<string>(
        filters.search && filters.search.trim().length >= 4
            ? filters.search.trim()
            : '',
    );

    const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const flushSearchNow = useCallback((value: string) => {
        if (searchTimeoutRef.current) {
            clearTimeout(searchTimeoutRef.current);
            searchTimeoutRef.current = null;
        }

        const trimmed = value.trim();

        if (trimmed.length >= 4) {
            if (trimmed !== activeServerSearchRef.current) {
                activeServerSearchRef.current = trimmed;
                applyServerFiltersRef.current({ search: trimmed });
            }
        } else if (activeServerSearchRef.current !== '') {
            activeServerSearchRef.current = '';
            applyServerFiltersRef.current({ search: undefined });
        }
    }, []);

    useEffect(() => {
        const trimmed = searchQuery.trim();

        if (trimmed.length >= 4) {
            if (trimmed !== activeServerSearchRef.current) {
                if (searchTimeoutRef.current) {
                    clearTimeout(searchTimeoutRef.current);
                }

                searchTimeoutRef.current = setTimeout(() => {
                    activeServerSearchRef.current = trimmed;
                    applyServerFiltersRef.current({ search: trimmed });
                }, 350);
            }
        } else {
            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
                searchTimeoutRef.current = null;
            }

            if (activeServerSearchRef.current !== '') {
                activeServerSearchRef.current = '';
                applyServerFiltersRef.current({ search: undefined });
            }
        }

        return () => {
            if (searchTimeoutRef.current) {
                clearTimeout(searchTimeoutRef.current);
                searchTimeoutRef.current = null;
            }
        };
    }, [searchQuery]);

    const handleLoadMore = useCallback(
        async (priorityId: number) => {
            const targetPriority = priorities.find((p) => p.id === priorityId);
            const pagination = targetPriority?.pagination;

            if (
                !pagination?.has_more ||
                !pagination.next_page ||
                loadingMoreIdsRef.current.has(priorityId)
            ) {
                return;
            }

            loadingMoreIdsRef.current.add(priorityId);
            setLoadingMoreByPriority((prev) => ({
                ...prev,
                [priorityId]: true,
            }));

            try {
                const response = await axios.get(loadMoreSpecimens.url(), {
                    params: {
                        ...buildServerParams(),
                        priority_id: priorityId,
                        page: pagination.next_page,
                        per_page: pagination.per_page || 25,
                    },
                });

                const incomingSpecimens: Specimen[] =
                    response.data?.specimens || [];
                const nextPagination = response.data?.pagination;

                setPriorities((prev) => {
                    const seenIds = new Set<number>();
                    prev.forEach((p) => {
                        if (p.id !== priorityId) {
                            (p.specimens || []).forEach((s) =>
                                seenIds.add(s.id),
                            );
                        }
                    });

                    return prev.map((p) => {
                        if (p.id !== priorityId) {
                            return p;
                        }

                        const existingIds = new Set(
                            (p.specimens || []).map((s) => s.id),
                        );
                        const appended = incomingSpecimens.filter(
                            (s) => !existingIds.has(s.id) && !seenIds.has(s.id),
                        );

                        return {
                            ...p,
                            specimens: [...(p.specimens || []), ...appended],
                            pagination: nextPagination || p.pagination,
                        };
                    });
                });
            } catch (error) {
                console.error('Error loading more specimens:', error);
                toast.error('Error al cargar más muestras');
            } finally {
                loadingMoreIdsRef.current.delete(priorityId);
                setLoadingMoreByPriority((prev) => ({
                    ...prev,
                    [priorityId]: false,
                }));
            }
        },
        [priorities, buildServerParams],
    );

    const handleSpecimenTypeSelectionChange = (nextTypeIds: string[]) => {
        setSelectedSpecimenTypeIds(nextTypeIds);

        let nextExamIds: string[];

        if (nextTypeIds.length === specimenTypes.length) {
            nextExamIds = examinations.map((e) => e.id.toString());
        } else if (nextTypeIds.length === 0) {
            nextExamIds = [];
        } else {
            const addedTypeIds = nextTypeIds.filter(
                (id) => !selectedSpecimenTypeIds.includes(id),
            );

            const validExamsForNextTypes = examinations.filter((exam) => {
                const typeId = getSpecimenTypeId(exam);

                return typeId && nextTypeIds.includes(typeId);
            });
            const validExamIdsForNextTypes = validExamsForNextTypes.map((e) =>
                e.id.toString(),
            );

            let updatedExamIds = selectedExaminationIds.filter((id) =>
                validExamIdsForNextTypes.includes(id),
            );

            if (addedTypeIds.length > 0) {
                const addedExamIds = examinations
                    .filter((exam) => {
                        const typeId = getSpecimenTypeId(exam);

                        return typeId && addedTypeIds.includes(typeId);
                    })
                    .map((e) => e.id.toString());

                updatedExamIds = Array.from(
                    new Set([...updatedExamIds, ...addedExamIds]),
                );
            }

            nextExamIds = updatedExamIds;
        }

        setSelectedExaminationIds(nextExamIds);

        const typeParam =
            nextTypeIds.length === specimenTypes.length
                ? 'all'
                : nextTypeIds.length === 0
                  ? 'none'
                  : nextTypeIds;

        const examParam =
            nextExamIds.length === examinations.length
                ? 'all'
                : nextExamIds.length === 0
                  ? 'none'
                  : nextExamIds;

        applyServerFilters({
            specimen_type_id: typeParam,
            examination_id: examParam,
        });
    };

    const handleExaminationSelectionChange = (nextExamIds: string[]) => {
        setSelectedExaminationIds(nextExamIds);

        const examParam =
            nextExamIds.length === examinations.length
                ? 'all'
                : nextExamIds.length === 0
                  ? 'none'
                  : nextExamIds;

        applyServerFilters({
            examination_id: examParam,
        });
    };

    const availableGroups = useMemo(() => {
        return (initialAvailableGroups || []).map((g) => ({
            id: g.id.toString(),
            name: g.name,
        }));
    }, [initialAvailableGroups]);

    useEffect(() => {
        if (
            selectedGroupId !== 'all' &&
            availableGroups.length > 0 &&
            !availableGroups.some((g) => g.id === selectedGroupId)
        ) {
            setSelectedGroupId('all');
        }
    }, [availableGroups, selectedGroupId]);

    const visibleSpecimens = useMemo(
        () => priorities.flatMap((p) => p.specimens || []),
        [priorities],
    );

    const visibleSpecimenIds = useMemo(
        () => visibleSpecimens.map((s) => s.id),
        [visibleSpecimens],
    );

    const isAllVisibleSelected =
        visibleSpecimenIds.length > 0 &&
        visibleSpecimenIds.every((id) => selectedIds.includes(id));

    const handleSelectAllVisible = () => {
        toggleSelectVisible(visibleSpecimens);
    };

    useEffect(() => {
        if (initialPriorities) {
            setPriorities(deduplicateSpecimens(initialPriorities));
        }
    }, [initialPriorities]);

    // Cross-tab auto-refresh when specimens are finalized or updated in other tabs (e.g., report editor)
    useEffect(() => {
        const handleStorage = (e: StorageEvent) => {
            if (e.key === 'patolab_specimens_updated_at') {
                handleReload();
            }
        };

        window.addEventListener('storage', handleStorage);

        return () => {
            window.removeEventListener('storage', handleStorage);
        };
    }, [handleReload]);

    // Auto-refresh when returning to this tab (debounced by 3 seconds)
    useEffect(() => {
        const handleAutoRefresh = () => {
            const now = Date.now();

            if (now - lastReloadTimeRef.current > 3000) {
                handleReload();
            }
        };

        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                handleAutoRefresh();
            }
        };

        window.addEventListener('focus', handleAutoRefresh);
        document.addEventListener('visibilitychange', onVisibilityChange);

        return () => {
            window.removeEventListener('focus', handleAutoRefresh);
            document.removeEventListener(
                'visibilitychange',
                onVisibilityChange,
            );
        };
    }, [handleReload]);

    // Force reload on browser back/forward history traversal (popstate & bfcache pageshow)
    useEffect(() => {
        const handlePopState = () => {
            handleReload();
        };

        const handlePageShow = (e: PageTransitionEvent) => {
            if (e.persisted) {
                handleReload();
            }
        };

        window.addEventListener('popstate', handlePopState);
        window.addEventListener('pageshow', handlePageShow);

        return () => {
            window.removeEventListener('popstate', handlePopState);
            window.removeEventListener('pageshow', handlePageShow);
        };
    }, [handleReload]);

    useEffect(() => {
        if (filters.status) {
            setSelectedStatuses(filters.status);
        }

        if (filters.date_from !== undefined || filters.date_to !== undefined) {
            setDateRange({
                from: filters.date_from || '',
                to: filters.date_to || '',
            });
        }

        if (filters.specimen_type_id !== undefined) {
            setSelectedSpecimenTypeIds(
                parseInitialIds(filters.specimen_type_id, specimenTypes),
            );
        }

        if (filters.examination_id !== undefined) {
            setSelectedExaminationIds(
                parseInitialIds(filters.examination_id, examinations),
            );
        }

        if (filters.group_id !== undefined) {
            setSelectedGroupId(filters.group_id || 'all');
        }

        if (filters.expired_only !== undefined) {
            setShowExpiredOnly(Boolean(filters.expired_only));
        }

        if (filters.sort_order !== undefined) {
            setDueDateSortOrder(filters.sort_order === 'asc' ? 'asc' : 'desc');
        }

        const serverSearch = (filters.search || '').trim();
        activeServerSearchRef.current =
            serverSearch.length >= 4 ? serverSearch : '';
    }, [filters, specimenTypes, examinations]);

    const findSpecimenById = (id: number): Specimen | null => {
        for (const p of priorities) {
            const found = p.specimens.find((s) => s.id === id);

            if (found) {
                return found;
            }
        }

        return null;
    };

    const toggleSelectSpecimen = (id: number) => {
        toggleSpecimen(id);
    };

    const exactMatchSpecimen = useMemo(() => {
        if (
            searchQuery.trim().length < 4 ||
            (filters.search || '').trim().length < 4
        ) {
            return null;
        }

        for (const p of priorities) {
            const found = (p.specimens || []).find(
                (s) => s.is_exact_search_match,
            );

            if (found) {
                return found;
            }
        }

        return null;
    }, [priorities, searchQuery, filters.search]);

    const hasOnlyTerminalSelected =
        selectedSpecimens.length > 0 &&
        selectedSpecimens.every((s) =>
            ['finalized', 'delivered', 'cancelled'].includes(s.status),
        );
    const canBulkChangeStatus =
        canManageFinalizedStatus ||
        (canManageStatus && !hasOnlyTerminalSelected);

    const [commissionApprovalSpecimenId, setCommissionApprovalSpecimenId] =
        useState<number | null>(null);

    const handleBulkChangeStatus = (status: string) => {
        if (status === 'finalized' && selectedIds.length === 1) {
            setCommissionApprovalSpecimenId(selectedIds[0]);

            return;
        }

        router.post(
            '/specimens/bulk-action',
            {
                ids: selectedIds,
                action: 'change_status',
                value: status,
            },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: () => {
                    toast.success('Estados de muestras actualizados');
                    clearSelection(true);
                    handleReload();
                },
                onError: (errors: any) => {
                    toast.error(
                        errors?.commissions ||
                            errors?.status ||
                            errors?.error ||
                            'Error al actualizar los estados (verifique comisiones aprobadas si intenta finalizar).',
                    );
                },
            },
        );
    };

    const handleBulkChangePriority = (priorityId: number) => {
        router.post(
            '/specimens/bulk-action',
            {
                ids: selectedIds,
                action: 'change_priority',
                value: priorityId,
            },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: () => {
                    toast.success('Prioridades de muestras actualizadas');
                    clearSelection(true);
                    handleReload();
                },
                onError: () => {
                    toast.error('Error al actualizar las prioridades');
                },
            },
        );
    };

    const handleCancelClick = (specimen: Specimen) => {
        setSpecimenToCancel(specimen);
        setIsCancelDialogOpen(true);
    };

    const handleCloseCancelDialog = () => {
        setIsCancelDialogOpen(false);
        setSpecimenToCancel(null);
    };

    const confirmBulkDelete = () => {
        router.post(
            '/specimens/bulk-action',
            {
                ids: selectedIds,
                action: 'delete',
            },
            {
                preserveScroll: true,
                preserveState: true,
                onSuccess: () => {
                    toast.success('Muestras desactivadas con éxito');
                    clearSelection(true);
                    setIsBulkDeleteDialogOpen(false);
                    handleReload();
                },
                onError: () => {
                    toast.error('Error al desactivar las muestras');
                },
            },
        );
    };

    const handleAssignClick = (specimen: Specimen) => {
        setSelectedSpecimenForAssign(specimen);
        setIsAssignSheetOpen(true);
    };

    const handleCollaboratorClick = (specimen: Specimen) => {
        setSelectedSpecimenForCollaborator(specimen);
        setIsCollaboratorSheetOpen(true);
    };

    const handleSendReportClick = (specimen: Specimen) => {
        setSelectedSpecimenForSendReport(specimen);
        setIsSendReportSheetOpen(true);
    };

    const activeAssignSpecimen = selectedSpecimenForAssign
        ? findSpecimenById(selectedSpecimenForAssign.id)
        : null;

    const activeCollaboratorSpecimen = selectedSpecimenForCollaborator
        ? findSpecimenById(selectedSpecimenForCollaborator.id)
        : null;

    useEffect(() => {
        if (flash.new_invoice_url) {
            setInvoiceUrl(flash.new_invoice_url);

            if (flash.new_payment_invoice_url) {
                setPaymentInvoiceUrl(flash.new_payment_invoice_url);
            } else {
                setPaymentInvoiceUrl(null);
            }

            setShowInvoiceModal(true);
        }
    }, [
        flash.new_invoice_url,
        flash.new_payment_invoice_url,
        flash.new_specimen_id,
    ]);

    useEffect(() => {
        if (flash.new_specimen_id) {
            const specId = parseInt(flash.new_specimen_id);
            const found = findSpecimenById(specId);

            if (found) {
                setIsSheetOpen(false);
                setSelectedSpecimen(null);

                setSelectedSpecimenForView(found);
                setIsViewSheetOpen(true);
            }
        }
    }, [flash.new_specimen_id, priorities]);

    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const specimenParam = urlParams.get('specimen');
        const action = urlParams.get('action');

        if (
            specimenParam &&
            (action === 'view' || action === 'edit') &&
            priorities.length > 0
        ) {
            let found: Specimen | null = null;

            for (const p of priorities) {
                const spec = p.specimens.find((s) => {
                    // Match by sequence_code (case insensitive)
                    if (
                        s.sequence_code?.toLowerCase() ===
                        specimenParam.toLowerCase()
                    ) {
                        return true;
                    }

                    // Fallback to match by numeric id
                    const parsedId = parseInt(specimenParam);

                    if (!isNaN(parsedId) && s.id === parsedId) {
                        return true;
                    }

                    return false;
                });

                if (spec) {
                    found = spec;
                    break;
                }
            }

            if (found) {
                if (action === 'view') {
                    setIsSheetOpen(false);
                    setSelectedSpecimen(null);
                    setSelectedSpecimenForView(found);
                    setIsViewSheetOpen(true);
                } else if (action === 'edit') {
                    setIsViewSheetOpen(false);
                    setSelectedSpecimenForView(null);
                    setSelectedSpecimen(found);
                    setIsSheetOpen(true);
                }

                // Clean the query parameters from URL to avoid re-triggering on fresh re-renders/navs
                const newUrl = window.location.pathname;
                window.history.replaceState({}, '', newUrl);
            } else if (action === 'view' && specimenParam) {
                // Fallback: If not in current priority subset, fetch directly and open view sheet
                fetch(`/specimens/${encodeURIComponent(specimenParam)}`, {
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                })
                    .then((res) => (res.ok ? res.json() : null))
                    .then((fetched) => {
                        if (fetched) {
                            setIsSheetOpen(false);
                            setSelectedSpecimen(null);
                            setSelectedSpecimenForView(fetched);
                            setIsViewSheetOpen(true);
                            window.history.replaceState(
                                {},
                                '',
                                window.location.pathname,
                            );
                        }
                    })
                    .catch(() => {});
            }
        }
    }, [priorities]);

    const handleCreate = () => {
        setSelectedSpecimen(null);
        setIsSheetOpen(true);
    };

    const handleEdit = (specimen: Specimen) => {
        setSelectedSpecimen(specimen);
        setIsSheetOpen(true);
    };

    const handleView = (specimen: Specimen) => {
        setSelectedSpecimenForView(specimen);
        setIsViewSheetOpen(true);
    };

    const handleEditFromView = () => {
        if (selectedSpecimenForView) {
            setSelectedSpecimen(selectedSpecimenForView);
            setIsViewSheetOpen(false);
            setIsSheetOpen(true);
        }
    };

    const handleLoadGroupAndOpenSheet = async (groupId: number) => {
        const toastId = toast.loading('Cargando detalles del grupo...');

        try {
            const response = await axios.get(
                `/specimen-groups/${groupId}/details`,
            );

            if (response.data?.can_add_specimens === false) {
                toast.error(
                    'Este crédito ya cuenta con número de factura asignado (#factura). No se pueden agregar más muestras.',
                    {
                        id: toastId,
                    },
                );

                return;
            }

            setSelectedGroup(response.data);
            setIsGroupSheetOpen(true);
            toast.dismiss(toastId);
        } catch (error) {
            console.error('Error loading group details:', error);
            toast.error('Error al cargar los detalles del grupo', {
                id: toastId,
            });
        }
    };

    const handleDeleteClick = (specimen: Specimen) => {
        setSpecimenToDelete(specimen);
        setIsDeleteDialogOpen(true);
    };

    const confirmDelete = () => {
        if (specimenToDelete) {
            router.delete(destroySpecimen(specimenToDelete.id).url, {
                preserveScroll: true,
                onSuccess: () => {
                    toast.success('Muestra eliminada correctamente');
                    removeSelectedSpecimen(specimenToDelete.id);
                    setIsDeleteDialogOpen(false);
                    handleReload();
                },
            });
        }
    };

    return (
        <>
            <Head title="Gestión de Muestras" />
            <div className="flex h-full flex-1 flex-col gap-4 p-4">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <Microscope className="h-6 w-6 text-primary" />
                            <h1 className="text-2xl font-bold tracking-tight">
                                Muestras
                            </h1>
                        </div>
                    </div>
                    <div className="flex w-full flex-col items-center justify-end gap-2 md:w-auto md:flex-row">
                        {/* Filtro de Estado (Combobox Múltiple) */}
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button
                                    variant="outline"
                                    className="h-10 gap-2 border bg-card transition-colors hover:bg-accent/50"
                                >
                                    <Filter className="h-4 w-4 text-muted-foreground" />
                                    <span>
                                        Estados ({selectedStatuses.length})
                                    </span>
                                    <ChevronDown className="h-4 w-4 opacity-50" />
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-56 p-2" align="end">
                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between border-b px-2 py-1 pb-1.5 text-xs text-muted-foreground">
                                        <span>Filtrar por estado</span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const userId =
                                                    props.auth?.user?.id;
                                                let nextStatuses: string[] = [];

                                                if (
                                                    selectedStatuses.length !==
                                                    ALL_STATUSES.length
                                                ) {
                                                    nextStatuses =
                                                        ALL_STATUSES.map(
                                                            (s) => s.value,
                                                        );
                                                }

                                                setSelectedStatuses(
                                                    nextStatuses,
                                                );

                                                if (userId) {
                                                    setCookie(
                                                        `status_filter_specimens_user_${userId}`,
                                                        JSON.stringify(
                                                            nextStatuses,
                                                        ),
                                                    );
                                                }

                                                applyServerFilters({
                                                    status: nextStatuses,
                                                });
                                            }}
                                            className="cursor-pointer font-medium transition-colors hover:text-primary"
                                        >
                                            {selectedStatuses.length ===
                                            ALL_STATUSES.length
                                                ? 'Ninguno'
                                                : 'Todos'}
                                        </button>
                                    </div>
                                    <div className="max-h-60 space-y-1 overflow-y-auto pt-1">
                                        {ALL_STATUSES.map((status) => {
                                            const isChecked =
                                                selectedStatuses.includes(
                                                    status.value,
                                                );

                                            return (
                                                <div
                                                    key={status.value}
                                                    className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none hover:bg-accent hover:text-accent-foreground"
                                                    onClick={() => {
                                                        const userId =
                                                            props.auth?.user
                                                                ?.id;
                                                        const nextStatuses =
                                                            selectedStatuses.includes(
                                                                status.value,
                                                            )
                                                                ? selectedStatuses.filter(
                                                                      (s) =>
                                                                          s !==
                                                                          status.value,
                                                                  )
                                                                : [
                                                                      ...selectedStatuses,
                                                                      status.value,
                                                                  ];
                                                        setSelectedStatuses(
                                                            nextStatuses,
                                                        );

                                                        if (userId) {
                                                            setCookie(
                                                                `status_filter_specimens_user_${userId}`,
                                                                JSON.stringify(
                                                                    nextStatuses,
                                                                ),
                                                            );
                                                        }

                                                        applyServerFilters({
                                                            status: nextStatuses,
                                                        });
                                                    }}
                                                >
                                                    <Checkbox
                                                        checked={isChecked}
                                                        className="pointer-events-none"
                                                        onCheckedChange={() => {}}
                                                    />
                                                    <span>{status.label}</span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </PopoverContent>
                        </Popover>

                        {/* Filtro de Grupo (Combobox con Búsqueda) */}
                        <Popover
                            open={isGroupFilterOpen}
                            onOpenChange={setIsGroupFilterOpen}
                        >
                            <PopoverTrigger asChild>
                                <Button
                                    variant="outline"
                                    role="combobox"
                                    aria-expanded={isGroupFilterOpen}
                                    className="h-10 w-full justify-between gap-2 border bg-card transition-colors hover:bg-accent/50 md:w-[200px]"
                                >
                                    <div className="flex items-center gap-2 truncate">
                                        <Layers className="h-4 w-4 shrink-0 text-muted-foreground" />
                                        <span className="truncate">
                                            {selectedGroupId === 'all'
                                                ? 'Todos los grupos'
                                                : (() => {
                                                      const g =
                                                          availableGroups.find(
                                                              (g) =>
                                                                  g.id ===
                                                                  selectedGroupId,
                                                          );

                                                      return g
                                                          ? `${g.name} (#${g.id})`
                                                          : 'Grupo seleccionado';
                                                  })()}
                                        </span>
                                    </div>
                                    <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent
                                className="w-[200px] p-0"
                                align="end"
                            >
                                <Command
                                    filter={(value, search) =>
                                        matchesSearch(value, search) ? 1 : 0
                                    }
                                >
                                    <CommandInput placeholder="Buscar grupo..." />
                                    <CommandList>
                                        <CommandEmpty>
                                            No se encontraron grupos.
                                        </CommandEmpty>
                                        <CommandGroup>
                                            <CommandItem
                                                value="todos"
                                                onSelect={() => {
                                                    setSelectedGroupId('all');
                                                    setIsGroupFilterOpen(false);
                                                    applyServerFilters({
                                                        group_id: 'all',
                                                    });
                                                }}
                                            >
                                                <Check
                                                    className={cn(
                                                        'mr-2 h-4 w-4',
                                                        selectedGroupId ===
                                                            'all'
                                                            ? 'opacity-100'
                                                            : 'opacity-0',
                                                    )}
                                                />
                                                Todos los grupos
                                            </CommandItem>
                                            {availableGroups.map((group) => (
                                                <CommandItem
                                                    key={group.id}
                                                    value={`${group.name} - ${group.id}`}
                                                    onSelect={() => {
                                                        setSelectedGroupId(
                                                            group.id,
                                                        );
                                                        setIsGroupFilterOpen(
                                                            false,
                                                        );
                                                        applyServerFilters({
                                                            group_id: group.id,
                                                        });
                                                    }}
                                                >
                                                    <Check
                                                        className={cn(
                                                            'mr-2 h-4 w-4',
                                                            selectedGroupId ===
                                                                group.id
                                                                ? 'opacity-100'
                                                                : 'opacity-0',
                                                        )}
                                                    />
                                                    {group.name} (#{group.id})
                                                </CommandItem>
                                            ))}
                                        </CommandGroup>
                                    </CommandList>
                                </Command>
                            </PopoverContent>
                        </Popover>

                        {/* Filtro de Rango de Fechas */}
                        <DateRangePicker
                            cookieKey="date_filter_specimens"
                            value={dateRange}
                            onChange={(range) => {
                                setDateRange(range);
                                applyServerFilters({
                                    date_from: range.from,
                                    date_to: range.to,
                                });
                            }}
                        />

                        <Button
                            variant="outline"
                            className="h-10 w-full gap-2 px-5 text-sm md:w-auto"
                            onClick={() => {
                                const userId = props.auth?.user?.id;

                                if (userId) {
                                    const defaultRange = getLast2WeeksRange();
                                    setCookie(
                                        `status_filter_specimens_user_${userId}`,
                                        JSON.stringify([
                                            'received',
                                            'macroscopic_review',
                                            'processing',
                                            'microscopic_review',
                                        ]),
                                    );
                                    setCookie(
                                        `date_filter_specimens_user_${userId}`,
                                        JSON.stringify({
                                            range: '14_days',
                                            from: defaultRange.from,
                                            to: defaultRange.to,
                                        }),
                                    );
                                }

                                activeServerSearchRef.current = '';
                                setSearchQuery('');
                                setSelectedGroupId('all');
                                setShowExpiredOnly(false);
                                setDueDateSortOrder('desc');

                                router.get(
                                    '/specimens',
                                    {},
                                    {
                                        preserveState: false,
                                    },
                                );
                            }}
                        >
                            Limpiar filtros
                        </Button>

                        <Button
                            variant="outline"
                            className="h-10 w-full gap-2 px-4 text-sm md:w-auto"
                            onClick={handleReload}
                            disabled={isReloading}
                            title="Recargar tablero de muestras"
                        >
                            <RotateCw
                                className={cn(
                                    'h-4 w-4',
                                    isReloading && 'animate-spin',
                                )}
                            />
                            <span>Recargar</span>
                        </Button>

                        {auth.permissions?.includes('specimens.create') && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button className="h-10 w-full gap-2 px-5 text-sm md:w-auto">
                                        <Plus className="h-4 w-4" />
                                        <span>Nueva Muestra</span>
                                        <ChevronDown className="h-4 w-4 opacity-50" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align="end"
                                    className="w-56"
                                >
                                    <DropdownMenuItem
                                        onClick={handleCreate}
                                        className="group cursor-pointer"
                                    >
                                        <Microscope className="mr-2 h-4 w-4 text-muted-foreground transition-colors group-hover:text-white group-focus:text-white" />
                                        <span>Muestra Individual</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onClick={() =>
                                            setIsGroupSheetOpen(true)
                                        }
                                        className="group cursor-pointer"
                                    >
                                        <Layers className="mr-2 h-4 w-4 text-muted-foreground transition-colors group-hover:text-white group-focus:text-white" />
                                        <span>Grupo de Muestras</span>
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                        onClick={() =>
                                            setIsSelectGroupDialogOpen(true)
                                        }
                                        className="group cursor-pointer"
                                    >
                                        <Plus className="mr-2 h-4 w-4 text-muted-foreground transition-colors group-hover:text-white group-focus:text-white" />
                                        <span>Agregar a Grupo Existente</span>
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                    </div>
                </div>{' '}
                <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-start">
                    {/* Buscador */}
                    <div className="flex w-full shrink-0 flex-col gap-1 sm:w-72">
                        <div className="relative w-full">
                            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                type="text"
                                placeholder="Buscar por código, cliente o RTN..."
                                className="h-10 w-full bg-card pr-9 pl-9"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        flushSearchNow(searchQuery);
                                    }
                                }}
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchQuery('');
                                        flushSearchNow('');
                                    }}
                                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
                                    title="Limpiar búsqueda"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                        {searchQuery.trim().length > 0 &&
                            searchQuery.trim().length < 4 && (
                                <p className="text-xs text-muted-foreground">
                                    Ingrese al menos 4 caracteres para buscar
                                </p>
                            )}
                    </div>

                    {/* Filtro de Tipo de Muestra (Popover Múltiple) */}
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                variant="outline"
                                className="h-10 gap-2 border bg-card transition-colors hover:bg-accent/50"
                            >
                                <Microscope className="h-4 w-4 text-muted-foreground" />
                                <span>
                                    Tipos ({selectedSpecimenTypeIds.length})
                                </span>
                                <ChevronDown className="h-4 w-4 opacity-50" />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64 p-2" align="start">
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between border-b px-2 py-1 pb-1.5 text-xs text-muted-foreground">
                                    <span>Filtrar por tipo</span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const areAllTypesSelected =
                                                specimenTypes.length > 0 &&
                                                specimenTypes.every((t) =>
                                                    selectedSpecimenTypeIds.includes(
                                                        t.id.toString(),
                                                    ),
                                                );
                                            const nextTypes =
                                                areAllTypesSelected
                                                    ? []
                                                    : specimenTypes.map((t) =>
                                                          t.id.toString(),
                                                      );

                                            handleSpecimenTypeSelectionChange(
                                                nextTypes,
                                            );
                                        }}
                                        className="cursor-pointer font-medium transition-colors hover:text-primary"
                                    >
                                        {specimenTypes.length > 0 &&
                                        specimenTypes.every((t) =>
                                            selectedSpecimenTypeIds.includes(
                                                t.id.toString(),
                                            ),
                                        )
                                            ? 'Ninguno'
                                            : 'Todos'}
                                    </button>
                                </div>
                                <div className="max-h-60 space-y-1 overflow-y-auto pt-1">
                                    {specimenTypes.map((type) => {
                                        const isChecked =
                                            selectedSpecimenTypeIds.includes(
                                                type.id.toString(),
                                            );

                                        return (
                                            <div
                                                key={type.id}
                                                className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none hover:bg-accent hover:text-accent-foreground"
                                                onClick={() => {
                                                    const typeIdStr =
                                                        type.id.toString();
                                                    const nextTypes = isChecked
                                                        ? selectedSpecimenTypeIds.filter(
                                                              (id) =>
                                                                  id !==
                                                                  typeIdStr,
                                                          )
                                                        : [
                                                              ...selectedSpecimenTypeIds,
                                                              typeIdStr,
                                                          ];

                                                    handleSpecimenTypeSelectionChange(
                                                        nextTypes,
                                                    );
                                                }}
                                            >
                                                <Checkbox
                                                    checked={isChecked}
                                                    className="pointer-events-none"
                                                    onCheckedChange={() => {}}
                                                />
                                                <span className="truncate">
                                                    {type.name}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </PopoverContent>
                    </Popover>

                    {/* Filtro de Análisis/Examen (Popover Múltiple) */}
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                variant="outline"
                                className="h-10 gap-2 border bg-card transition-colors hover:bg-accent/50"
                            >
                                <FileText className="h-4 w-4 text-muted-foreground" />
                                <span>
                                    Análisis ({selectedExaminationIds.length})
                                </span>
                                <ChevronDown className="h-4 w-4 opacity-50" />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64 p-2" align="start">
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between border-b px-2 py-1 pb-1.5 text-xs text-muted-foreground">
                                    <span>Filtrar por análisis</span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const areAllExamsSelected =
                                                filteredExaminationsForDropdown.length >
                                                    0 &&
                                                filteredExaminationsForDropdown.every(
                                                    (e) =>
                                                        selectedExaminationIds.includes(
                                                            e.id.toString(),
                                                        ),
                                                );
                                            const nextExams =
                                                areAllExamsSelected
                                                    ? []
                                                    : filteredExaminationsForDropdown.map(
                                                          (e) =>
                                                              e.id.toString(),
                                                      );

                                            handleExaminationSelectionChange(
                                                nextExams,
                                            );
                                        }}
                                        className="cursor-pointer font-medium transition-colors hover:text-primary"
                                    >
                                        {filteredExaminationsForDropdown.length >
                                            0 &&
                                        filteredExaminationsForDropdown.every(
                                            (e) =>
                                                selectedExaminationIds.includes(
                                                    e.id.toString(),
                                                ),
                                        )
                                            ? 'Ninguno'
                                            : 'Todos'}
                                    </button>
                                </div>
                                <div className="max-h-60 space-y-1 overflow-y-auto pt-1">
                                    {filteredExaminationsForDropdown.map(
                                        (exam) => {
                                            const isChecked =
                                                selectedExaminationIds.includes(
                                                    exam.id.toString(),
                                                );

                                            return (
                                                <div
                                                    key={exam.id}
                                                    className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none hover:bg-accent hover:text-accent-foreground"
                                                    onClick={() => {
                                                        const examIdStr =
                                                            exam.id.toString();
                                                        const nextExams =
                                                            isChecked
                                                                ? selectedExaminationIds.filter(
                                                                      (id) =>
                                                                          id !==
                                                                          examIdStr,
                                                                  )
                                                                : [
                                                                      ...selectedExaminationIds,
                                                                      examIdStr,
                                                                  ];

                                                        handleExaminationSelectionChange(
                                                            nextExams,
                                                        );
                                                    }}
                                                >
                                                    <Checkbox
                                                        checked={isChecked}
                                                        className="pointer-events-none"
                                                        onCheckedChange={() => {}}
                                                    />
                                                    <span className="truncate">
                                                        {exam.name}
                                                    </span>
                                                </div>
                                            );
                                        },
                                    )}
                                </div>
                            </div>
                        </PopoverContent>
                    </Popover>

                    {/* Switch Mostrar solo vencidos */}
                    <div
                        className="flex h-10 w-full shrink-0 cursor-pointer items-center justify-between gap-2 rounded-md border bg-card px-3 transition-colors select-none hover:bg-accent/50 sm:w-auto sm:justify-start"
                        onClick={() => {
                            const next = !showExpiredOnly;
                            setShowExpiredOnly(next);
                            applyServerFilters({ expired_only: next ? 1 : 0 });
                        }}
                    >
                        <span className="text-sm font-medium">
                            Solo vencidos
                        </span>
                        <Switch
                            checked={showExpiredOnly}
                            onCheckedChange={(checked) => {
                                setShowExpiredOnly(checked);
                                applyServerFilters({
                                    expired_only: checked ? 1 : 0,
                                });
                            }}
                            onClick={(e) => e.stopPropagation()}
                        />
                    </div>

                    {/* Botón Ordenar por Vencimiento */}
                    <div
                        className="flex h-10 w-full shrink-0 cursor-pointer items-center justify-between gap-2 rounded-md border bg-card px-3 transition-colors select-none hover:bg-accent/50 sm:w-auto sm:justify-start"
                        onClick={() => {
                            const next =
                                dueDateSortOrder === 'asc' ? 'desc' : 'asc';
                            setDueDateSortOrder(next);
                            applyServerFilters({ sort_order: next });
                        }}
                    >
                        <span className="text-sm font-medium">
                            Orden vencimiento
                        </span>
                        {dueDateSortOrder === 'asc' ? (
                            <ArrowUp className="h-4 w-4 animate-in text-muted-foreground fade-in" />
                        ) : (
                            <ArrowDown className="h-4 w-4 animate-in text-muted-foreground fade-in" />
                        )}
                    </div>

                    {/* Seleccionar control */}
                    <div
                        className="flex h-10 w-full shrink-0 cursor-pointer items-center justify-between gap-2 rounded-md border bg-card px-3 transition-colors select-none hover:bg-accent/50 sm:w-auto sm:justify-start"
                        onClick={toggleSelectionMode}
                    >
                        <span className="text-sm font-medium">Seleccionar</span>
                        <Switch
                            checked={isSelectionMode}
                            onCheckedChange={setIsSelectionMode}
                            onClick={(e) => e.stopPropagation()}
                        />
                    </div>
                </div>
                {isSelectionMode && (
                    <div className="flex w-full flex-col justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50 p-2 px-3 select-none sm:flex-row sm:items-center sm:p-0 sm:py-1 sm:pr-1 sm:pl-3 dark:border-border/60 dark:bg-muted/10">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:text-sm">
                            <span>
                                <span className="font-semibold text-primary">
                                    {selectedIds.length}
                                </span>{' '}
                                <span className="sm:hidden">
                                    {selectedIds.length === 1
                                        ? 'seleccionada'
                                        : 'seleccionadas'}
                                </span>
                                <span className="hidden sm:inline">
                                    {selectedIds.length === 1
                                        ? 'muestra seleccionada'
                                        : 'muestras seleccionadas'}
                                </span>
                            </span>
                            {offScreenSelectedCount > 0 && (
                                <Badge
                                    variant="secondary"
                                    className="rounded-full px-2 py-0 text-[10px] font-medium"
                                >
                                    {offScreenSelectedCount} fuera de esta vista
                                </Badge>
                            )}
                            {selectedSpecimens.length > 0 && (
                                <>
                                    <span className="text-muted-foreground/30">
                                        |
                                    </span>
                                    <Popover>
                                        <PopoverTrigger asChild>
                                            <Button
                                                type="button"
                                                variant="link"
                                                className="h-auto p-0 text-xs font-semibold text-primary transition-colors hover:text-primary/80 sm:text-sm"
                                            >
                                                Ver seleccionadas
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent
                                            align="start"
                                            className="w-80 p-3 sm:w-96"
                                        >
                                            <div className="space-y-2.5">
                                                <div className="flex items-center justify-between border-b border-border/60 pb-2">
                                                    <span className="text-xs font-semibold text-foreground">
                                                        Muestras seleccionadas (
                                                        {
                                                            selectedSpecimens.length
                                                        }
                                                        )
                                                    </span>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() =>
                                                            clearSelection(
                                                                false,
                                                            )
                                                        }
                                                        className="h-6 px-2 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                                                    >
                                                        Limpiar todas
                                                    </Button>
                                                </div>
                                                <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
                                                    {selectedSpecimens.map(
                                                        (spec) => {
                                                            const isVisibleNow =
                                                                visibleSpecimenIds.includes(
                                                                    spec.id,
                                                                );

                                                            return (
                                                                <div
                                                                    key={
                                                                        spec.id
                                                                    }
                                                                    className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-card px-2.5 py-1.5 text-xs"
                                                                >
                                                                    <div className="min-w-0 flex-1">
                                                                        <div className="flex items-center gap-1.5">
                                                                            <span className="rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary">
                                                                                {spec.sequence_code ||
                                                                                    `#${spec.id}`}
                                                                            </span>
                                                                            {!isVisibleNow && (
                                                                                <Badge
                                                                                    variant="outline"
                                                                                    className="rounded-full px-1.5 py-0 text-[9px] text-muted-foreground"
                                                                                >
                                                                                    Otra
                                                                                    búsqueda
                                                                                </Badge>
                                                                            )}
                                                                        </div>
                                                                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                                                            {spec
                                                                                .customer_relation
                                                                                ?.name ||
                                                                                'Paciente N/A'}
                                                                            {spec
                                                                                .type
                                                                                ?.name
                                                                                ? ` · ${spec.type.name}`
                                                                                : ''}
                                                                        </p>
                                                                    </div>
                                                                    <Button
                                                                        type="button"
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        onClick={() =>
                                                                            removeSelectedSpecimen(
                                                                                spec.id,
                                                                            )
                                                                        }
                                                                        className="h-6 w-6 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                                                        title="Quitar de la selección"
                                                                    >
                                                                        <X className="h-3.5 w-3.5" />
                                                                    </Button>
                                                                </div>
                                                            );
                                                        },
                                                    )}
                                                </div>
                                            </div>
                                        </PopoverContent>
                                    </Popover>
                                </>
                            )}
                            {visibleSpecimenIds.length > 0 && (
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
                                                ? 'Quitar visibles'
                                                : 'Sel. visibles'}
                                        </span>
                                        <span className="hidden sm:inline">
                                            {isAllVisibleSelected
                                                ? 'Deseleccionar visibles'
                                                : 'Seleccionar visibles'}
                                        </span>
                                    </Button>
                                </>
                            )}
                            {selectedIds.length > 0 && (
                                <>
                                    <span className="text-muted-foreground/30">
                                        |
                                    </span>
                                    <Button
                                        type="button"
                                        variant="link"
                                        onClick={() => clearSelection(false)}
                                        className="h-auto p-0 text-xs font-medium text-muted-foreground transition-colors hover:text-destructive sm:text-sm"
                                    >
                                        Limpiar selección
                                    </Button>
                                </>
                            )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                            {(auth.permissions?.includes('specimens.edit') ||
                                canManageStatus ||
                                auth.permissions?.includes(
                                    'specimens.manage',
                                ) ||
                                auth.permissions?.includes(
                                    'specimens.delete',
                                )) && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            disabled={selectedIds.length === 0}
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

                                        {/* Cambiar Estado Submenu */}
                                        {canManageStatus && (
                                            <DropdownMenuSub>
                                                <DropdownMenuSubTrigger
                                                    disabled={
                                                        !canBulkChangeStatus
                                                    }
                                                >
                                                    <Tag className="mr-2 h-4 w-4" />
                                                    <span>Cambiar Estado</span>
                                                </DropdownMenuSubTrigger>
                                                <DropdownMenuSubContent>
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            handleBulkChangeStatus(
                                                                'received',
                                                            )
                                                        }
                                                    >
                                                        Recibida
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            handleBulkChangeStatus(
                                                                'macroscopic_review',
                                                            )
                                                        }
                                                    >
                                                        Rev. Macroscópica
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            handleBulkChangeStatus(
                                                                'processing',
                                                            )
                                                        }
                                                    >
                                                        En Proceso
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            handleBulkChangeStatus(
                                                                'microscopic_review',
                                                            )
                                                        }
                                                    >
                                                        Rev. Microscópica
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            handleBulkChangeStatus(
                                                                'finalized',
                                                            )
                                                        }
                                                    >
                                                        Finalizada
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            handleBulkChangeStatus(
                                                                'delivered',
                                                            )
                                                        }
                                                    >
                                                        Entregada
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        onClick={() =>
                                                            handleBulkChangeStatus(
                                                                'cancelled',
                                                            )
                                                        }
                                                    >
                                                        Cancelada
                                                    </DropdownMenuItem>
                                                </DropdownMenuSubContent>
                                            </DropdownMenuSub>
                                        )}

                                        {/* Cambiar Prioridad Submenu */}
                                        {auth.permissions?.includes(
                                            'specimens.edit',
                                        ) && (
                                            <DropdownMenuSub>
                                                <DropdownMenuSubTrigger>
                                                    <CalendarClock className="mr-2 h-4 w-4" />
                                                    <span>
                                                        Cambiar Prioridad
                                                    </span>
                                                </DropdownMenuSubTrigger>
                                                <DropdownMenuSubContent>
                                                    {priorities.map((p) => (
                                                        <DropdownMenuItem
                                                            key={p.id}
                                                            onClick={() =>
                                                                handleBulkChangePriority(
                                                                    p.id,
                                                                )
                                                            }
                                                        >
                                                            {p.name}
                                                        </DropdownMenuItem>
                                                    ))}
                                                </DropdownMenuSubContent>
                                            </DropdownMenuSub>
                                        )}

                                        {/* Asignar Patólogo in Bulk */}
                                        {auth.permissions?.includes(
                                            'specimens.manage',
                                        ) && (
                                            <DropdownMenuItem
                                                onClick={() =>
                                                    setIsBulkAssignSheetOpen(
                                                        true,
                                                    )
                                                }
                                            >
                                                <UserPlus className="mr-2 h-4 w-4" />
                                                <span>Asignar Patólogo</span>
                                            </DropdownMenuItem>
                                        )}

                                        {/* Asignar Colaboradores in Bulk */}
                                        {auth.permissions?.includes(
                                            'specimens.manage',
                                        ) && (
                                            <DropdownMenuItem
                                                onClick={() =>
                                                    setIsBulkCollaboratorSheetOpen(
                                                        true,
                                                    )
                                                }
                                            >
                                                <UserPlus className="mr-2 h-4 w-4" />
                                                <span>
                                                    Asignar Colaboradores
                                                </span>
                                            </DropdownMenuItem>
                                        )}

                                        {auth.permissions?.includes(
                                            'specimens.delete',
                                        ) && (
                                            <>
                                                {(auth.permissions?.includes(
                                                    'specimens.edit',
                                                ) ||
                                                    canManageStatus ||
                                                    auth.permissions?.includes(
                                                        'specimens.manage',
                                                    )) && (
                                                    <DropdownMenuSeparator />
                                                )}
                                                <DropdownMenuItem
                                                    variant="destructive"
                                                    onClick={() =>
                                                        setIsBulkDeleteDialogOpen(
                                                            true,
                                                        )
                                                    }
                                                >
                                                    <Trash2 className="mr-2 h-4 w-4" />
                                                    <span>
                                                        Desactivar Muestras
                                                    </span>
                                                </DropdownMenuItem>
                                            </>
                                        )}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                        </div>
                    </div>
                )}
                <Deferred
                    data={['priorities', 'availableGroups']}
                    fallback={<KanbanBoardSkeleton />}
                >
                    <>
                        {exactMatchSpecimen && (
                            <Alert className="border-primary/30 bg-primary/5 dark:border-primary/40 dark:bg-primary/10">
                                <CheckCircle2 className="h-4 w-4 text-primary" />
                                <AlertTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                                    <span>
                                        Coincidencia exacta por código de
                                        muestra
                                    </span>
                                    <Badge
                                        variant="outline"
                                        className="border-primary/30 bg-background font-mono text-xs font-bold text-primary"
                                    >
                                        {exactMatchSpecimen.sequence_code}
                                    </Badge>
                                </AlertTitle>
                                <AlertDescription className="text-xs text-muted-foreground">
                                    {exactMatchSpecimen.exact_match_bypassed_filters
                                        ? 'Esta muestra no coincidía con los filtros activos (rango de fechas, estado u otros filtros), pero se muestra porque su código coincide exactamente con la búsqueda.'
                                        : 'Esta muestra coincide exactamente con el código de muestra buscado.'}
                                </AlertDescription>
                            </Alert>
                        )}
                        <KanbanBoard
                            priorities={priorities}
                            setPriorities={setPriorities}
                            initialPriorities={initialPriorities || []}
                            deduplicateSpecimens={deduplicateSpecimens}
                            loadingMoreByPriority={loadingMoreByPriority}
                            auth={auth}
                            isSelectionMode={isSelectionMode}
                            selectedIds={selectedIds}
                            toggleSelectSpecimen={toggleSelectSpecimen}
                            handleView={handleView}
                            handleAssignClick={handleAssignClick}
                            handleCollaboratorClick={handleCollaboratorClick}
                            handleEdit={handleEdit}
                            handleLoadGroupAndOpenSheet={
                                handleLoadGroupAndOpenSheet
                            }
                            handleCancelClick={handleCancelClick}
                            handleDeleteClick={handleDeleteClick}
                            handleSendReportClick={handleSendReportClick}
                            handleLoadMore={handleLoadMore}
                        />
                    </>
                </Deferred>
            </div>

            <SpecimenSheet
                key={
                    isSheetOpen && selectedSpecimen
                        ? `edit_${selectedSpecimen.id}_${(findSpecimenById(selectedSpecimen.id) || selectedSpecimen).sample_collection_date || ''}`
                        : 'closed_edit'
                }
                specimen={
                    selectedSpecimen
                        ? findSpecimenById(selectedSpecimen.id) ||
                          selectedSpecimen
                        : null
                }
                open={isSheetOpen}
                onOpenChange={setIsSheetOpen}
                onSuccess={handleReload}
            />

            <SpecimenGroupSheet
                open={isGroupSheetOpen}
                onOpenChange={(open) => {
                    setIsGroupSheetOpen(open);

                    if (!open) {
                        setSelectedGroup(null);
                    }
                }}
                group={selectedGroup}
                onSuccess={handleReload}
            />

            <SelectSpecimenGroupDialog
                open={isSelectGroupDialogOpen}
                onOpenChange={setIsSelectGroupDialogOpen}
                onConfirm={(groupDetails) => {
                    setSelectedGroup(groupDetails);
                    setIsGroupSheetOpen(true);
                }}
            />

            <SpecimenViewSheet
                key={
                    isViewSheetOpen && selectedSpecimenForView
                        ? `view_${selectedSpecimenForView.id}_${(findSpecimenById(selectedSpecimenForView.id) || selectedSpecimenForView).sample_collection_date || ''}`
                        : 'closed_view'
                }
                specimen={
                    selectedSpecimenForView
                        ? findSpecimenById(selectedSpecimenForView.id) ||
                          selectedSpecimenForView
                        : null
                }
                open={isViewSheetOpen}
                onOpenChange={setIsViewSheetOpen}
                onEditClick={handleEditFromView}
                preventCloseOnOutsideClick={showInvoiceModal}
                onEditInvoiceClick={(invoice) => {
                    setSelectedInvoice(invoice);
                    setIsInvoiceSheetOpen(true);
                }}
                onAssignPathologistClick={() => {
                    if (selectedSpecimenForView) {
                        handleAssignClick(selectedSpecimenForView);
                    }
                }}
                onAssignCollaboratorClick={() => {
                    if (selectedSpecimenForView) {
                        handleCollaboratorClick(selectedSpecimenForView);
                    }
                }}
            />

            <InvoiceSheet
                invoice={selectedInvoice}
                open={isInvoiceSheetOpen}
                onOpenChange={setIsInvoiceSheetOpen}
            />

            <SpecimenPathologistSheet
                specimen={activeAssignSpecimen}
                open={isAssignSheetOpen}
                onOpenChange={setIsAssignSheetOpen}
            />

            <SpecimenCollaboratorSheet
                specimen={activeCollaboratorSpecimen}
                open={isCollaboratorSheetOpen}
                onOpenChange={setIsCollaboratorSheetOpen}
            />

            <SpecimenBulkPathologistSheet
                selectedSpecimens={selectedSpecimens}
                open={isBulkAssignSheetOpen}
                onOpenChange={setIsBulkAssignSheetOpen}
                pathologists={pathologists}
                onSuccess={() => {
                    clearSelection(true);
                }}
            />

            <SpecimenBulkCollaboratorSheet
                selectedSpecimens={selectedSpecimens}
                open={isBulkCollaboratorSheetOpen}
                onOpenChange={setIsBulkCollaboratorSheetOpen}
                usersList={usersList}
                pathologists={pathologists}
                onSuccess={() => {
                    clearSelection(true);
                }}
            />

            <SendReportSheet
                specimen={selectedSpecimenForSendReport}
                open={isSendReportSheetOpen}
                onOpenChange={setIsSendReportSheetOpen}
            />

            <AlertDialog
                open={isBulkDeleteDialogOpen}
                onOpenChange={setIsBulkDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Está completamente seguro?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Esta acción desactivará las {selectedIds.length}{' '}
                            muestras seleccionadas. Ya no aparecerán en el
                            tablero Kanban.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmBulkDelete}
                            className="bg-destructive text-white hover:bg-destructive/90"
                        >
                            Desactivar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog
                open={isDeleteDialogOpen}
                onOpenChange={setIsDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Está completamente seguro?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Esta acción desactivará la muestra. Ya no aparecerá
                            en el tablero Kanban.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={confirmDelete}
                            className="bg-destructive text-white hover:bg-destructive/90"
                        >
                            Desactivar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <CancelSpecimenDialog
                isOpen={isCancelDialogOpen}
                onClose={handleCloseCancelDialog}
                specimenToCancel={specimenToCancel}
                specimensInGroupToCancel={specimensInGroupToCancel}
            />

            <InvoicePreviewDialog
                open={showInvoiceModal}
                onOpenChange={(open) => {
                    setShowInvoiceModal(open);

                    if (!open) {
                        setInvoiceUrl(null);
                        setPaymentInvoiceUrl(null);
                    }
                }}
                invoiceUrl={invoiceUrl}
                paymentInvoiceUrl={paymentInvoiceUrl}
            />

            <CommissionApprovalDialog
                open={commissionApprovalSpecimenId !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setCommissionApprovalSpecimenId(null);
                    }
                }}
                specimenIdOrCode={commissionApprovalSpecimenId}
                finalize={true}
                onApproved={() => {
                    setCommissionApprovalSpecimenId(null);
                    clearSelection(true);
                    handleReload();
                }}
            />
        </>
    );
}
