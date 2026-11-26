import {
    Printer,
    Download,
    CheckCircle2,
    AlertCircle,
    Loader2,
    QrCode,
    RefreshCw,
    ExternalLink,
    Plus,
    Building2,
    Info,
    SlidersHorizontal,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Layers,
} from 'lucide-react';
import { useState, useEffect, useRef, useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import LaboratorySheet from '@/pages/laboratories/laboratory-sheet';
import StickerLivePreview from './sticker-live-preview';
import type {
    LaboratoryItem,
    StickerProgressSheetProps,
    StickerType,
} from './types';

const EMPTY_ARRAY: never[] = [];

const getCuttingCode = (c: {
    id: number;
    code?: { code: string } | string;
    description?: string;
}): string => {
    if (typeof c.code === 'object' && c.code !== null) {
        return c.code.code || String(c.id);
    }

    return String(c.code || c.id);
};

export default function StickerProgressSheet({
    open,
    onOpenChange,
    initialType = 'muestra',
    specimenId,
    specimenIds = EMPTY_ARRAY,
    cuttingId,
    cuttingIds = EMPTY_ARRAY,
    cuttingsAvailable = EMPTY_ARRAY,
    previewSpecimens = EMPTY_ARRAY,
    previewCuttings = EMPTY_ARRAY,
    title,
    description,
    autoStart = false,
}: StickerProgressSheetProps) {
    const resolvedInitialType: StickerType =
        initialType === 'frasco' || initialType === 'corte'
            ? 'muestra'
            : initialType;

    const resolvedSpecimenIds = useMemo(() => {
        if (specimenId) {
            return [specimenId];
        }

        if (specimenIds && specimenIds.length > 0) {
            return specimenIds;
        }

        return EMPTY_ARRAY;
    }, [specimenId, specimenIds]);

    const resolvedCuttingIds = useMemo(() => {
        if (cuttingId) {
            return [cuttingId];
        }

        if (cuttingIds && cuttingIds.length > 0) {
            return cuttingIds;
        }

        return EMPTY_ARRAY;
    }, [cuttingId, cuttingIds]);

    const [selectedType, setSelectedType] =
        useState<StickerType>(resolvedInitialType);
    const [selectedCuttingIds, setSelectedCuttingIds] = useState<number[]>([]);
    const [customCuttingCode, setCustomCuttingCode] = useState<string>('');
    const [isCuttingsPopoverOpen, setIsCuttingsPopoverOpen] = useState(false);
    const [activePreviewIndex, setActivePreviewIndex] = useState(0);

    // Self-fetching & Shadow loading state
    const [fetchedCuttings, setFetchedCuttings] = useState<
        Array<{
            id: number;
            code?: { code: string } | string;
            description?: string;
        }>
    >([]);
    const [fetchedSpecimenInfo, setFetchedSpecimenInfo] = useState<{
        sequence_code?: string;
        customer_name?: string;
    } | null>(null);
    const [isLoadingData, setIsLoadingData] = useState(false);

    const [status, setStatus] = useState<
        'idle' | 'generating' | 'completed' | 'error'
    >('idle');
    const [progress, setProgress] = useState(0);
    const [progressLabel, setProgressLabel] = useState('');
    const [errorMessage, setErrorMessage] = useState('');
    const [pdfUrl, setPdfUrl] = useState<string | null>(null);
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const hasAutoStartedRef = useRef(false);

    // Dynamic Laboratory Management
    const [laboratories, setLaboratories] = useState<LaboratoryItem[]>([]);
    const [selectedLabId, setSelectedLabId] = useState<string>('');
    const [labsLoading, setLabsLoading] = useState(false);
    const [isAddLabOpen, setIsAddLabOpen] = useState(false);

    // Editable text fields for Specimen sticker
    const [biopsyNumber, setBiopsyNumber] = useState<string>('');
    const [markerName, setMarkerName] = useState<string>('');

    // Synchronize form state on open transition
    const [prevOpen, setPrevOpen] = useState(open);

    if (prevOpen !== open) {
        setPrevOpen(open);

        if (open) {
            setSelectedType(resolvedInitialType);
            setStatus('idle');
            setProgress(0);
            setErrorMessage('');
            setActivePreviewIndex(0);

            if (pdfUrl) {
                URL.revokeObjectURL(pdfUrl);
                setPdfUrl(null);
            }

            const initialBiopsy = previewSpecimens[0]?.biopsy_number ?? '';
            const initialMarker = previewSpecimens[0]?.marker_name ?? '';
            const initialCutting = previewSpecimens[0]?.cutting_code ?? '';

            setBiopsyNumber(initialBiopsy);
            setMarkerName(initialMarker);

            if (cuttingsAvailable && cuttingsAvailable.length > 0) {
                if (initialCutting) {
                    const matched = cuttingsAvailable.filter(
                        (c) => getCuttingCode(c) === initialCutting,
                    );

                    if (matched.length > 0) {
                        setSelectedCuttingIds(matched.map((m) => m.id));
                        setCustomCuttingCode('');
                    } else {
                        setSelectedCuttingIds([]);
                        setCustomCuttingCode(initialCutting);
                    }
                } else {
                    setSelectedCuttingIds(cuttingsAvailable.map((c) => c.id));
                    setCustomCuttingCode('');
                }
            } else {
                setSelectedCuttingIds([]);
                setCustomCuttingCode(initialCutting);
            }
        }
    }

    // Stable keys for dependency tracking
    const specimenIdsKey = resolvedSpecimenIds.join(',');
    const cuttingIdsKey = resolvedCuttingIds.join(',');
    const cuttingsAvailableKey = useMemo(() => {
        if (!cuttingsAvailable || cuttingsAvailable.length === 0) {
            return '';
        }

        return cuttingsAvailable
            .map((c) => `${c.id}:${getCuttingCode(c)}`)
            .join(',');
    }, [cuttingsAvailable]);

    // Effective cuttings: uses non-empty prop if available, otherwise independently fetched cuttings
    const effectiveCuttings = useMemo(() => {
        if (cuttingsAvailable && cuttingsAvailable.length > 0) {
            return cuttingsAvailable;
        }

        return fetchedCuttings;
    }, [cuttingsAvailable, fetchedCuttings]);

    const triggerPrint = (urlToPrint?: string) => {
        const url = urlToPrint || pdfUrl;

        if (!url) {
            return;
        }

        if (iframeRef.current) {
            iframeRef.current.src = url;
            iframeRef.current.onload = () => {
                try {
                    iframeRef.current?.contentWindow?.print();
                } catch {
                    window.open(url, '_blank');
                }
            };
        } else {
            window.open(url, '_blank');
        }
    };

    const handleDownload = () => {
        if (!pdfUrl) {
            return;
        }

        const a = document.createElement('a');
        a.href = pdfUrl;
        a.download = `stickers-${selectedType}-${Date.now()}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    };

    const handleGenerate = async (typeOverride?: StickerType) => {
        const typeToUse =
            typeof typeOverride === 'string' ? typeOverride : selectedType;
        setStatus('generating');
        setProgress(15);
        setProgressLabel('Preparando datos para la impresora Zebra...');
        setErrorMessage('');

        try {
            const progressTimer = setInterval(() => {
                setProgress((prev) => {
                    if (prev < 80) {
                        return prev + 15;
                    }

                    return prev;
                });
            }, 300);

            let endpoint = '/stickers/specimens';
            let payload: Record<string, any> = {};

            const chosenLab = laboratories.find(
                (l) => String(l.id) === String(selectedLabId),
            );
            const labName = chosenLab?.name || undefined;

            if (typeToUse === 'casette') {
                endpoint = '/stickers/cuttings';

                if (previewCuttings.length > 0) {
                    payload = {
                        preview_data: previewCuttings.map((c) => ({
                            ...c,
                            laboratory_name: labName ?? c.laboratory_name,
                        })),
                        laboratory_name: labName,
                    };
                } else if (resolvedCuttingIds.length > 0) {
                    payload = {
                        cutting_ids: resolvedCuttingIds,
                        laboratory_name: labName,
                    };
                } else if (resolvedSpecimenIds.length > 0) {
                    payload = {
                        specimen_ids: resolvedSpecimenIds,
                        laboratory_name: labName,
                    };
                }
            } else {
                endpoint = '/stickers/specimens';

                const resolvedBiopsy = biopsyNumber.trim() || undefined;
                const resolvedMarker = markerName.trim() || undefined;

                if (previewSpecimens.length > 0) {
                    let itemsToPreview: Array<Record<string, any>> = [];

                    if (selectedCuttingIds.length > 0) {
                        const chosenCuttings = effectiveCuttings.filter((c) =>
                            selectedCuttingIds.includes(c.id),
                        );
                        itemsToPreview = chosenCuttings.map((c) => ({
                            ...previewSpecimens[0],
                            laboratory_name:
                                labName ?? previewSpecimens[0].laboratory_name,
                            biopsy_number:
                                resolvedBiopsy ??
                                previewSpecimens[0].biopsy_number,
                            marker_name:
                                resolvedMarker ??
                                previewSpecimens[0].marker_name,
                            cutting_code: getCuttingCode(c),
                        }));
                    } else if (customCuttingCode.trim()) {
                        itemsToPreview = [
                            {
                                ...previewSpecimens[0],
                                laboratory_name:
                                    labName ??
                                    previewSpecimens[0].laboratory_name,
                                biopsy_number:
                                    resolvedBiopsy ??
                                    previewSpecimens[0].biopsy_number,
                                marker_name:
                                    resolvedMarker ??
                                    previewSpecimens[0].marker_name,
                                cutting_code: customCuttingCode
                                    .trim()
                                    .toUpperCase(),
                            },
                        ];
                    } else {
                        itemsToPreview = previewSpecimens.map((p) => ({
                            ...p,
                            laboratory_name: labName ?? p.laboratory_name,
                            biopsy_number: resolvedBiopsy ?? p.biopsy_number,
                            marker_name: resolvedMarker ?? p.marker_name,
                            cutting_code: undefined,
                        }));
                    }

                    payload = {
                        preview_data: itemsToPreview,
                        type: 'muestra',
                        laboratory_name: labName,
                        biopsy_number: resolvedBiopsy,
                        marker_name: resolvedMarker,
                    };
                } else {
                    if (selectedCuttingIds.length > 0) {
                        payload = {
                            specimen_ids: resolvedSpecimenIds,
                            cutting_ids: selectedCuttingIds,
                            type: 'muestra',
                            laboratory_name: labName,
                            biopsy_number: resolvedBiopsy,
                            marker_name: resolvedMarker,
                        };
                    } else if (customCuttingCode.trim()) {
                        payload = {
                            specimen_ids: resolvedSpecimenIds,
                            cutting_code: customCuttingCode
                                .trim()
                                .toUpperCase(),
                            type: 'muestra',
                            laboratory_name: labName,
                            biopsy_number: resolvedBiopsy,
                            marker_name: resolvedMarker,
                        };
                    } else {
                        payload = {
                            specimen_ids: resolvedSpecimenIds,
                            type: 'muestra',
                            laboratory_name: labName,
                            biopsy_number: resolvedBiopsy,
                            marker_name: resolvedMarker,
                        };
                    }
                }
            }

            setProgress(45);
            setProgressLabel('Generando códigos QR y fuentes en Base64...');

            const csrfToken =
                (
                    document.querySelector(
                        'meta[name="csrf-token"]',
                    ) as HTMLMetaElement
                )?.content || '';

            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/pdf, application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify(payload),
            });

            clearInterval(progressTimer);

            if (!response.ok) {
                const text = await response.text();
                let message = 'Error al generar los stickers en PDF.';

                try {
                    const parsed = JSON.parse(text);

                    if (parsed.message) {
                        message = parsed.message;
                    }
                } catch {
                    // Ignore json parse error
                }

                throw new Error(message);
            }

            setProgress(90);
            setProgressLabel('Procesando documento PDF final...');

            const blob = await response.blob();
            const blobUrl = URL.createObjectURL(blob);
            setPdfUrl(blobUrl);

            setProgress(100);
            setProgressLabel('¡Stickers generados exitosamente!');
            setStatus('completed');

            setTimeout(() => {
                triggerPrint(blobUrl);
            }, 400);
        } catch (err: any) {
            setStatus('error');
            setErrorMessage(
                err.message || 'Ocurrió un error inesperado al generar el PDF.',
            );
        }
    };

    // Fetch laboratories from server
    const fetchLaboratories = async (selectNewestId = false) => {
        setLabsLoading(true);

        try {
            const res = await fetch('/laboratories', {
                headers: { Accept: 'application/json' },
            });

            if (res.ok) {
                const json = await res.json();
                const list: LaboratoryItem[] = json.data || [];

                if (selectNewestId) {
                    const prevIds = new Set(laboratories.map((l) => l.id));
                    const newlyCreated = list.find((l) => !prevIds.has(l.id));

                    if (newlyCreated) {
                        setSelectedLabId(String(newlyCreated.id));
                    } else {
                        const defaultLab = list.find((l) => l.is_default);

                        if (defaultLab) {
                            setSelectedLabId(String(defaultLab.id));
                        }
                    }
                } else {
                    const defaultLab =
                        list.find((l) => l.is_default) || list[0];

                    if (defaultLab) {
                        setSelectedLabId(
                            (prev) => prev || String(defaultLab.id),
                        );
                    }
                }

                setLaboratories(list);
            }
        } catch {
            // Fallback graceful degradation
        } finally {
            setLabsLoading(false);
        }
    };

    // Self-contained data fetching when opened
    useEffect(() => {
        if (!open) {
            return;
        }

        // If non-empty cuttings were already prop drilled, use them directly
        if (cuttingsAvailable && cuttingsAvailable.length > 0) {
            void Promise.resolve().then(() => fetchLaboratories());

            return;
        }

        // Independently fetch data if specimen IDs or cutting IDs exist
        const hasIdsToFetch =
            resolvedSpecimenIds.length > 0 || resolvedCuttingIds.length > 0;

        if (hasIdsToFetch) {
            void Promise.resolve().then(() => {
                setIsLoadingData(true);

                const params = new URLSearchParams();
                resolvedSpecimenIds.forEach((id) =>
                    params.append('specimen_ids[]', String(id)),
                );
                resolvedCuttingIds.forEach((id) =>
                    params.append('cutting_ids[]', String(id)),
                );

                fetch(`/stickers/data?${params.toString()}`, {
                    headers: { Accept: 'application/json' },
                })
                    .then((res) => (res.ok ? res.json() : null))
                    .then((data) => {
                        if (!data) {
                            return;
                        }

                        if (data.laboratories && data.laboratories.length > 0) {
                            setLaboratories(data.laboratories);
                            const defaultLab =
                                data.laboratories.find(
                                    (l: any) => l.is_default,
                                ) || data.laboratories[0];

                            if (defaultLab) {
                                setSelectedLabId(
                                    (prev) => prev || String(defaultLab.id),
                                );
                            }
                        }

                        if (data.specimens && data.specimens.length > 0) {
                            const firstSpecimen = data.specimens[0];
                            setFetchedSpecimenInfo(firstSpecimen);
                            setBiopsyNumber(
                                (prev) =>
                                    prev || firstSpecimen.sequence_code || '',
                            );

                            if (
                                firstSpecimen.cuttings &&
                                firstSpecimen.cuttings.length > 0
                            ) {
                                setFetchedCuttings(firstSpecimen.cuttings);
                                setSelectedCuttingIds(
                                    firstSpecimen.cuttings.map(
                                        (c: any) => c.id,
                                    ),
                                );
                                setCustomCuttingCode('');
                            } else {
                                setFetchedCuttings([]);
                                setSelectedCuttingIds([]);
                            }
                        } else if (data.cuttings && data.cuttings.length > 0) {
                            setFetchedCuttings(data.cuttings);
                            setSelectedCuttingIds(
                                data.cuttings.map((c: any) => c.id),
                            );
                            setCustomCuttingCode('');
                        }
                    })
                    .catch(() => {
                        // Graceful fallback
                    })
                    .finally(() => {
                        setIsLoadingData(false);
                    });
            });
        } else {
            void Promise.resolve().then(() => fetchLaboratories());
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, specimenIdsKey, cuttingIdsKey, cuttingsAvailableKey]);

    // Auto-start if requested
    useEffect(() => {
        if (!open) {
            hasAutoStartedRef.current = false;

            return;
        }

        if (autoStart && !hasAutoStartedRef.current && !isLoadingData) {
            hasAutoStartedRef.current = true;
            handleGenerate(resolvedInitialType);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, autoStart, resolvedInitialType, isLoadingData]);

    // Clean up blob URL on unmount
    useEffect(() => {
        return () => {
            if (pdfUrl) {
                URL.revokeObjectURL(pdfUrl);
            }
        };
    }, [pdfUrl]);

    // Resolved list of cuttings to preview & print
    const resolvedActiveCuttings = useMemo(() => {
        if (selectedType === 'casette') {
            if (previewCuttings.length > 0) {
                return previewCuttings.map((c) => ({
                    code: c.cutting_code || 'A',
                    description: '',
                }));
            }

            if (effectiveCuttings.length > 0) {
                return effectiveCuttings.map((c) => ({
                    code: getCuttingCode(c),
                    description: c.description || '',
                }));
            }

            return [{ code: 'A', description: '' }];
        }

        if (selectedCuttingIds.length > 0) {
            return effectiveCuttings
                .filter((c) => selectedCuttingIds.includes(c.id))
                .map((c) => ({
                    code: getCuttingCode(c),
                    description: c.description || '',
                }));
        }

        if (customCuttingCode.trim()) {
            return [
                {
                    code: customCuttingCode.trim().toUpperCase(),
                    description: 'Manual',
                },
            ];
        }

        return [{ code: undefined, description: 'Sin corte' }];
    }, [
        selectedType,
        previewCuttings,
        effectiveCuttings,
        selectedCuttingIds,
        customCuttingCode,
    ]);

    const currentPreviewCutting =
        resolvedActiveCuttings[activePreviewIndex] ?? resolvedActiveCuttings[0];

    const previewCuttingCode = currentPreviewCutting?.code;

    const totalCount =
        selectedType === 'casette'
            ? previewCuttings.length ||
              resolvedCuttingIds.length ||
              effectiveCuttings.length ||
              (resolvedSpecimenIds.length
                  ? `${resolvedSpecimenIds.length} muestras`
                  : 0)
            : selectedCuttingIds.length > 0
              ? selectedCuttingIds.length
              : previewSpecimens.length || resolvedSpecimenIds.length || 1;

    const chosenLab = laboratories.find(
        (l) => String(l.id) === String(selectedLabId),
    );
    const selectedLabName = chosenLab?.name || 'Laboratorio Patolab';

    const previewSequenceCode =
        previewSpecimens[0]?.sequence_code ||
        fetchedSpecimenInfo?.sequence_code ||
        (resolvedSpecimenIds[0]
            ? `CX-${resolvedSpecimenIds[0]}-11-2026`
            : 'CX-2682-11-2026');

    const previewPatientName =
        previewSpecimens[0]?.customer_name ||
        previewCuttings[0]?.customer_name ||
        fetchedSpecimenInfo?.customer_name ||
        'Ana Carlota Reyes';

    const getTriggerText = () => {
        if (
            selectedCuttingIds.length === effectiveCuttings.length &&
            effectiveCuttings.length > 0
        ) {
            return `Todos los cortes (${effectiveCuttings.length} stickers)`;
        }

        if (selectedCuttingIds.length > 0) {
            if (selectedCuttingIds.length === 1) {
                const c = effectiveCuttings.find(
                    (x) => x.id === selectedCuttingIds[0],
                );

                return `Solo Corte ${c ? getCuttingCode(c) : selectedCuttingIds[0]} (1 sticker)`;
            }

            return `${selectedCuttingIds.length} cortes seleccionados (${selectedCuttingIds.length} stickers)`;
        }

        if (customCuttingCode.trim()) {
            return `Código manual: ${customCuttingCode.trim()} (1 sticker)`;
        }

        return 'Sin código de corte (1 sticker para frasco)';
    };

    const handleToggleAllCuttings = () => {
        if (selectedCuttingIds.length === effectiveCuttings.length) {
            setSelectedCuttingIds([]);
        } else {
            setSelectedCuttingIds(effectiveCuttings.map((c) => c.id));
            setCustomCuttingCode('');
        }
    };

    const handleToggleCutting = (id: number) => {
        setCustomCuttingCode('');
        setSelectedCuttingIds((prev) =>
            prev.includes(id)
                ? prev.filter((item) => item !== id)
                : [...prev, id],
        );
    };

    return (
        <>
            <Sheet open={open} onOpenChange={onOpenChange}>
                <SheetContent
                    className="z-[60] flex w-full flex-col sm:max-w-[620px]"
                    overlayClassName="z-[60]"
                >
                    <SheetHeader className="pb-2">
                        <div className="flex items-center gap-2 text-primary">
                            <Printer className="h-5 w-5" />
                            <SheetTitle className="text-lg">
                                {title || 'Impresión de Stickers (Zebra ZD620)'}
                            </SheetTitle>
                        </div>
                        <SheetDescription className="text-xs">
                            {description ||
                                'Generación de etiquetas térmicas con código QR, tipografía Arial Narrow y datos editables.'}
                        </SheetDescription>
                    </SheetHeader>

                    <div className="flex-1 space-y-4 overflow-y-auto px-5 py-2">
                        {/* Template Type Selector & Form Inputs */}
                        {status === 'idle' && (
                            <div className="space-y-4">
                                <div className="space-y-2">
                                    <Label className="text-xs font-semibold">
                                        Tipo de Plantilla de Sticker
                                    </Label>
                                    <div className="grid grid-cols-1 gap-2.5">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSelectedType('muestra');
                                                setActivePreviewIndex(0);
                                            }}
                                            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-left transition-all ${
                                                selectedType === 'muestra' ||
                                                selectedType === 'frasco' ||
                                                selectedType === 'corte'
                                                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                                                    : 'border-border hover:bg-muted/50'
                                            }`}
                                        >
                                            <QrCode className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                                            <div className="flex-1">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-foreground">
                                                        1. Sticker de Muestra
                                                    </span>
                                                    <Badge
                                                        variant="outline"
                                                        className="text-[10px]"
                                                    >
                                                        0.94&quot; × 0.94&quot;
                                                    </Badge>
                                                </div>
                                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                                    Para frasco, lámina o corte.
                                                    Incluye QR, laboratorio,
                                                    biopsia, secuencia y
                                                    marcador.
                                                </p>
                                            </div>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSelectedType('casette');
                                                setActivePreviewIndex(0);
                                            }}
                                            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-left transition-all ${
                                                selectedType === 'casette'
                                                    ? 'border-primary bg-primary/5 ring-1 ring-primary'
                                                    : 'border-border hover:bg-muted/50'
                                            }`}
                                        >
                                            <Printer className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                                            <div className="flex-1">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-foreground">
                                                        2. Stickers de Casette
                                                    </span>
                                                    <Badge
                                                        variant="outline"
                                                        className="text-[10px]"
                                                    >
                                                        0.75&quot; × 0.20&quot;
                                                    </Badge>
                                                </div>
                                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                                    Micro-etiqueta horizontal:
                                                    Letra grande, laboratorio,
                                                    código y nombre.
                                                </p>
                                            </div>
                                        </button>
                                    </div>
                                </div>

                                {/* Shadow Loader while data is being fetched independently */}
                                {isLoadingData ? (
                                    <div className="animate-in space-y-4 duration-200 fade-in-50">
                                        {/* Live Preview Card Skeleton */}
                                        <div className="flex flex-col items-center justify-center space-y-3 rounded-xl border bg-muted/20 p-5">
                                            <div className="flex w-full items-center justify-between">
                                                <Skeleton className="h-4 w-40" />
                                                <Skeleton className="h-5 w-24 rounded-full" />
                                            </div>
                                            <div className="flex justify-center py-2">
                                                <Skeleton className="h-40 w-40 rounded-lg shadow-sm" />
                                            </div>
                                            <Skeleton className="h-3 w-56" />
                                        </div>

                                        {/* Form Fields Shadow Skeleton */}
                                        <div className="space-y-3.5 rounded-lg border bg-muted/20 p-4">
                                            <div className="flex items-center gap-2">
                                                <Skeleton className="h-4 w-4 rounded-full" />
                                                <Skeleton className="h-4 w-44" />
                                            </div>

                                            {/* Line 1: Laboratorio Skeleton */}
                                            <div className="space-y-1.5">
                                                <div className="flex items-center justify-between">
                                                    <Skeleton className="h-3 w-32" />
                                                    <Skeleton className="h-3 w-12" />
                                                </div>
                                                <Skeleton className="h-8 w-full rounded-md" />
                                            </div>

                                            {/* Line 2: Biopsia Skeleton */}
                                            <div className="space-y-1.5">
                                                <Skeleton className="h-3 w-36" />
                                                <Skeleton className="h-8 w-full rounded-md" />
                                            </div>

                                            {/* Line 4: Marcador Skeleton */}
                                            <div className="space-y-1.5">
                                                <Skeleton className="h-3 w-40" />
                                                <Skeleton className="h-8 w-full rounded-md" />
                                            </div>

                                            {/* Multiselect Dropdown Skeleton */}
                                            <div className="space-y-1.5 pt-1">
                                                <div className="flex items-center justify-between">
                                                    <Skeleton className="h-3 w-36" />
                                                    <Skeleton className="h-3 w-20" />
                                                </div>
                                                <Skeleton className="h-9 w-full rounded-md" />
                                            </div>
                                        </div>

                                        {/* Summary Count Skeleton */}
                                        <div className="flex items-center justify-between rounded-md bg-muted/60 px-3 py-2.5">
                                            <Skeleton className="h-3 w-28" />
                                            <Skeleton className="h-4 w-16" />
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        {/* Preview Stepper when multiple cuttings exist */}
                                        {resolvedActiveCuttings.length > 1 && (
                                            <div className="flex items-center justify-between rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                                                <div className="flex items-center gap-1.5">
                                                    <Layers className="h-3.5 w-3.5 text-primary" />
                                                    <span>
                                                        Vista previa:{' '}
                                                        <strong className="text-foreground">
                                                            {activePreviewIndex +
                                                                1}{' '}
                                                            de{' '}
                                                            {
                                                                resolvedActiveCuttings.length
                                                            }
                                                        </strong>
                                                        {currentPreviewCutting?.code ? (
                                                            <span className="font-mono font-bold text-primary">
                                                                {' '}
                                                                (Corte{' '}
                                                                {
                                                                    currentPreviewCutting.code
                                                                }
                                                                )
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-1">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        disabled={
                                                            activePreviewIndex <=
                                                            0
                                                        }
                                                        onClick={() =>
                                                            setActivePreviewIndex(
                                                                (prev) =>
                                                                    Math.max(
                                                                        0,
                                                                        prev -
                                                                            1,
                                                                    ),
                                                            )
                                                        }
                                                        className="h-6 w-6 p-0"
                                                    >
                                                        <ChevronLeft className="h-3.5 w-3.5" />
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        disabled={
                                                            activePreviewIndex >=
                                                            resolvedActiveCuttings.length -
                                                                1
                                                        }
                                                        onClick={() =>
                                                            setActivePreviewIndex(
                                                                (prev) =>
                                                                    Math.min(
                                                                        resolvedActiveCuttings.length -
                                                                            1,
                                                                        prev +
                                                                            1,
                                                                    ),
                                                            )
                                                        }
                                                        className="h-6 w-6 p-0"
                                                    >
                                                        <ChevronRight className="h-3.5 w-3.5" />
                                                    </Button>
                                                </div>
                                            </div>
                                        )}

                                        {/* Live Previsualization of the Sticker */}
                                        <StickerLivePreview
                                            type={selectedType}
                                            laboratoryName={selectedLabName}
                                            biopsyNumber={biopsyNumber}
                                            markerName={markerName}
                                            cuttingCode={previewCuttingCode}
                                            sequenceCode={previewSequenceCode}
                                            patientName={previewPatientName}
                                        />

                                        {/* Customizable Fields for Specimen Sticker */}
                                        {(selectedType === 'muestra' ||
                                            selectedType === 'frasco' ||
                                            selectedType === 'corte') && (
                                            <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
                                                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                                    <Building2 className="h-3.5 w-3.5 text-primary" />
                                                    <span>
                                                        Datos del Sticker
                                                        (0.94&quot; ×
                                                        0.94&quot;)
                                                    </span>
                                                </div>

                                                {/* Line 1: Laboratorio */}
                                                <div className="space-y-1">
                                                    <div className="flex items-center justify-between">
                                                        <Label className="text-[11px] font-medium text-muted-foreground">
                                                            1. Nombre de
                                                            Laboratorio
                                                        </Label>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() =>
                                                                setIsAddLabOpen(
                                                                    true,
                                                                )
                                                            }
                                                            className="h-6 px-1.5 text-[10px] text-primary hover:bg-primary/10"
                                                        >
                                                            <Plus className="mr-0.5 h-3 w-3" />
                                                            Nuevo
                                                        </Button>
                                                    </div>
                                                    <Select
                                                        value={selectedLabId}
                                                        onValueChange={
                                                            setSelectedLabId
                                                        }
                                                        disabled={labsLoading}
                                                    >
                                                        <SelectTrigger className="h-8 text-xs">
                                                            <SelectValue placeholder="Seleccione laboratorio..." />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {laboratories.map(
                                                                (lab) => (
                                                                    <SelectItem
                                                                        key={
                                                                            lab.id
                                                                        }
                                                                        value={String(
                                                                            lab.id,
                                                                        )}
                                                                    >
                                                                        {
                                                                            lab.name
                                                                        }{' '}
                                                                        {lab.is_default &&
                                                                            '(Predeterminado)'}
                                                                    </SelectItem>
                                                                ),
                                                            )}
                                                        </SelectContent>
                                                    </Select>
                                                </div>

                                                {/* Line 2: Número de la Biopsia */}
                                                <div className="space-y-1">
                                                    <Label className="text-[11px] font-medium text-muted-foreground">
                                                        2. Número de la Biopsia
                                                        (Editable)
                                                    </Label>
                                                    <Input
                                                        value={biopsyNumber}
                                                        onChange={(e) =>
                                                            setBiopsyNumber(
                                                                e.target.value,
                                                            )
                                                        }
                                                        placeholder="ej. BX-2026-0045"
                                                        className="h-8 text-xs"
                                                    />
                                                </div>

                                                {/* Line 4: Nombre del Marcador */}
                                                <div className="space-y-1">
                                                    <Label className="text-[11px] font-medium text-muted-foreground">
                                                        4. Nombre del Marcador
                                                        (Editable)
                                                    </Label>
                                                    <Input
                                                        value={markerName}
                                                        onChange={(e) =>
                                                            setMarkerName(
                                                                e.target.value,
                                                            )
                                                        }
                                                        placeholder="ej. HER2, CK7, Ki-67 (opcional)"
                                                        className="h-8 text-xs"
                                                    />
                                                </div>

                                                {/* Cutting letter multiselect if cuttings available */}
                                                {effectiveCuttings.length >
                                                    0 && (
                                                    <div className="space-y-1.5 pt-1">
                                                        <div className="flex items-center justify-between">
                                                            <Label className="text-[11px] font-medium text-muted-foreground">
                                                                Opciones de
                                                                Corte / Láminas
                                                            </Label>
                                                            <span className="text-[10px] text-muted-foreground">
                                                                {
                                                                    selectedCuttingIds.length
                                                                }{' '}
                                                                de{' '}
                                                                {
                                                                    effectiveCuttings.length
                                                                }{' '}
                                                                seleccionados
                                                            </span>
                                                        </div>

                                                        <Popover
                                                            open={
                                                                isCuttingsPopoverOpen
                                                            }
                                                            onOpenChange={
                                                                setIsCuttingsPopoverOpen
                                                            }
                                                        >
                                                            <PopoverTrigger
                                                                asChild
                                                            >
                                                                <Button
                                                                    type="button"
                                                                    variant="outline"
                                                                    role="combobox"
                                                                    aria-expanded={
                                                                        isCuttingsPopoverOpen
                                                                    }
                                                                    className="flex h-9 w-full items-center justify-between px-3 text-left text-xs font-normal"
                                                                >
                                                                    <span className="truncate">
                                                                        {getTriggerText()}
                                                                    </span>
                                                                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
                                                                </Button>
                                                            </PopoverTrigger>
                                                            <PopoverContent
                                                                side="bottom"
                                                                align="start"
                                                                sideOffset={4}
                                                                avoidCollisions={
                                                                    true
                                                                }
                                                                collisionPadding={
                                                                    16
                                                                }
                                                                className="z-[70] w-[var(--radix-popover-trigger-width)] min-w-[280px] p-2"
                                                            >
                                                                <div className="space-y-1.5">
                                                                    <div className="flex items-center justify-between border-b px-2 py-1 pb-1.5 text-xs text-muted-foreground">
                                                                        <span>
                                                                            Filtrar
                                                                            por
                                                                            cortes
                                                                            (
                                                                            {
                                                                                selectedCuttingIds.length
                                                                            }
                                                                            /
                                                                            {
                                                                                effectiveCuttings.length
                                                                            }
                                                                            )
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={
                                                                                handleToggleAllCuttings
                                                                            }
                                                                            className="cursor-pointer font-medium transition-colors hover:text-primary"
                                                                        >
                                                                            {selectedCuttingIds.length ===
                                                                            effectiveCuttings.length
                                                                                ? 'Ninguno'
                                                                                : 'Todos'}
                                                                        </button>
                                                                    </div>
                                                                    <div className="max-h-60 space-y-1 overflow-y-auto pt-1">
                                                                        {effectiveCuttings.map(
                                                                            (
                                                                                c,
                                                                            ) => {
                                                                                const codeLetter =
                                                                                    getCuttingCode(
                                                                                        c,
                                                                                    );
                                                                                const isChecked =
                                                                                    selectedCuttingIds.includes(
                                                                                        c.id,
                                                                                    );

                                                                                return (
                                                                                    <div
                                                                                        key={
                                                                                            c.id
                                                                                        }
                                                                                        onClick={() =>
                                                                                            handleToggleCutting(
                                                                                                c.id,
                                                                                            )
                                                                                        }
                                                                                        className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-xs select-none hover:bg-accent hover:text-accent-foreground"
                                                                                    >
                                                                                        <Checkbox
                                                                                            checked={
                                                                                                isChecked
                                                                                            }
                                                                                            onCheckedChange={() =>
                                                                                                handleToggleCutting(
                                                                                                    c.id,
                                                                                                )
                                                                                            }
                                                                                            onClick={(
                                                                                                e,
                                                                                            ) =>
                                                                                                e.stopPropagation()
                                                                                            }
                                                                                        />
                                                                                        <span className="font-mono font-bold text-foreground">
                                                                                            Corte{' '}
                                                                                            {
                                                                                                codeLetter
                                                                                            }
                                                                                        </span>
                                                                                        {c.description ? (
                                                                                            <span className="truncate text-[11px] text-muted-foreground">
                                                                                                (
                                                                                                {
                                                                                                    c.description
                                                                                                }

                                                                                                )
                                                                                            </span>
                                                                                        ) : (
                                                                                            <span className="text-[10px] text-muted-foreground">
                                                                                                ID
                                                                                                #
                                                                                                {
                                                                                                    c.id
                                                                                                }
                                                                                            </span>
                                                                                        )}
                                                                                    </div>
                                                                                );
                                                                            },
                                                                        )}
                                                                    </div>
                                                                    <div className="space-y-1 border-t border-border/60 pt-2">
                                                                        <div className="flex items-center justify-between gap-2 px-1">
                                                                            <span className="text-[11px] text-muted-foreground">
                                                                                Código
                                                                                manual:
                                                                            </span>
                                                                            <Input
                                                                                value={
                                                                                    customCuttingCode
                                                                                }
                                                                                onChange={(
                                                                                    e,
                                                                                ) => {
                                                                                    const val =
                                                                                        e.target.value
                                                                                            .toUpperCase()
                                                                                            .slice(
                                                                                                0,
                                                                                                4,
                                                                                            );
                                                                                    setCustomCuttingCode(
                                                                                        val,
                                                                                    );

                                                                                    if (
                                                                                        val.trim()
                                                                                    ) {
                                                                                        setSelectedCuttingIds(
                                                                                            [],
                                                                                        );
                                                                                    }
                                                                                }}
                                                                                placeholder="ej. ABCD"
                                                                                maxLength={
                                                                                    4
                                                                                }
                                                                                className="h-7 w-24 font-mono text-xs uppercase"
                                                                            />
                                                                        </div>
                                                                        {selectedCuttingIds.length ===
                                                                            0 &&
                                                                            !customCuttingCode.trim() && (
                                                                                <p className="px-1 text-[10px] text-muted-foreground">
                                                                                    Sin
                                                                                    selección
                                                                                    ni
                                                                                    código
                                                                                    manual
                                                                                    se
                                                                                    generará
                                                                                    1
                                                                                    sticker
                                                                                    para
                                                                                    frasco
                                                                                    (sin
                                                                                    letra).
                                                                                </p>
                                                                            )}
                                                                    </div>
                                                                </div>
                                                            </PopoverContent>
                                                        </Popover>
                                                    </div>
                                                )}

                                                {/* Manual cutting code input if no cuttings available */}
                                                {effectiveCuttings.length ===
                                                    0 && (
                                                    <div className="space-y-1 pt-1">
                                                        <Label className="text-[11px] font-medium text-muted-foreground">
                                                            Letra de Corte
                                                            (Opcional, hasta 4
                                                            caracteres)
                                                        </Label>
                                                        <Input
                                                            value={
                                                                customCuttingCode
                                                            }
                                                            onChange={(e) =>
                                                                setCustomCuttingCode(
                                                                    e.target.value
                                                                        .toUpperCase()
                                                                        .slice(
                                                                            0,
                                                                            4,
                                                                        ),
                                                                )
                                                            }
                                                            placeholder="ej. A, B1, ABCD (opcional)"
                                                            maxLength={4}
                                                            className="h-8 font-mono text-xs uppercase"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {selectedType === 'casette' && (
                                            <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
                                                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                                    <Building2 className="h-3.5 w-3.5 text-primary" />
                                                    <span>
                                                        Datos del Sticker de
                                                        Casette (0.75&quot; ×
                                                        0.20&quot;)
                                                    </span>
                                                </div>

                                                {/* Line 1: Laboratorio */}
                                                <div className="space-y-1">
                                                    <div className="flex items-center justify-between">
                                                        <Label className="text-[11px] font-medium text-muted-foreground">
                                                            Nombre de
                                                            Laboratorio
                                                        </Label>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() =>
                                                                setIsAddLabOpen(
                                                                    true,
                                                                )
                                                            }
                                                            className="h-6 px-1.5 text-[10px] text-primary hover:bg-primary/10"
                                                        >
                                                            <Plus className="mr-0.5 h-3 w-3" />
                                                            Nuevo
                                                        </Button>
                                                    </div>
                                                    <Select
                                                        value={selectedLabId}
                                                        onValueChange={
                                                            setSelectedLabId
                                                        }
                                                        disabled={labsLoading}
                                                    >
                                                        <SelectTrigger className="h-8 text-xs">
                                                            <SelectValue placeholder="Seleccione laboratorio..." />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {laboratories.map(
                                                                (lab) => (
                                                                    <SelectItem
                                                                        key={
                                                                            lab.id
                                                                        }
                                                                        value={String(
                                                                            lab.id,
                                                                        )}
                                                                    >
                                                                        {
                                                                            lab.name
                                                                        }{' '}
                                                                        {lab.is_default &&
                                                                            '(Predeterminado)'}
                                                                    </SelectItem>
                                                                ),
                                                            )}
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                            </div>
                                        )}

                                        {/* Target count summary */}
                                        <div className="flex items-center justify-between rounded-md bg-muted/60 px-3 py-2 text-xs">
                                            <span className="text-muted-foreground">
                                                Cantidad de elementos:
                                            </span>
                                            <span className="font-mono font-bold text-foreground">
                                                {totalCount}{' '}
                                                <span className="text-[11px] font-normal text-muted-foreground">
                                                    {selectedType === 'casette'
                                                        ? '(stickers de casette)'
                                                        : selectedCuttingIds.length >
                                                            0
                                                          ? `stickers (${selectedCuttingIds.length} cortes)`
                                                          : 'sticker'}
                                                </span>
                                            </span>
                                        </div>
                                    </>
                                )}
                            </div>
                        )}

                        {/* Generating State */}
                        {status === 'generating' && (
                            <div className="flex flex-col items-center justify-center space-y-4 py-8 text-center">
                                <div className="relative flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
                                    <Loader2 className="h-7 w-7 animate-spin text-primary" />
                                </div>
                                <div className="space-y-1">
                                    <p className="text-sm font-semibold text-foreground">
                                        Generando Stickers en PDF
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {progressLabel}
                                    </p>
                                </div>

                                <div className="w-full space-y-1 pt-2">
                                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                                        <div
                                            className="h-full bg-primary transition-all duration-300"
                                            style={{ width: `${progress}%` }}
                                        />
                                    </div>
                                    <div className="flex justify-between text-[10px] text-muted-foreground">
                                        <span>Zebra ZD620</span>
                                        <span>{progress}%</span>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Completed State */}
                        {status === 'completed' && (
                            <div className="flex flex-col items-center justify-center space-y-4 py-6 text-center">
                                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
                                    <CheckCircle2 className="h-8 w-8" />
                                </div>
                                <div className="space-y-1">
                                    <p className="text-sm font-semibold text-foreground">
                                        ¡Documento Listo!
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        El PDF ha sido formateado a la medida
                                        exacta para la impresora Zebra.
                                    </p>
                                </div>

                                <div className="grid w-full grid-cols-2 gap-2 pt-2">
                                    <Button
                                        type="button"
                                        onClick={() => triggerPrint()}
                                        className="h-9 gap-1.5 text-xs font-semibold"
                                    >
                                        <Printer className="h-3.5 w-3.5" />{' '}
                                        Imprimir
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={handleDownload}
                                        className="h-9 gap-1.5 text-xs font-semibold"
                                    >
                                        <Download className="h-3.5 w-3.5" />{' '}
                                        Descargar PDF
                                    </Button>
                                </div>

                                {pdfUrl && (
                                    <a
                                        href={pdfUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                                    >
                                        <ExternalLink className="h-3 w-3" />{' '}
                                        Abrir PDF en pestaña nueva
                                    </a>
                                )}

                                {/* Instructions for printer preset selection */}
                                <div className="w-full space-y-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 text-left dark:border-amber-500/20">
                                    <div className="flex items-start gap-2">
                                        <SlidersHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                        <div className="space-y-0.5">
                                            <p className="text-xs font-semibold text-foreground">
                                                Selección del Tamaño de Papel
                                                (Preset Zebra)
                                            </p>
                                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                                                En el cuadro de diálogo de
                                                impresión, asegúrese de
                                                seleccionar el preset
                                                correspondiente a esta
                                                plantilla:
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/20 bg-background/80 px-3 py-2 text-xs">
                                        <span className="font-semibold text-foreground">
                                            {selectedType === 'casette'
                                                ? 'Micro-etiqueta Casette:'
                                                : 'Sticker de Muestra:'}
                                        </span>
                                        <Badge
                                            variant="outline"
                                            className="font-mono text-[11px] font-bold text-foreground"
                                        >
                                            {selectedType === 'casette'
                                                ? '0.75" × 0.20"'
                                                : '0.94" × 0.94"'}
                                        </Badge>
                                        <span className="text-[11px] text-muted-foreground">
                                            /
                                        </span>
                                        <Badge
                                            variant="secondary"
                                            className="font-mono text-[11px] font-semibold"
                                        >
                                            {selectedType === 'casette'
                                                ? '19.0 × 5.1 mm'
                                                : '23.8 × 23.8 mm'}
                                        </Badge>
                                    </div>

                                    <div className="space-y-1 rounded-md bg-muted/60 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                                        <p className="flex items-center gap-1.5 font-medium text-foreground">
                                            <Info className="h-3.5 w-3.5 shrink-0 text-primary" />
                                            ¿No encuentra este preset en su
                                            lista de tamaños?
                                        </p>
                                        <p>
                                            Si aún no existe un preset
                                            configurado con estas medidas en su
                                            equipo, debe crear uno nuevo desde
                                            la opción{' '}
                                            <strong>
                                                &quot;Administrar tamaños
                                                personalizados&quot;
                                            </strong>{' '}
                                            en la ventana de impresión (o en las
                                            Preferencias del controlador Zebra),
                                            ingresando el tamaño en pulgadas o
                                            milímetros con{' '}
                                            <strong>márgenes en 0</strong> y{' '}
                                            <strong>escala al 100%</strong>.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Error State */}
                        {status === 'error' && (
                            <div className="flex flex-col items-center justify-center space-y-4 py-6 text-center">
                                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                                    <AlertCircle className="h-8 w-8" />
                                </div>
                                <div className="space-y-1">
                                    <p className="text-sm font-semibold text-destructive">
                                        Error en la Generación
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {errorMessage}
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => handleGenerate(selectedType)}
                                    className="h-8 gap-1.5 text-xs"
                                >
                                    <RefreshCw className="h-3.5 w-3.5" />{' '}
                                    Reintentar
                                </Button>
                            </div>
                        )}
                    </div>

                    <SheetFooter className="border-t pt-3">
                        {status === 'idle' ? (
                            <div className="flex w-full gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => onOpenChange(false)}
                                    className="flex-1 text-xs"
                                >
                                    Cancelar
                                </Button>
                                <Button
                                    type="button"
                                    disabled={isLoadingData}
                                    onClick={() => handleGenerate(selectedType)}
                                    className="flex-1 gap-1.5 text-xs font-semibold"
                                >
                                    {isLoadingData ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Printer className="h-3.5 w-3.5" />
                                    )}
                                    {isLoadingData
                                        ? 'Cargando datos...'
                                        : 'Generar e Imprimir'}
                                </Button>
                            </div>
                        ) : (
                            <div className="flex w-full gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => {
                                        setStatus('idle');
                                    }}
                                    className="flex-1 text-xs"
                                >
                                    Modificar Datos
                                </Button>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    onClick={() => onOpenChange(false)}
                                    className="flex-1 text-xs"
                                >
                                    Cerrar
                                </Button>
                            </div>
                        )}
                    </SheetFooter>

                    {/* Hidden iframe for silent printing */}
                    <iframe
                        ref={iframeRef}
                        className="hidden"
                        title="Zebra Sticker Print Frame"
                    />
                </SheetContent>
            </Sheet>

            {/* Stacked Sheet to Add New Laboratory */}
            <LaboratorySheet
                open={isAddLabOpen}
                onOpenChange={setIsAddLabOpen}
                className="z-[70] sm:max-w-[480px]"
                overlayClassName="z-[70] bg-black/40"
                onSuccess={() => {
                    fetchLaboratories(true);
                }}
            />
        </>
    );
}
