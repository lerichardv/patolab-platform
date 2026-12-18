import { Head, Link, router, usePage } from '@inertiajs/react';
import debounce from 'lodash/debounce';
import {
    CircleMinus,
    Clock,
    Download,
    Eye,
    FileText,
    Flag,
    Loader2,
    Search,
    X,
} from 'lucide-react';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { Pagination } from '@/components/pagination';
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
import { Skeleton } from '@/components/ui/skeleton';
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
import { dashboard } from '@/routes/customer-portal';
import { report, show, stream } from '@/routes/customer-portal/specimens';

interface CustomerSummary {
    id: number;
    name: string;
    id_number: string;
    formatted_age?: string;
    age?: number | string;
    age_unit?: string;
}

interface Specimen {
    id: number;
    sequence_code: string;
    status: string;
    status_label?: string;
    status_color?: string;
    received_at: string | null;
    finalized_at: string | null;
    report_id: number | null;
    report?: {
        id: number;
        is_positive?: 'positive' | 'negative' | 'non_diagnostic' | null;
    } | null;
    keyword_context?: string;
    keyword_context_clean?: string;
    matched_field?: string;
    customer_relation?: CustomerSummary;
    customerRelation?: CustomerSummary;
    type?: {
        id: number;
        name: string;
    };
    examination?: {
        id: number;
        name: string;
    };
    examinations?: Array<{
        id: number;
        name: string;
    }>;
    specimenExaminations?: Array<{
        id: number;
        examination?: {
            id: number;
            name: string;
        };
    }>;
    specimen_examinations?: Array<{
        id: number;
        examination?: {
            id: number;
            name: string;
        };
    }>;
    category?: {
        id: number;
        name: string;
    };
}

interface Props {
    specimens: {
        data: Specimen[];
        links: {
            url: string | null;
            label: string;
            active: boolean;
        }[];
        current_page: number;
        last_page: number;
        total: number;
        from: number;
        to: number;
    };
    filters: {
        search?: string;
        status?: string;
        category_id?: string;
        date_from?: string;
        date_to?: string;
    };
    categories?: Array<{
        id: number;
        name: string;
    }>;
    stats?: {
        total: number;
        in_progress: number;
        finalized: number;
    };
}

const STATUS_LABELS: Record<string, string> = {
    received: 'Recibido',
    macroscopic_review: 'Rev. Macroscópica',
    processing: 'Procesamiento',
    microscopic_review: 'Rev. Microscópica',
    finalized: 'Finalizado',
    delivered: 'Entregado',
    cancelled: 'Cancelado',
};

const STATUS_VARIANTS: Record<string, string> = {
    received:
        'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
    macroscopic_review:
        'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800',
    processing:
        'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    microscopic_review:
        'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-200 dark:border-fuchsia-800',
    finalized:
        'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    delivered:
        'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800',
    cancelled:
        'bg-red-500/15 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800',
};

const parseSearchTokens = (term: string): string[] => {
    if (!term || !term.trim()) {
        return [];
    }

    const matches = term.match(/"([^"]+)"|(\S+)/g) || [];
    const tokens: string[] = [];

    for (const match of matches) {
        const cleaned = match
            .replace(/^"|"$/g, '')
            .trim()
            .replace(/^[,;.]+|[,;.]+$/g, '');

        if (cleaned.length > 0) {
            tokens.push(cleaned);
        }
    }

    return Array.from(new Set(tokens)).sort((a, b) => b.length - a.length);
};

const makeAccentTolerantPattern = (str: string): string => {
    const vowelMap: Record<string, string> = {
        a: '[aáàäâAÁÀÄÂ]',
        e: '[eéèëêEÉÈËÊ]',
        i: '[iíìïîIÍÌÏÎ]',
        o: '[oóòöôOÓÒÖÔ]',
        u: '[uúùüûUÚÙÜÛ]',
        n: '[nñNÑ]',
    };

    return str
        .split('')
        .map((char) => {
            const lower = char
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '');

            if (vowelMap[lower]) {
                return vowelMap[lower];
            }

            return char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        })
        .join('');
};

const HighlightKeyword: React.FC<{ text: string; term: string }> = ({
    text,
    term,
}) => {
    if (!text) {
        return null;
    }

    if (!term || !term.trim()) {
        return <span>{text}</span>;
    }

    const tokens = parseSearchTokens(term);

    if (tokens.length === 0) {
        return <span>{text}</span>;
    }

    const pattern = tokens.map((t) => makeAccentTolerantPattern(t)).join('|');
    const splitRegex = new RegExp(`(${pattern})`, 'gi');
    const matchRegex = new RegExp(`^(?:${pattern})$`, 'i');
    const parts = text.split(splitRegex);

    return (
        <span>
            {parts.map((part, i) =>
                part && matchRegex.test(part) ? (
                    <mark
                        key={i}
                        className="rounded bg-amber-200/90 px-1 py-0.5 font-semibold text-amber-950 dark:bg-amber-900/60 dark:text-amber-200"
                    >
                        {part}
                    </mark>
                ) : (
                    <span key={i}>{part}</span>
                ),
            )}
        </span>
    );
};

export default function CustomerPortalIndex({
    specimens,
    filters,
    categories = [],
}: Props) {
    const { props } = usePage<any>();
    const customer = props.auth?.customer;

    const [search, setSearch] = useState(filters.search || '');
    const [activeSearchTerm, setActiveSearchTerm] = useState(
        filters.search || '',
    );
    const [statusFilter, setStatusFilter] = useState(filters.status || 'all');
    const [categoryFilter, setCategoryFilter] = useState(
        filters.category_id || 'all',
    );
    const [dateFrom, setDateFrom] = useState(filters.date_from || '');
    const [dateTo, setDateTo] = useState(filters.date_to || '');

    const [isStreamingMode, setIsStreamingMode] = useState(false);
    const [streamedResults, setStreamedResults] = useState<Specimen[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [streamPage, setStreamPage] = useState(1);
    const itemsPerPage = 15;
    const abortControllerRef = useRef<AbortController | null>(null);

    const runStreamSearch = useCallback(
        async (params: {
            search: string;
            status: string;
            category_id: string;
            date_from: string;
            date_to: string;
        }) => {
            if (abortControllerRef.current) {
                abortControllerRef.current.abort();
            }

            const controller = new AbortController();
            abortControllerRef.current = controller;

            setIsStreamingMode(true);
            setActiveSearchTerm(params.search);
            setStreamedResults([]);
            setStreamPage(1);
            setIsSearching(true);

            const queryParams = new URLSearchParams();

            if (params.search.trim()) {
                queryParams.set('search', params.search.trim());
            }

            if (params.status && params.status !== 'all') {
                queryParams.set('status', params.status);
            }

            if (params.category_id && params.category_id !== 'all') {
                queryParams.set('category_id', params.category_id);
            }

            if (params.date_from) {
                queryParams.set('date_from', params.date_from);
            }

            if (params.date_to) {
                queryParams.set('date_to', params.date_to);
            }

            try {
                const response = await fetch(
                    `${stream().url}?${queryParams.toString()}`,
                    {
                        signal: controller.signal,
                        headers: {
                            Accept: 'application/x-ndjson',
                        },
                    },
                );

                if (!response.ok) {
                    throw new Error(
                        `Error en el servidor (${response.status})`,
                    );
                }

                const reader = response.body?.getReader();

                if (!reader) {
                    setIsSearching(false);

                    return;
                }

                const decoder = new TextDecoder();
                let buffer = '';

                while (true) {
                    const { done, value } = await reader.read();

                    if (done) {
                        break;
                    }

                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';

                    const batch: Specimen[] = [];

                    for (const line of lines) {
                        const trimmed = line.trim();

                        if (!trimmed) {
                            continue;
                        }

                        try {
                            const parsed = JSON.parse(trimmed);

                            if (parsed.type === 'result' && parsed.data) {
                                batch.push(parsed.data);
                            } else if (parsed.type === 'done') {
                                setIsSearching(false);
                            }
                        } catch {
                            // Ignore partial JSON line errors
                        }
                    }

                    if (batch.length > 0) {
                        setStreamedResults((prev) => [...prev, ...batch]);
                    }
                }

                if (buffer.trim()) {
                    try {
                        const parsed = JSON.parse(buffer.trim());

                        if (parsed.type === 'result' && parsed.data) {
                            setStreamedResults((prev) => [
                                ...prev,
                                parsed.data,
                            ]);
                        }
                    } catch {
                        // Ignore trailing incomplete JSON
                    }
                }

                setIsSearching(false);
            } catch (err: any) {
                if (err?.name !== 'AbortError') {
                    console.error('Customer portal keyword stream error:', err);
                    setIsSearching(false);
                }
            }
        },
        [],
    );

    const debouncedStreamSearch = useMemo(
        () =>
            debounce(
                (params: {
                    search: string;
                    status: string;
                    category_id: string;
                    date_from: string;
                    date_to: string;
                }) => {
                    runStreamSearch(params);
                },
                350,
            ),
        [runStreamSearch],
    );

    useEffect(() => {
        return () => {
            debouncedStreamSearch.cancel();
            abortControllerRef.current?.abort();
        };
    }, [debouncedStreamSearch]);

    const handleSearchInputChange = (value: string) => {
        setSearch(value);
        debouncedStreamSearch({
            search: value,
            status: statusFilter,
            category_id: categoryFilter,
            date_from: dateFrom,
            date_to: dateTo,
        });
    };

    const handleFilterChange = (
        key: 'status' | 'category_id' | 'date_from' | 'date_to',
        value: string,
    ) => {
        const nextStatus = key === 'status' ? value : statusFilter;
        const nextCategory = key === 'category_id' ? value : categoryFilter;
        const nextDateFrom = key === 'date_from' ? value : dateFrom;
        const nextDateTo = key === 'date_to' ? value : dateTo;

        if (key === 'status') {
            setStatusFilter(value);
        } else if (key === 'category_id') {
            setCategoryFilter(value);
        } else if (key === 'date_from') {
            setDateFrom(value);
        } else if (key === 'date_to') {
            setDateTo(value);
        }

        debouncedStreamSearch.cancel();
        runStreamSearch({
            search,
            status: nextStatus,
            category_id: nextCategory,
            date_from: nextDateFrom,
            date_to: nextDateTo,
        });
    };

    const clearFilters = () => {
        debouncedStreamSearch.cancel();
        abortControllerRef.current?.abort();
        setSearch('');
        setActiveSearchTerm('');
        setStatusFilter('all');
        setCategoryFilter('all');
        setDateFrom('');
        setDateTo('');
        setIsStreamingMode(false);
        setStreamedResults([]);
        setIsSearching(false);
        router.get(dashboard().url, {}, { preserveState: true, replace: true });
    };

    const hasActiveFilters = Boolean(
        search.trim() ||
        (statusFilter && statusFilter !== 'all') ||
        (categoryFilter && categoryFilter !== 'all') ||
        dateFrom ||
        dateTo,
    );

    const displayedRows = useMemo(() => {
        if (!isStreamingMode) {
            return specimens.data;
        }

        const start = (streamPage - 1) * itemsPerPage;

        return streamedResults.slice(start, start + itemsPerPage);
    }, [isStreamingMode, specimens.data, streamedResults, streamPage]);

    const streamTotalPages = useMemo(
        () => Math.max(1, Math.ceil(streamedResults.length / itemsPerPage)),
        [streamedResults.length],
    );

    const streamPaginationLinks = useMemo(() => {
        const links: { url: string | null; label: string; active: boolean }[] =
            [];

        links.push({
            url: streamPage > 1 ? String(streamPage - 1) : null,
            label: '&laquo; Previous',
            active: false,
        });

        const start = Math.max(1, streamPage - 2);
        const end = Math.min(streamTotalPages, streamPage + 2);

        if (start > 1) {
            links.push({ url: '1', label: '1', active: streamPage === 1 });

            if (start > 2) {
                links.push({ url: null, label: '...', active: false });
            }
        }

        for (let p = start; p <= end; p++) {
            links.push({
                url: String(p),
                label: String(p),
                active: p === streamPage,
            });
        }

        if (end < streamTotalPages) {
            if (end < streamTotalPages - 1) {
                links.push({ url: null, label: '...', active: false });
            }

            links.push({
                url: String(streamTotalPages),
                label: String(streamTotalPages),
                active: streamPage === streamTotalPages,
            });
        }

        links.push({
            url: streamPage < streamTotalPages ? String(streamPage + 1) : null,
            label: 'Next &raquo;',
            active: false,
        });

        return links;
    }, [streamPage, streamTotalPages]);

    const streamMeta = useMemo(() => {
        if (streamedResults.length === 0) {
            return { from: 0, to: 0, total: 0 };
        }

        return {
            from: (streamPage - 1) * itemsPerPage + 1,
            to: Math.min(streamPage * itemsPerPage, streamedResults.length),
            total: streamedResults.length,
        };
    }, [streamedResults.length, streamPage]);

    return (
        <div className="flex flex-col gap-4">
            <Head title="Mis Estudios y Reportes — Portal de Clientes" />

            {/* Header */}
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">
                        Mis Estudios y Reportes
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        Bienvenido(a), {customer?.name}. Monitoree el estado de
                        sus muestras en tiempo real y descargue reportes
                        médicos.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Badge
                        variant="outline"
                        className="px-3 py-1 text-xs font-medium"
                    >
                        {customer?.type === 'empresa'
                            ? 'Cuenta Empresa / Institucional'
                            : 'Cuenta Paciente'}
                    </Badge>
                </div>
            </div>

            {/* Filters Bar */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="relative">
                    <Search className="absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Buscar por código, paciente o palabra clave..."
                        className="pr-8 pl-8"
                        value={search}
                        onChange={(e) =>
                            handleSearchInputChange(e.target.value)
                        }
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                debouncedStreamSearch.cancel();
                                runStreamSearch({
                                    search,
                                    status: statusFilter,
                                    category_id: categoryFilter,
                                    date_from: dateFrom,
                                    date_to: dateTo,
                                });
                            }
                        }}
                    />
                    {isSearching ? (
                        <Loader2 className="absolute top-2.5 right-2.5 h-4 w-4 animate-spin text-primary" />
                    ) : search ? (
                        <button
                            type="button"
                            onClick={() => handleSearchInputChange('')}
                            className="absolute top-2.5 right-2.5 text-muted-foreground hover:text-foreground"
                            title="Limpiar búsqueda"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    ) : null}
                </div>

                <Select
                    value={statusFilter}
                    onValueChange={(val) => handleFilterChange('status', val)}
                >
                    <SelectTrigger>
                        <SelectValue placeholder="Estado del estudio" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">Todos los estados</SelectItem>
                        <SelectItem value="received">Recibido</SelectItem>
                        <SelectItem value="macroscopic_review">
                            Revisión Macroscópica
                        </SelectItem>
                        <SelectItem value="processing">
                            Procesamiento
                        </SelectItem>
                        <SelectItem value="microscopic_review">
                            Revisión Microscópica
                        </SelectItem>
                        <SelectItem value="finalized">Finalizado</SelectItem>
                        <SelectItem value="delivered">Entregado</SelectItem>
                    </SelectContent>
                </Select>

                <Select
                    value={categoryFilter}
                    onValueChange={(val) =>
                        handleFilterChange('category_id', val)
                    }
                >
                    <SelectTrigger>
                        <SelectValue placeholder="Categoría" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">
                            Todas las categorías
                        </SelectItem>
                        {categories.map((cat) => (
                            <SelectItem key={cat.id} value={String(cat.id)}>
                                {cat.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                <Input
                    type="date"
                    value={dateFrom}
                    onChange={(e) =>
                        handleFilterChange('date_from', e.target.value)
                    }
                    title="Desde fecha de recepción"
                />

                <Input
                    type="date"
                    value={dateTo}
                    onChange={(e) =>
                        handleFilterChange('date_to', e.target.value)
                    }
                    title="Hasta fecha de recepción"
                />
            </div>

            {/* Specimens List / Table */}
            <div className="rounded-md border bg-card">
                {displayedRows.length > 0 || isSearching ? (
                    <div className="overflow-x-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-[170px]">
                                        Código
                                    </TableHead>
                                    <TableHead>Paciente</TableHead>
                                    <TableHead>
                                        Tipo de Muestra - Análisis
                                    </TableHead>
                                    <TableHead className="min-w-[260px]">
                                        Palabras Clave (contexto)
                                    </TableHead>
                                    <TableHead>Fecha Recepción</TableHead>
                                    <TableHead>Estado</TableHead>
                                    <TableHead className="text-right">
                                        Acciones
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {displayedRows.map((specimen) => {
                                    const isFinalized = [
                                        'finalized',
                                        'delivered',
                                    ].includes(specimen.status);
                                    const canDownload =
                                        isFinalized &&
                                        Boolean(specimen.report_id);
                                    const patient =
                                        specimen.customer_relation ||
                                        specimen.customerRelation;
                                    const patientAge =
                                        patient?.formatted_age ||
                                        (patient?.age != null
                                            ? `${patient.age} ${
                                                  patient.age_unit === 'months'
                                                      ? 'meses'
                                                      : patient.age_unit ===
                                                          'days'
                                                        ? 'días'
                                                        : 'años'
                                              }`
                                            : null);

                                    return (
                                        <TableRow
                                            key={specimen.id}
                                            className="transition-colors hover:bg-muted/40"
                                        >
                                            {/* Sequence Code */}
                                            <TableCell>
                                                <div className="flex flex-col gap-0.5">
                                                    <span className="font-mono text-xs font-semibold text-primary">
                                                        {specimen.sequence_code}
                                                    </span>
                                                    {specimen.report
                                                        ?.is_positive ===
                                                    'positive' ? (
                                                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                                                            <Flag
                                                                className="h-3 w-3 shrink-0 fill-red-500 text-red-600"
                                                                aria-hidden="true"
                                                            />
                                                            Positivo
                                                        </span>
                                                    ) : specimen.report
                                                          ?.is_positive ===
                                                      'negative' ? (
                                                        <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                                            Negativo
                                                        </span>
                                                    ) : specimen.report
                                                          ?.is_positive ===
                                                      'non_diagnostic' ? (
                                                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                                            <CircleMinus
                                                                className="h-3 w-3 shrink-0"
                                                                aria-hidden="true"
                                                            />
                                                            No diagnóstico
                                                        </span>
                                                    ) : null}
                                                </div>
                                            </TableCell>

                                            {/* Patient info */}
                                            <TableCell>
                                                <div className="flex flex-col">
                                                    <span className="text-sm font-medium text-foreground">
                                                        {patient?.name || 'N/A'}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground">
                                                        {patient?.id_number
                                                            ? `ID: ${patient.id_number}`
                                                            : ''}
                                                        {patientAge
                                                            ? ` • ${patientAge}`
                                                            : ''}
                                                    </span>
                                                </div>
                                            </TableCell>

                                            {/* Specimen Type - Analysis */}
                                            <TableCell>
                                                <div className="flex flex-col gap-0.5">
                                                    {(() => {
                                                        const names: string[] =
                                                            [];
                                                        const seenNames =
                                                            new Set<string>();

                                                        const addName = (
                                                            name?:
                                                                | string
                                                                | null,
                                                        ) => {
                                                            const trimmed =
                                                                name?.trim();
                                                            if (
                                                                trimmed &&
                                                                !seenNames.has(
                                                                    trimmed.toLowerCase(),
                                                                )
                                                            ) {
                                                                seenNames.add(
                                                                    trimmed.toLowerCase(),
                                                                );
                                                                names.push(
                                                                    trimmed,
                                                                );
                                                            }
                                                        };

                                                        if (
                                                            Array.isArray(
                                                                specimen.examinations,
                                                            )
                                                        ) {
                                                            specimen.examinations.forEach(
                                                                (e: any) =>
                                                                    addName(
                                                                        e?.name,
                                                                    ),
                                                            );
                                                        }

                                                        if (
                                                            Array.isArray(
                                                                specimen.specimenExaminations,
                                                            )
                                                        ) {
                                                            specimen.specimenExaminations.forEach(
                                                                (se: any) =>
                                                                    addName(
                                                                        se
                                                                            ?.examination
                                                                            ?.name ||
                                                                            se?.name,
                                                                    ),
                                                            );
                                                        }

                                                        if (
                                                            Array.isArray(
                                                                specimen.specimen_examinations,
                                                            )
                                                        ) {
                                                            specimen.specimen_examinations.forEach(
                                                                (se: any) =>
                                                                    addName(
                                                                        se
                                                                            ?.examination
                                                                            ?.name ||
                                                                            se?.name,
                                                                    ),
                                                            );
                                                        }

                                                        if (
                                                            names.length ===
                                                                0 &&
                                                            specimen.examination
                                                                ?.name
                                                        ) {
                                                            addName(
                                                                specimen
                                                                    .examination
                                                                    .name,
                                                            );
                                                        }

                                                        const typeName =
                                                            specimen.type
                                                                ?.name ||
                                                            'Estudio Patológico';
                                                        const analysisText =
                                                            names.length > 0
                                                                ? names.join(
                                                                      ', ',
                                                                  )
                                                                : null;

                                                        return (
                                                            <div className="text-xs">
                                                                <span className="font-semibold text-foreground">
                                                                    {typeName}
                                                                </span>
                                                                {analysisText && (
                                                                    <span className="text-muted-foreground">
                                                                        {' - '}
                                                                        <span className="font-medium text-primary">
                                                                            {
                                                                                analysisText
                                                                            }
                                                                        </span>
                                                                    </span>
                                                                )}
                                                            </div>
                                                        );
                                                    })()}
                                                    {specimen.category
                                                        ?.name && (
                                                        <span className="text-[10px] text-muted-foreground">
                                                            {
                                                                specimen
                                                                    .category
                                                                    .name
                                                            }
                                                        </span>
                                                    )}
                                                </div>
                                            </TableCell>

                                            {/* Keyword Context */}
                                            <TableCell>
                                                <div className="flex flex-col gap-1 py-0.5">
                                                    <p className="text-xs leading-relaxed text-muted-foreground">
                                                        <HighlightKeyword
                                                            text={
                                                                specimen.keyword_context ||
                                                                'Sin observaciones registradas'
                                                            }
                                                            term={
                                                                activeSearchTerm
                                                            }
                                                        />
                                                    </p>
                                                    {specimen.matched_field && (
                                                        <div>
                                                            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                                                {
                                                                    specimen.matched_field
                                                                }
                                                            </span>
                                                        </div>
                                                    )}
                                                </div>
                                            </TableCell>

                                            {/* Received date */}
                                            <TableCell className="text-xs text-muted-foreground">
                                                {specimen.received_at
                                                    ? new Date(
                                                          specimen.received_at,
                                                      ).toLocaleDateString(
                                                          'es-HN',
                                                          {
                                                              day: '2-digit',
                                                              month: 'short',
                                                              year: 'numeric',
                                                          },
                                                      )
                                                    : 'N/A'}
                                            </TableCell>

                                            {/* Status Badge */}
                                            <TableCell>
                                                <Badge
                                                    variant="outline"
                                                    className={`border text-xs font-medium ${
                                                        STATUS_VARIANTS[
                                                            specimen.status
                                                        ] ||
                                                        'bg-muted text-foreground'
                                                    }`}
                                                >
                                                    {specimen.status_label ||
                                                        STATUS_LABELS[
                                                            specimen.status
                                                        ] ||
                                                        specimen.status}
                                                </Badge>
                                            </TableCell>

                                            {/* Actions */}
                                            <TableCell className="text-right">
                                                <div className="flex items-center justify-end gap-1.5">
                                                    {/* View Detail Button */}
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        asChild
                                                        className="h-8 text-xs text-muted-foreground hover:text-foreground"
                                                    >
                                                        <Link
                                                            href={
                                                                show(
                                                                    specimen.sequence_code,
                                                                ).url
                                                            }
                                                        >
                                                            <Eye className="mr-1 h-3.5 w-3.5" />
                                                            Detalles
                                                        </Link>
                                                    </Button>

                                                    {/* Download PDF Button */}
                                                    {canDownload ? (
                                                        <Button
                                                            size="sm"
                                                            asChild
                                                            className="h-8 bg-emerald-600 text-xs font-medium text-white hover:bg-emerald-700"
                                                        >
                                                            <a
                                                                href={
                                                                    report(
                                                                        specimen.sequence_code,
                                                                    ).url
                                                                }
                                                                download
                                                                target="_blank"
                                                                rel="noreferrer"
                                                            >
                                                                <Download className="mr-1 h-3.5 w-3.5" />
                                                                Reporte
                                                            </a>
                                                        </Button>
                                                    ) : (
                                                        <Tooltip>
                                                            <TooltipTrigger
                                                                asChild
                                                            >
                                                                <span>
                                                                    <Button
                                                                        size="sm"
                                                                        variant="outline"
                                                                        disabled
                                                                        className="h-8 text-xs text-muted-foreground opacity-60"
                                                                    >
                                                                        <Clock className="mr-1 h-3.5 w-3.5" />
                                                                        En
                                                                        Proceso
                                                                    </Button>
                                                                </span>
                                                            </TooltipTrigger>
                                                            <TooltipContent>
                                                                <p className="text-xs">
                                                                    El informe
                                                                    diagnóstico
                                                                    estará
                                                                    disponible
                                                                    una vez que
                                                                    el patólogo
                                                                    finalice el
                                                                    análisis.
                                                                </p>
                                                            </TooltipContent>
                                                        </Tooltip>
                                                    )}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}

                                {isSearching &&
                                    Array.from({
                                        length: Math.max(
                                            1,
                                            5 - displayedRows.length,
                                        ),
                                    }).map((_, idx) => (
                                        <TableRow key={`skeleton-${idx}`}>
                                            <TableCell>
                                                <Skeleton className="h-4 w-28" />
                                            </TableCell>
                                            <TableCell>
                                                <Skeleton className="h-4 w-32" />
                                            </TableCell>
                                            <TableCell>
                                                <Skeleton className="h-4 w-36" />
                                            </TableCell>
                                            <TableCell>
                                                <Skeleton className="h-4 w-56" />
                                            </TableCell>
                                            <TableCell>
                                                <Skeleton className="h-4 w-24" />
                                            </TableCell>
                                            <TableCell>
                                                <Skeleton className="h-5 w-20 rounded-full" />
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <Skeleton className="ml-auto h-8 w-24" />
                                            </TableCell>
                                        </TableRow>
                                    ))}
                            </TableBody>
                        </Table>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center p-12 text-center">
                        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/60">
                            <FileText className="h-7 w-7 text-muted-foreground" />
                        </div>
                        <h3 className="text-base font-semibold text-foreground">
                            No se encontraron muestras
                        </h3>
                        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                            {hasActiveFilters
                                ? 'No hay estudios que coincidan con los filtros aplicados. Intente limpiarlos para ver todos los resultados.'
                                : 'Actualmente no tiene muestras o estudios registrados en su cuenta.'}
                        </p>
                        {hasActiveFilters && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={clearFilters}
                                className="mt-4 text-xs"
                            >
                                Limpiar filtros
                            </Button>
                        )}
                    </div>
                )}
            </div>

            {/* Pagination */}
            {isStreamingMode ? (
                <Pagination
                    links={streamPaginationLinks}
                    meta={streamMeta}
                    onPageChange={(page) => setStreamPage(Number(page))}
                />
            ) : (
                <Pagination
                    links={specimens.links}
                    meta={{
                        from: specimens.from,
                        to: specimens.to,
                        total: specimens.total,
                    }}
                />
            )}
        </div>
    );
}
