import { Head, Link } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowRight,
    Check,
    CheckCircle2,
    ChevronLeft,
    Download,
    FileSpreadsheet,
    Info,
    Link2,
    Loader2,
    Microscope,
    Pause,
    Play,
    RefreshCw,
    Upload,
    UserPlus,
    Users,
    X,
    XCircle,
} from 'lucide-react';
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { toast } from 'sonner';
import { index as systemSettingsIndex } from '@/actions/App/Http/Controllers/SettingController';
import {
    cleanup as cleanupImport,
    processChunk,
    upload as uploadImport,
} from '@/actions/App/Http/Controllers/Settings/SpecimenImportController';
import { index as specimensIndex } from '@/actions/App/Http/Controllers/SpecimenController';
import { FormCombobox } from '@/components/form-combobox';
import Heading from '@/components/heading';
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
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';

interface SpecimenTypeOption {
    id: number;
    name: string;
    requires_report: boolean;
}

interface ExaminationOption {
    id: number;
    specimen_type: number;
    name: string;
}

interface CategoryOption {
    id: number;
    name: string;
}

interface ReferrerOption {
    id: number;
    name: string;
}

interface PriorityOption {
    id: number;
    name: string;
    color: string;
    order: number;
}

interface Props {
    specimenTypes: SpecimenTypeOption[];
    examinations: ExaminationOption[];
    categories: CategoryOption[];
    referrers: ReferrerOption[];
    priorities: PriorityOption[];
    defaults: {
        specimen_type_id: string;
        examination_id: string;
        specimen_category_id: string;
        referrer_id: string;
        priority_id: string;
    };
}

interface UploadResult {
    token: string;
    headers: string[];
    total_rows: number;
    preview_rows: (string | null)[][];
}

interface ImportIssue {
    row: number;
    type: 'duplicate' | 'error';
    sequence_code: string;
    customer_name: string;
    message: string;
}

interface MappingField {
    key:
        | 'sequence_code'
        | 'customer_name'
        | 'customer_rtn'
        | 'customer_type'
        | 'date'
        | 'row_status';
    label: string;
    required: boolean;
    aliases: string[];
}

const MAPPING_FIELDS: MappingField[] = [
    {
        key: 'sequence_code',
        label: 'Número de Muestra (Código)',
        required: true,
        aliases: [
            'numero muestra',
            'número muestra',
            'numero de muestra',
            'número de muestra',
            'sequence_code',
            'codigo',
            'código',
            'muestra',
        ],
    },
    {
        key: 'customer_name',
        label: 'Paciente (Cliente de la muestra)',
        required: true,
        aliases: [
            'paciente',
            'nombre del cliente',
            'nombre cliente',
            'nombre',
            'cliente',
            'customer',
        ],
    },
    {
        key: 'customer_rtn',
        label: 'RTN / Identidad (Opcional)',
        required: false,
        aliases: ['rtn', 'identidad', 'id_number', 'dni', 'rtn/identidad'],
    },
    {
        key: 'customer_type',
        label: 'Tipo Cliente (Opcional)',
        required: false,
        aliases: ['tipo cliente', 'tipo_cliente', 'tipo de cliente', 'type'],
    },
    {
        key: 'date',
        label: 'Fecha (Opcional)',
        required: false,
        aliases: ['fecha', 'date', 'fecha muestra', 'created_at'],
    },
    {
        key: 'row_status',
        label: 'Estado en Archivo (Opcional)',
        required: false,
        aliases: ['estado', 'status'],
    },
];

const SPECIMEN_STATUS_OPTIONS = [
    { value: 'finalized', label: 'Finalizada (Por defecto)' },
    { value: 'received', label: 'Recibida' },
    { value: 'macroscopic_review', label: 'Revisión Macroscópica' },
    { value: 'processing', label: 'En Proceso' },
    { value: 'microscopic_review', label: 'Revisión Microscópica' },
    { value: 'delivered', label: 'Entregada' },
];

const CHUNK_SIZE = 500;

export default function SpecimensImport({
    specimenTypes,
    examinations,
    categories,
    referrers,
    priorities,
    defaults,
}: Props) {
    const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

    // Connected specimen defaults
    const [specimenTypeId, setSpecimenTypeId] = useState<string>(
        defaults.specimen_type_id,
    );
    const [examinationId, setExaminationId] = useState<string>(
        defaults.examination_id,
    );
    const [categoryId, setCategoryId] = useState<string>(
        defaults.specimen_category_id,
    );
    const [referrerId, setReferrerId] = useState<string>(defaults.referrer_id);
    const [priorityId, setPriorityId] = useState<string>(defaults.priority_id);
    const [specimenStatus, setSpecimenStatus] = useState<string>('finalized');
    const [duplicateMode, setDuplicateMode] = useState<
        'skip' | 'update' | 'error'
    >('skip');
    const [skipInactive, setSkipInactive] = useState<boolean>(false);
    const [useExcelDateForCreatedAt, setUseExcelDateForCreatedAt] =
        useState<boolean>(true);

    // Upload & mapping state
    const [fileName, setFileName] = useState<string | null>(null);
    const [dragActive, setDragActive] = useState<boolean>(false);
    const [isUploading, setIsUploading] = useState<boolean>(false);
    const [uploadData, setUploadData] = useState<UploadResult | null>(null);
    const [mapping, setMapping] = useState<Record<string, string>>({});

    // Chunked import execution state
    const [paused, setPaused] = useState<boolean>(false);
    const [processedCount, setProcessedCount] = useState<number>(0);
    const [createdSpecimens, setCreatedSpecimens] = useState<number>(0);
    const [updatedSpecimens, setUpdatedSpecimens] = useState<number>(0);
    const [createdCustomers, setCreatedCustomers] = useState<number>(0);
    const [matchedCustomers, setMatchedCustomers] = useState<number>(0);
    const [skippedDuplicates, setSkippedDuplicates] = useState<number>(0);
    const [skippedInactive, setSkippedInactive] = useState<number>(0);
    const [failedRows, setFailedRows] = useState<number>(0);
    const [issues, setIssues] = useState<ImportIssue[]>([]);

    // Confirmation dialogs
    const [showResetDialog, setShowResetDialog] = useState<boolean>(false);
    const [showCancelDialog, setShowCancelDialog] = useState<boolean>(false);

    const pausedRef = useRef<boolean>(false);
    const cancelledRef = useRef<boolean>(false);
    const offsetRef = useRef<number>(0);

    // Filtered examinations connected to the selected specimen type
    const filteredExaminations = useMemo(() => {
        if (!specimenTypeId) {
            return [];
        }

        return examinations.filter(
            (exam) => exam.specimen_type.toString() === specimenTypeId,
        );
    }, [examinations, specimenTypeId]);

    const handleSpecimenTypeChange = (newTypeId: string) => {
        setSpecimenTypeId(newTypeId);
        const matchingExams = examinations.filter(
            (exam) => exam.specimen_type.toString() === newTypeId,
        );
        setExaminationId(
            matchingExams.length > 0 ? matchingExams[0].id.toString() : '',
        );
    };

    const specimenTypeOptions = useMemo(
        () =>
            specimenTypes.map((type) => ({
                label: type.name,
                value: type.id.toString(),
            })),
        [specimenTypes],
    );

    const examinationOptions = useMemo(
        () =>
            filteredExaminations.map((exam) => ({
                label: exam.name,
                value: exam.id.toString(),
            })),
        [filteredExaminations],
    );

    const categoryOptions = useMemo(
        () =>
            categories.map((cat) => ({
                label: cat.name,
                value: cat.id.toString(),
            })),
        [categories],
    );

    const referrerOptions = useMemo(
        () =>
            referrers.map((ref) => ({
                label: ref.name,
                value: ref.id.toString(),
            })),
        [referrers],
    );

    const priorityOptions = useMemo(
        () =>
            priorities.map((p) => ({
                label: p.name,
                value: p.id.toString(),
                color: p.color,
            })),
        [priorities],
    );

    const selectedTypeName =
        specimenTypes.find((t) => t.id.toString() === specimenTypeId)?.name ??
        '';
    const selectedExamName =
        filteredExaminations.find((e) => e.id.toString() === examinationId)
            ?.name ?? '';

    const cleanupRemoteFile = useCallback(async (token?: string | null) => {
        if (!token) {
            return;
        }

        const csrfToken = document
            .querySelector('meta[name="csrf-token"]')
            ?.getAttribute('content');

        try {
            await fetch(cleanupImport(token).url, {
                method: 'DELETE',
                headers: {
                    'X-CSRF-TOKEN': csrfToken || '',
                    Accept: 'application/json',
                },
            });
        } catch {
            // Best-effort cleanup
        }
    }, []);

    const doReset = useCallback(async () => {
        if (uploadData?.token) {
            await cleanupRemoteFile(uploadData.token);
        }

        setStep(1);
        setFileName(null);
        setUploadData(null);
        setMapping({});
        setPaused(false);
        setProcessedCount(0);
        setCreatedSpecimens(0);
        setUpdatedSpecimens(0);
        setCreatedCustomers(0);
        setMatchedCustomers(0);
        setSkippedDuplicates(0);
        setSkippedInactive(0);
        setFailedRows(0);
        setIssues([]);

        pausedRef.current = false;
        cancelledRef.current = false;
        offsetRef.current = 0;
    }, [uploadData, cleanupRemoteFile]);

    const autoMapHeaders = (headers: string[]) => {
        const normalizedHeaders = headers.map((h) =>
            h.trim().toLowerCase().replace(/\s+/g, ' '),
        );
        const nextMapping: Record<string, string> = {};

        MAPPING_FIELDS.forEach((field) => {
            // Exact alias match first
            let idx = normalizedHeaders.findIndex((h) =>
                field.aliases.includes(h),
            );

            // Fallback partial match
            if (idx === -1) {
                idx = normalizedHeaders.findIndex((h) =>
                    field.aliases.some(
                        (alias) => h !== '' && h.includes(alias),
                    ),
                );
            }

            if (idx !== -1) {
                nextMapping[field.key] = String(idx);
            }
        });

        setMapping(nextMapping);
    };

    const handleFileUpload = async (fileToUpload: File) => {
        setIsUploading(true);
        setFileName(fileToUpload.name);

        const formData = new FormData();
        formData.append('file', fileToUpload);

        const csrfToken = document
            .querySelector('meta[name="csrf-token"]')
            ?.getAttribute('content');

        try {
            const response = await fetch(uploadImport().url, {
                method: 'POST',
                headers: {
                    'X-CSRF-TOKEN': csrfToken || '',
                    Accept: 'application/json',
                },
                body: formData,
            });

            const data = await response.json();

            if (!response.ok) {
                toast.error(
                    data.error ||
                        'Error al leer el archivo. Verifique el formato.',
                );
                setFileName(null);

                return;
            }

            setUploadData(data);
            autoMapHeaders(data.headers);
            setStep(2);
            toast.success(
                `Archivo preparado: ${data.total_rows.toLocaleString()} filas detectadas.`,
            );
        } catch {
            toast.error('No se pudo cargar el archivo.');
            setFileName(null);
        } finally {
            setIsUploading(false);
        }
    };

    const handleDrag = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();

        if (e.type === 'dragenter' || e.type === 'dragover') {
            setDragActive(true);
        } else if (e.type === 'dragleave') {
            setDragActive(false);
        }
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setDragActive(false);

        const droppedFile = e.dataTransfer.files?.[0];

        if (!droppedFile) {
            return;
        }

        const ext = droppedFile.name.split('.').pop()?.toLowerCase();

        if (!['csv', 'xlsx', 'xls', 'ods'].includes(ext || '')) {
            toast.error(
                'Formato de archivo no válido. Use CSV, XLSX, XLS o ODS.',
            );

            return;
        }

        handleFileUpload(droppedFile);
    };

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const selectedFile = e.target.files?.[0];

        if (selectedFile) {
            handleFileUpload(selectedFile);
        }
    };

    const missingRequiredMappings = useMemo(
        () =>
            MAPPING_FIELDS.filter(
                (field) =>
                    field.required &&
                    (mapping[field.key] === undefined ||
                        mapping[field.key] === ''),
            ),
        [mapping],
    );

    const hasMissingDefaults =
        !specimenTypeId ||
        !examinationId ||
        !categoryId ||
        !referrerId ||
        !priorityId;

    const canStartImport =
        missingRequiredMappings.length === 0 && !hasMissingDefaults;

    const runChunkLoop = useCallback(
        async (startOffset: number, activeUpload: UploadResult) => {
            const csrfToken = document
                .querySelector('meta[name="csrf-token"]')
                ?.getAttribute('content');

            const mappingPayload: Record<string, number | null> = {
                sequence_code: Number(mapping.sequence_code),
                customer_name: Number(mapping.customer_name),
                customer_rtn:
                    mapping.customer_rtn !== undefined &&
                    mapping.customer_rtn !== ''
                        ? Number(mapping.customer_rtn)
                        : null,
                customer_type:
                    mapping.customer_type !== undefined &&
                    mapping.customer_type !== ''
                        ? Number(mapping.customer_type)
                        : null,
                date:
                    mapping.date !== undefined && mapping.date !== ''
                        ? Number(mapping.date)
                        : null,
                row_status:
                    mapping.row_status !== undefined &&
                    mapping.row_status !== ''
                        ? Number(mapping.row_status)
                        : null,
            };

            let currentOffset = startOffset;

            while (currentOffset < activeUpload.total_rows) {
                if (cancelledRef.current) {
                    await cleanupRemoteFile(activeUpload.token);
                    setStep(4);

                    return;
                }

                if (pausedRef.current) {
                    return;
                }

                try {
                    const response = await fetch(processChunk().url, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-CSRF-TOKEN': csrfToken || '',
                            Accept: 'application/json',
                        },
                        body: JSON.stringify({
                            token: activeUpload.token,
                            offset: currentOffset,
                            limit: CHUNK_SIZE,
                            specimen_type_id: Number(specimenTypeId),
                            examination_id: Number(examinationId),
                            specimen_category_id: Number(categoryId),
                            referrer_id: Number(referrerId),
                            priority_id: Number(priorityId),
                            status: specimenStatus,
                            duplicate_mode: duplicateMode,
                            skip_duplicates: duplicateMode === 'skip',
                            skip_inactive: skipInactive,
                            use_excel_date_for_created_at:
                                useExcelDateForCreatedAt,
                            mapping: mappingPayload,
                        }),
                    });

                    const data = await response.json();

                    if (!response.ok) {
                        toast.error(
                            data.error ||
                                'Error al procesar un lote de importación.',
                        );
                        setPaused(true);
                        pausedRef.current = true;

                        return;
                    }

                    const batchProcessed = Number(data.processed || 0);
                    setProcessedCount((prev) => prev + batchProcessed);
                    setCreatedSpecimens(
                        (prev) => prev + Number(data.created_specimens || 0),
                    );
                    setUpdatedSpecimens(
                        (prev) => prev + Number(data.updated_specimens || 0),
                    );
                    setCreatedCustomers(
                        (prev) => prev + Number(data.created_customers || 0),
                    );
                    setMatchedCustomers(
                        (prev) => prev + Number(data.matched_customers || 0),
                    );
                    setSkippedDuplicates(
                        (prev) => prev + Number(data.skipped_duplicates || 0),
                    );
                    setSkippedInactive(
                        (prev) => prev + Number(data.skipped_inactive || 0),
                    );
                    setFailedRows(
                        (prev) => prev + Number(data.failed_rows || 0),
                    );

                    if (Array.isArray(data.issues) && data.issues.length > 0) {
                        setIssues((prev) =>
                            [...data.issues, ...prev].slice(0, 5000),
                        );
                    }

                    currentOffset += CHUNK_SIZE;
                    offsetRef.current = currentOffset;

                    if (batchProcessed === 0) {
                        break;
                    }
                } catch {
                    toast.error(
                        'Error de red durante la importación. Importación pausada.',
                    );
                    setPaused(true);
                    pausedRef.current = true;

                    return;
                }
            }

            if (cancelledRef.current) {
                await cleanupRemoteFile(activeUpload.token);
                setStep(4);

                return;
            }

            await cleanupRemoteFile(activeUpload.token);
            setStep(4);
            toast.success('Importación de muestras finalizada.');
        },
        [
            mapping,
            specimenTypeId,
            examinationId,
            categoryId,
            referrerId,
            priorityId,
            specimenStatus,
            duplicateMode,
            skipInactive,
            useExcelDateForCreatedAt,
            cleanupRemoteFile,
        ],
    );

    const startImport = () => {
        if (!uploadData || !canStartImport) {
            toast.error(
                'Complete la configuración y el mapeo de columnas obligatorias.',
            );

            return;
        }

        setStep(3);
        setPaused(false);
        setProcessedCount(0);
        setCreatedSpecimens(0);
        setUpdatedSpecimens(0);
        setCreatedCustomers(0);
        setMatchedCustomers(0);
        setSkippedDuplicates(0);
        setSkippedInactive(0);
        setFailedRows(0);
        setIssues([]);

        pausedRef.current = false;
        cancelledRef.current = false;
        offsetRef.current = 0;

        void runChunkLoop(0, uploadData);
    };

    const handlePause = () => {
        setPaused(true);
        pausedRef.current = true;
    };

    const handleResume = () => {
        if (!uploadData) {
            return;
        }

        setPaused(false);
        pausedRef.current = false;
        void runChunkLoop(offsetRef.current, uploadData);
    };

    const handleConfirmCancel = async () => {
        setShowCancelDialog(false);
        cancelledRef.current = true;
        await cleanupRemoteFile(uploadData?.token);
        setStep(4);
    };

    const progressPercent =
        uploadData && uploadData.total_rows > 0
            ? Math.min(
                  100,
                  Math.round((processedCount / uploadData.total_rows) * 100),
              )
            : 0;

    useEffect(() => {
        if (typeof document === 'undefined') {
            return;
        }

        if (step === 3) {
            document.title = `${progressPercent}% — Importando Muestras`;
        }
    }, [step, progressPercent]);

    const downloadIssuesCsv = () => {
        if (issues.length === 0) {
            return;
        }

        const headers = [
            'Fila',
            'Tipo',
            'Número de Muestra',
            'Cliente / Paciente',
            'Detalle',
        ];
        const rows = issues.map((issue) => [
            issue.row,
            issue.type === 'duplicate' ? 'Duplicado omitido' : 'Error',
            issue.sequence_code,
            issue.customer_name,
            issue.message,
        ]);

        const csvContent =
            'data:text/csv;charset=utf-8,\uFEFF' +
            [
                headers.join(','),
                ...rows.map((r) =>
                    r
                        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
                        .join(','),
                ),
            ].join('\n');

        const link = document.createElement('a');
        link.setAttribute('href', encodeURI(csvContent));
        link.setAttribute(
            'download',
            `incidencias_importacion_muestras_${new Date().toISOString().slice(0, 10)}.csv`,
        );
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <>
            <Head title="Importar Muestras" />

            <div className="mx-auto flex h-full w-full max-w-5xl flex-1 flex-col gap-6 p-6">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                    <Heading
                        variant="small"
                        title="Importar Muestras desde Excel"
                        description="Importe códigos históricos de muestras y vincúlelos a clientes existentes o nuevos (sin generar facturas) para buscarlos desde el tablero Kanban."
                    />
                    <Button variant="outline" size="sm" asChild>
                        <Link href={systemSettingsIndex().url}>
                            <ChevronLeft className="mr-1.5 h-4 w-4" />
                            Volver a Ajustes del Sistema
                        </Link>
                    </Button>
                </div>

                {/* Stepper */}
                <div className="flex items-center justify-between rounded-lg border bg-muted/40 p-4">
                    {[
                        { number: 1, label: 'Subir archivo' },
                        { number: 2, label: 'Configurar y mapear' },
                        { number: 3, label: 'Importando' },
                        { number: 4, label: 'Resultado' },
                    ].map((s) => (
                        <div key={s.number} className="flex items-center gap-2">
                            <div
                                className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition-all ${
                                    step === s.number
                                        ? 'bg-primary text-primary-foreground shadow'
                                        : step > s.number
                                          ? 'bg-emerald-600 text-white'
                                          : 'border bg-card text-muted-foreground'
                                }`}
                            >
                                {step > s.number ? (
                                    <Check className="h-4 w-4" />
                                ) : (
                                    s.number
                                )}
                            </div>
                            <span
                                className={`hidden text-xs font-medium sm:inline ${
                                    step === s.number
                                        ? 'font-semibold text-primary'
                                        : 'text-muted-foreground'
                                }`}
                            >
                                {s.label}
                            </span>
                        </div>
                    ))}
                </div>

                {/* Connected Specimen Defaults Card (shown in Step 1 and Step 2) */}
                {(step === 1 || step === 2) && (
                    <Card>
                        <CardHeader className="pb-4">
                            <CardTitle className="flex items-center gap-2 text-base">
                                <Microscope className="h-4 w-4 text-primary" />
                                Valores por Defecto para las Muestras Importadas
                            </CardTitle>
                            <CardDescription>
                                Seleccione el Tipo de Muestra, su Análisis
                                conectado y la Categoría que se asignarán a
                                todas las muestras creadas. No se creará ninguna
                                factura.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                <div className="grid gap-2">
                                    <Label>Tipo de Muestra *</Label>
                                    <FormCombobox
                                        options={specimenTypeOptions}
                                        value={specimenTypeId}
                                        onChange={handleSpecimenTypeChange}
                                        placeholder="Seleccionar tipo de muestra"
                                    />
                                </div>

                                <div className="grid gap-2">
                                    <div className="flex items-center justify-between gap-2">
                                        <Label>Análisis / Examen *</Label>
                                        {specimenTypeId && (
                                            <Badge
                                                variant="secondary"
                                                className="inline-flex items-center gap-1 rounded-full px-2 py-0 text-[10px]"
                                            >
                                                <Link2 className="h-3 w-3 text-primary" />
                                                {filteredExaminations.length}{' '}
                                                disponibles
                                            </Badge>
                                        )}
                                    </div>
                                    <FormCombobox
                                        options={examinationOptions}
                                        value={examinationId}
                                        onChange={setExaminationId}
                                        placeholder={
                                            specimenTypeId
                                                ? 'Seleccionar análisis'
                                                : 'Seleccione un tipo primero'
                                        }
                                        disabled={
                                            !specimenTypeId ||
                                            filteredExaminations.length === 0
                                        }
                                        emptyMessage="Este tipo de muestra no tiene análisis activos."
                                    />
                                </div>

                                <div className="grid gap-2">
                                    <Label>Categoría de Muestra *</Label>
                                    <Select
                                        value={categoryId}
                                        onValueChange={setCategoryId}
                                    >
                                        <SelectTrigger className="h-10 w-full">
                                            <SelectValue placeholder="Seleccionar categoría" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {categoryOptions.map((cat) => (
                                                <SelectItem
                                                    key={cat.value}
                                                    value={cat.value}
                                                >
                                                    {cat.label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            {specimenTypeId &&
                                filteredExaminations.length === 0 && (
                                    <div className="flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                                        <AlertTriangle className="h-4 w-4 shrink-0" />
                                        <span>
                                            El tipo de muestra{' '}
                                            <strong>{selectedTypeName}</strong>{' '}
                                            no tiene análisis activos asociados.
                                            Seleccione otro tipo de muestra.
                                        </span>
                                    </div>
                                )}

                            <div className="grid grid-cols-1 gap-4 border-t pt-4 md:grid-cols-3">
                                <div className="grid gap-2">
                                    <Label>Remitente por Defecto *</Label>
                                    <FormCombobox
                                        options={referrerOptions}
                                        value={referrerId}
                                        onChange={setReferrerId}
                                        placeholder="Seleccionar remitente"
                                    />
                                </div>

                                <div className="grid gap-2">
                                    <Label>Prioridad *</Label>
                                    <FormCombobox
                                        options={priorityOptions}
                                        value={priorityId}
                                        onChange={setPriorityId}
                                        placeholder="Seleccionar prioridad"
                                    />
                                </div>

                                <div className="grid gap-2">
                                    <Label>Estado Inicial</Label>
                                    <Select
                                        value={specimenStatus}
                                        onValueChange={setSpecimenStatus}
                                    >
                                        <SelectTrigger className="h-10 w-full">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {SPECIMEN_STATUS_OPTIONS.map(
                                                (opt) => (
                                                    <SelectItem
                                                        key={opt.value}
                                                        value={opt.value}
                                                    >
                                                        {opt.label}
                                                    </SelectItem>
                                                ),
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 border-t pt-4 md:grid-cols-3">
                                <div className="flex flex-col justify-between gap-2 rounded-md border bg-card p-3">
                                    <div className="space-y-0.5">
                                        <Label className="text-xs font-medium">
                                            Si el código de muestra ya existe
                                        </Label>
                                        <p className="text-[11px] text-muted-foreground">
                                            Permite omitir o reimportar para
                                            corregir el cliente asignado
                                        </p>
                                    </div>
                                    <Select
                                        value={duplicateMode}
                                        onValueChange={(value) =>
                                            setDuplicateMode(
                                                value as
                                                    | 'skip'
                                                    | 'update'
                                                    | 'error',
                                            )
                                        }
                                    >
                                        <SelectTrigger className="h-8 w-full text-xs">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="skip">
                                                Omitir duplicado
                                            </SelectItem>
                                            <SelectItem value="update">
                                                Actualizar cliente (coincidencia
                                                exacta)
                                            </SelectItem>
                                            <SelectItem value="error">
                                                Marcar como error
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="flex items-center justify-between gap-2 rounded-md border bg-card p-3">
                                    <div className="space-y-0.5">
                                        <Label className="text-xs font-medium">
                                            Omitir filas inactivas
                                        </Label>
                                        <p className="text-[11px] text-muted-foreground">
                                            Saltar filas con Estado = Inactivo
                                        </p>
                                    </div>
                                    <Switch
                                        checked={skipInactive}
                                        onCheckedChange={setSkipInactive}
                                    />
                                </div>

                                <div className="flex items-center justify-between gap-2 rounded-md border bg-card p-3">
                                    <div className="space-y-0.5">
                                        <Label className="text-xs font-medium">
                                            Usar fecha como creación
                                        </Label>
                                        <p className="text-[11px] text-muted-foreground">
                                            Si está apagado, aparecen hoy en el
                                            Kanban
                                        </p>
                                    </div>
                                    <Switch
                                        checked={useExcelDateForCreatedAt}
                                        onCheckedChange={
                                            setUseExcelDateForCreatedAt
                                        }
                                    />
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Step 1: Upload File */}
                {step === 1 && (
                    <div
                        className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-card p-10 transition-all"
                        onDragEnter={handleDrag}
                        onDragOver={handleDrag}
                        onDragLeave={handleDrag}
                        onDrop={handleDrop}
                    >
                        <input
                            type="file"
                            id="specimen-import-file-input"
                            className="hidden"
                            accept=".csv,.xlsx,.xls,.ods"
                            onChange={handleFileSelect}
                            disabled={isUploading}
                        />

                        {isUploading ? (
                            <div className="flex flex-col items-center gap-3 text-center">
                                <Loader2 className="h-10 w-10 animate-spin text-primary" />
                                <h3 className="text-base font-semibold">
                                    Preparando archivo {fileName}...
                                </h3>
                                <p className="max-w-md text-xs text-muted-foreground">
                                    Leyendo columnas y preparando filas para
                                    importación rápida por lotes. Esto puede
                                    tardar unos segundos en archivos grandes.
                                </p>
                            </div>
                        ) : (
                            <label
                                htmlFor="specimen-import-file-input"
                                className={`flex w-full max-w-md cursor-pointer flex-col items-center gap-4 rounded-lg border p-6 text-center transition-all ${
                                    dragActive
                                        ? 'scale-[1.02] border-primary bg-primary/5'
                                        : 'border-transparent hover:bg-muted/30'
                                }`}
                            >
                                <div className="rounded-full bg-primary/10 p-4 text-primary">
                                    <Upload className="h-7 w-7" />
                                </div>
                                <div>
                                    <h3 className="text-base font-semibold">
                                        Arrastre el archivo Excel aquí
                                    </h3>
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        O haga clic para seleccionar (.xlsx,
                                        .xls, .csv, .ods)
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="pointer-events-none"
                                >
                                    Seleccionar Archivo
                                </Button>
                            </label>
                        )}
                    </div>
                )}

                {/* Step 2: Mapping & Preview */}
                {step === 2 && uploadData && (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
                            <div className="flex items-center gap-3">
                                <FileSpreadsheet className="h-5 w-5 text-primary" />
                                <div>
                                    <p className="text-sm font-medium">
                                        {fileName}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {uploadData.total_rows.toLocaleString()}{' '}
                                        filas listas • Tipo:{' '}
                                        <strong>{selectedTypeName}</strong> →{' '}
                                        <strong>{selectedExamName}</strong>
                                    </p>
                                </div>
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setShowResetDialog(true)}
                            >
                                <ChevronLeft className="mr-1 h-4 w-4" />
                                Cambiar archivo
                            </Button>
                        </div>

                        {missingRequiredMappings.length > 0 && (
                            <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                                <AlertTriangle className="h-4 w-4 shrink-0" />
                                <span>
                                    Mapee los campos obligatorios:{' '}
                                    <strong>
                                        {missingRequiredMappings
                                            .map((m) => m.label)
                                            .join(', ')}
                                    </strong>
                                </span>
                            </div>
                        )}

                        {mapping.customer_name &&
                            uploadData.headers[Number(mapping.customer_name)]
                                ?.trim()
                                .toLowerCase()
                                .includes('empresa') && (
                                <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="h-4 w-4 shrink-0" />
                                    <span>
                                        Atención: seleccionó la columna{' '}
                                        <strong>
                                            {
                                                uploadData.headers[
                                                    Number(
                                                        mapping.customer_name,
                                                    )
                                                ]
                                            }
                                        </strong>{' '}
                                        como cliente de la muestra. Si el
                                        archivo contiene una columna{' '}
                                        <strong>Paciente</strong>, asegúrese de
                                        seleccionarla en su lugar.
                                    </span>
                                </div>
                            )}

                        <Card>
                            <CardHeader className="pb-3">
                                <CardTitle className="text-base">
                                    Mapeo de Columnas
                                </CardTitle>
                                <CardDescription>
                                    El sistema buscará al cliente por RTN o por
                                    nombre exacto; si no existe, lo creará
                                    automáticamente.
                                </CardDescription>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                                    {MAPPING_FIELDS.map((field) => (
                                        <div
                                            key={field.key}
                                            className="grid gap-1.5"
                                        >
                                            <Label className="text-xs">
                                                {field.label}{' '}
                                                {field.required && (
                                                    <span className="text-destructive">
                                                        *
                                                    </span>
                                                )}
                                            </Label>
                                            <Select
                                                value={
                                                    mapping[field.key] ??
                                                    'unmapped'
                                                }
                                                onValueChange={(val) =>
                                                    setMapping((prev) => ({
                                                        ...prev,
                                                        [field.key]:
                                                            val === 'unmapped'
                                                                ? ''
                                                                : val,
                                                    }))
                                                }
                                            >
                                                <SelectTrigger className="h-9 w-full">
                                                    <SelectValue placeholder="No mapear" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="unmapped">
                                                        No mapear
                                                    </SelectItem>
                                                    {uploadData.headers.map(
                                                        (header, idx) => (
                                                            <SelectItem
                                                                key={`${header}-${idx}`}
                                                                value={String(
                                                                    idx,
                                                                )}
                                                            >
                                                                {header ||
                                                                    `Columna ${idx + 1}`}
                                                            </SelectItem>
                                                        ),
                                                    )}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>

                        {/* Live Preview Table */}
                        <div className="rounded-md border bg-card">
                            <div className="flex items-center justify-between border-b px-4 py-2.5">
                                <span className="text-xs font-semibold">
                                    Vista Previa (primeras{' '}
                                    {uploadData.preview_rows.length} filas)
                                </span>
                                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                    <Info className="h-3.5 w-3.5" /> Sin
                                    facturación
                                </span>
                            </div>
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Número de Muestra</TableHead>
                                        <TableHead>
                                            Cliente / Paciente
                                        </TableHead>
                                        <TableHead>RTN / Identidad</TableHead>
                                        <TableHead>Tipo Cliente</TableHead>
                                        <TableHead>Fecha</TableHead>
                                        <TableHead>Estado Archivo</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {uploadData.preview_rows.length > 0 ? (
                                        uploadData.preview_rows.map(
                                            (row, idx) => {
                                                const getVal = (
                                                    key: MappingField['key'],
                                                ) => {
                                                    const col = mapping[key];

                                                    if (
                                                        col === undefined ||
                                                        col === ''
                                                    ) {
                                                        return '-';
                                                    }

                                                    return (
                                                        row[Number(col)] || '-'
                                                    );
                                                };

                                                return (
                                                    <TableRow key={idx}>
                                                        <TableCell className="font-mono text-xs font-bold text-primary">
                                                            {getVal(
                                                                'sequence_code',
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-sm font-medium">
                                                            {getVal(
                                                                'customer_name',
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="font-mono text-xs">
                                                            {getVal(
                                                                'customer_rtn',
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-xs">
                                                            {getVal(
                                                                'customer_type',
                                                            )}
                                                        </TableCell>
                                                        <TableCell className="text-xs text-muted-foreground">
                                                            {getVal('date')}
                                                        </TableCell>
                                                        <TableCell className="text-xs">
                                                            {getVal(
                                                                'row_status',
                                                            )}
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            },
                                        )
                                    ) : (
                                        <TableRow>
                                            <TableCell
                                                colSpan={6}
                                                className="h-20 text-center text-muted-foreground"
                                            >
                                                No hay filas para previsualizar.
                                            </TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </div>

                        <div className="flex justify-end gap-3">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setShowResetDialog(true)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                type="button"
                                onClick={startImport}
                                disabled={!canStartImport}
                            >
                                Iniciar Importación (
                                {uploadData.total_rows.toLocaleString()} filas)
                            </Button>
                        </div>
                    </div>
                )}

                {/* Step 3 & Step 4: Progress & Results */}
                {(step === 3 || step === 4) && uploadData && (
                    <div className="space-y-4">
                        <Card>
                            <CardHeader className="pb-3">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div>
                                        <CardTitle className="flex items-center gap-2 text-base">
                                            {step === 3 ? (
                                                paused ? (
                                                    <Pause className="h-4 w-4 text-amber-500" />
                                                ) : (
                                                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                                                )
                                            ) : (
                                                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                            )}
                                            {step === 3
                                                ? paused
                                                    ? 'Importación Pausada'
                                                    : 'Importando Muestras por Lotes...'
                                                : 'Importación Finalizada'}
                                        </CardTitle>
                                        <CardDescription>
                                            {processedCount.toLocaleString()} de{' '}
                                            {uploadData.total_rows.toLocaleString()}{' '}
                                            filas procesadas ({progressPercent}
                                            %)
                                        </CardDescription>
                                    </div>

                                    {step === 3 && (
                                        <div className="flex items-center gap-2">
                                            {paused ? (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    onClick={handleResume}
                                                >
                                                    <Play className="mr-1.5 h-4 w-4" />
                                                    Reanudar
                                                </Button>
                                            ) : (
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={handlePause}
                                                >
                                                    <Pause className="mr-1.5 h-4 w-4" />
                                                    Pausar
                                                </Button>
                                            )}
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="destructive"
                                                onClick={() =>
                                                    setShowCancelDialog(true)
                                                }
                                            >
                                                <X className="mr-1.5 h-4 w-4" />
                                                Cancelar
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                                    <div
                                        className="h-full bg-primary transition-all duration-300"
                                        style={{ width: `${progressPercent}%` }}
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                                    <div className="rounded-md border bg-card p-3">
                                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <Microscope className="h-3.5 w-3.5 text-primary" />
                                            Muestras creadas
                                        </div>
                                        <p className="mt-1 text-xl font-bold">
                                            {createdSpecimens.toLocaleString()}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-card p-3">
                                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <RefreshCw className="h-3.5 w-3.5 text-indigo-600" />
                                            Muestras actualizadas
                                        </div>
                                        <p className="mt-1 text-xl font-bold">
                                            {updatedSpecimens.toLocaleString()}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-card p-3">
                                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <UserPlus className="h-3.5 w-3.5 text-emerald-600" />
                                            Clientes creados
                                        </div>
                                        <p className="mt-1 text-xl font-bold">
                                            {createdCustomers.toLocaleString()}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-card p-3">
                                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <Users className="h-3.5 w-3.5 text-sky-600" />
                                            Clientes asociados
                                        </div>
                                        <p className="mt-1 text-xl font-bold">
                                            {matchedCustomers.toLocaleString()}
                                        </p>
                                    </div>
                                    <div className="rounded-md border bg-card p-3">
                                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                            <XCircle className="h-3.5 w-3.5 text-amber-600" />
                                            Omitidos / Errores
                                        </div>
                                        <p className="mt-1 text-xl font-bold">
                                            {(
                                                skippedDuplicates +
                                                skippedInactive +
                                                failedRows
                                            ).toLocaleString()}
                                        </p>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        {issues.length > 0 && (
                            <div className="rounded-md border bg-card">
                                <div className="flex items-center justify-between border-b px-4 py-2.5">
                                    <span className="text-xs font-semibold">
                                        Incidencias recientes (duplicados y
                                        errores)
                                    </span>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={downloadIssuesCsv}
                                    >
                                        <Download className="mr-1.5 h-3.5 w-3.5" />
                                        Descargar CSV ({issues.length})
                                    </Button>
                                </div>
                                <div className="max-h-64 overflow-y-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead className="w-20">
                                                    Fila
                                                </TableHead>
                                                <TableHead>Código</TableHead>
                                                <TableHead>Cliente</TableHead>
                                                <TableHead>Detalle</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {issues
                                                .slice(0, 50)
                                                .map((issue, i) => (
                                                    <TableRow key={i}>
                                                        <TableCell className="text-xs font-medium">
                                                            #{issue.row}
                                                        </TableCell>
                                                        <TableCell className="font-mono text-xs text-primary">
                                                            {issue.sequence_code ||
                                                                '-'}
                                                        </TableCell>
                                                        <TableCell className="text-xs">
                                                            {issue.customer_name ||
                                                                '-'}
                                                        </TableCell>
                                                        <TableCell className="text-xs text-muted-foreground">
                                                            {issue.message}
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </div>
                        )}

                        {step === 4 && (
                            <div className="flex flex-wrap justify-end gap-3">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={doReset}
                                >
                                    Importar Otro Archivo
                                </Button>
                                <Button asChild>
                                    <Link href={specimensIndex().url}>
                                        Ir al Tablero de Muestras
                                        <ArrowRight className="ml-2 h-4 w-4" />
                                    </Link>
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Reset File Confirmation */}
            <AlertDialog
                open={showResetDialog}
                onOpenChange={setShowResetDialog}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Descartar archivo actual?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Se limpiará el archivo cargado y deberá
                            seleccionarlo nuevamente.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Volver</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setShowResetDialog(false);
                                doReset();
                            }}
                        >
                            Descartar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Cancel In-Progress Import Confirmation */}
            <AlertDialog
                open={showCancelDialog}
                onOpenChange={setShowCancelDialog}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Cancelar importación en curso?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Los lotes ya procesados permanecerán guardados, pero
                            se detendrá el procesamiento de las filas restantes.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Continuar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleConfirmCancel}
                            className="bg-destructive text-white hover:bg-destructive/90"
                        >
                            Cancelar Importación
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
