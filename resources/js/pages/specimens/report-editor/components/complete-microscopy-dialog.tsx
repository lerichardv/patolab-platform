import { PDFViewer, ZoomMode } from '@embedpdf/react-pdf-viewer';
import type {
    PluginRegistry,
    ViewportCapability,
    ScrollCapability,
    UICapability,
} from '@embedpdf/react-pdf-viewer';
import {
    AlertCircle,
    ArrowDown,
    ArrowRight,
    Check,
    CircleMinus,
    Coins,
    FileText,
    Flag,
    Loader2,
    Lock,
    Unlock,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SpecimenCommissionReadOnlySummary } from '@/components/commissions/specimen-commission-readonly-summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useAppearance } from '@/hooks/use-appearance';
import { cn } from '@/lib/utils';
import type { SpecimenReportResult } from '../types';

interface CompleteMicroscopyDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    tempPdfUrl: string | null;
    specimenIdOrCode?: number | string | null;
    needsCommissionApproval?: boolean;
    isAlreadyFinalized?: boolean;
    onBeforeCommissionStep?: () => boolean;
    onConfirm: () => void;
    onApproved?: (specimen?: any) => void;
    isPositive: SpecimenReportResult | null;
    onIsPositiveChange: (
        value: SpecimenReportResult | null,
    ) => void | Promise<void>;
}

export const CompleteMicroscopyDialog: React.FC<
    CompleteMicroscopyDialogProps
> = ({
    open,
    onOpenChange,
    tempPdfUrl,
    specimenIdOrCode = null,
    needsCommissionApproval = true,
    isAlreadyFinalized = false,
    onBeforeCommissionStep,
    onConfirm,
    isPositive,
    onIsPositiveChange,
}) => {
    const { appearance } = useAppearance();
    const dialogPreviewContainerRef = useRef<HTMLDivElement>(null);
    const wheelStopHandlerRef = useRef<((e: Event) => void) | null>(null);

    // Prevent modal scroll-lock libraries (e.g. react-remove-scroll) from cancelling wheel & touch scrolling.
    // This must run when the container mounts (ref callback), NOT via a `useEffect([open])` — Radix
    // `Presence` mounts the dialog content after the parent effect fires, so the ref is still null then.
    const setDialogPreviewContainer = useCallback(
        (node: HTMLDivElement | null) => {
            const prevHandler = wheelStopHandlerRef.current;
            const prevContainer = dialogPreviewContainerRef.current;

            if (prevHandler && prevContainer) {
                prevContainer.removeEventListener('wheel', prevHandler);
                prevContainer.removeEventListener('touchmove', prevHandler);
            }

            dialogPreviewContainerRef.current = node;

            if (node) {
                const stopPropagation = (e: Event) => {
                    e.stopPropagation();
                };
                wheelStopHandlerRef.current = stopPropagation;
                node.addEventListener('wheel', stopPropagation, {
                    passive: true,
                });
                node.addEventListener('touchmove', stopPropagation, {
                    passive: true,
                });
            } else {
                wheelStopHandlerRef.current = null;
            }
        },
        [],
    );

    const [step, setStep] = useState<1 | 2>(1);
    const [scrollPercentage, setScrollPercentage] = useState(0);
    const [hasScrolledToEnd, setHasScrolledToEnd] = useState(false);
    const [isPdfLoaded, setIsPdfLoaded] = useState(false);
    const [canFinalize, setCanFinalize] = useState<boolean | null>(null);
    const [loadedBadge, setLoadedBadge] = useState<{
        key: string;
        sequenceCode: string;
    } | null>(null);

    const isLoadingPermission =
        !isAlreadyFinalized && open && canFinalize === null;
    const effectiveCanConfirm = isAlreadyFinalized
        ? true
        : canFinalize === true;
    const registryRef = useRef<PluginRegistry | null>(null);
    const cleanupsRef = useRef<(() => void)[]>([]);

    const hasCommissionStep = Boolean(
        !isAlreadyFinalized && needsCommissionApproval && specimenIdOrCode,
    );
    const currentKey = specimenIdOrCode ? String(specimenIdOrCode) : null;
    const sequenceCode =
        currentKey && loadedBadge?.key === currentKey
            ? loadedBadge.sequenceCode
            : typeof specimenIdOrCode === 'string'
              ? specimenIdOrCode
              : null;

    useEffect(() => {
        if (!open || isAlreadyFinalized) {
            return;
        }

        let isMounted = true;

        fetch('/specimens/can-finalize', {
            headers: {
                Accept: 'application/json',
            },
        })
            .then((res) => {
                if (!res.ok) {
                    throw new Error('Error al consultar permisos');
                }

                return res.json();
            })
            .then((data) => {
                if (isMounted) {
                    setCanFinalize(Boolean(data.can_finalize));
                }
            })
            .catch((err) => {
                console.error(
                    'Error al verificar permiso para finalizar muestra:',
                    err,
                );

                if (isMounted) {
                    setCanFinalize(false);
                }
            });

        return () => {
            isMounted = false;
        };
    }, [open, isAlreadyFinalized]);

    const resetDialogState = () => {
        setStep(1);
        setIsPdfLoaded(false);
        setScrollPercentage(0);
        setHasScrolledToEnd(false);
        setCanFinalize(null);
        setLoadedBadge(null);
        cleanupsRef.current.forEach((cleanup) => cleanup());
        cleanupsRef.current = [];
        registryRef.current = null;
    };

    const handleOpenChange = (newOpen: boolean) => {
        if (!newOpen) {
            resetDialogState();
        }

        onOpenChange(newOpen);
    };

    useEffect(() => {
        return () => {
            cleanupsRef.current.forEach((cleanup) => cleanup());
            cleanupsRef.current = [];
            registryRef.current = null;
        };
    }, []);

    const handlePdfReady = (registry: PluginRegistry) => {
        registryRef.current = registry;
        cleanupsRef.current.forEach((cleanup) => cleanup());
        cleanupsRef.current = [];

        const uiPlugin = registry.getPlugin('ui');
        const uiCapability = (
            uiPlugin && typeof uiPlugin.provides === 'function'
                ? uiPlugin.provides()
                : undefined
        ) as UICapability | undefined;

        if (uiCapability) {
            const schema = uiCapability.getSchema();
            const toolbar = schema?.toolbars?.['main-toolbar'];

            if (toolbar) {
                const items = JSON.parse(JSON.stringify(toolbar.items));

                // Remove page-settings-button from left-group
                const leftGroup = items.find(
                    (item: { id: string }) => item.id === 'left-group',
                );

                if (leftGroup && Array.isArray(leftGroup.items)) {
                    leftGroup.items = leftGroup.items.filter(
                        (item: { id: string }) =>
                            item.id !== 'page-settings-button',
                    );
                }

                // Filter out mode-tabs and mode-select-button
                const filteredItems = items.filter(
                    (item: { id: string }) =>
                        item.id !== 'mode-tabs' &&
                        item.id !== 'mode-select-button',
                );

                // In right-group, remove comment-button and add fullscreen-button
                const rightGroup = filteredItems.find(
                    (item: { id: string }) => item.id === 'right-group',
                );

                if (rightGroup && Array.isArray(rightGroup.items)) {
                    rightGroup.items = rightGroup.items.filter(
                        (item: { id: string }) => item.id !== 'comment-button',
                    );

                    if (
                        !rightGroup.items.some(
                            (item: { id: string }) =>
                                item.id === 'fullscreen-button',
                        )
                    ) {
                        rightGroup.items.push({
                            type: 'command-button',
                            id: 'fullscreen-button',
                            commandId: 'document:fullscreen',
                            variant: 'icon',
                        });
                    }
                }

                uiCapability.mergeSchema({
                    toolbars: {
                        'main-toolbar': {
                            ...toolbar,
                            items: filteredItems,
                        },
                    },
                });
            }
        }

        const viewportPlugin = registry.getPlugin('viewport');
        const viewportCapability = (
            viewportPlugin && typeof viewportPlugin.provides === 'function'
                ? viewportPlugin.provides()
                : undefined
        ) as ViewportCapability | undefined;

        const scrollPlugin = registry.getPlugin('scroll');
        const scrollCapability = (
            scrollPlugin && typeof scrollPlugin.provides === 'function'
                ? scrollPlugin.provides()
                : undefined
        ) as ScrollCapability | undefined;

        const updateScrollMetrics = () => {
            if (!viewportCapability) {
                return;
            }

            try {
                const metrics = viewportCapability.getMetrics();

                if (!metrics) {
                    return;
                }

                const { scrollTop, scrollHeight, clientHeight } = metrics;

                if (scrollHeight <= 0 || clientHeight <= 0) {
                    return;
                }

                setIsPdfLoaded(true);

                const totalScrollable = scrollHeight - clientHeight;

                if (totalScrollable <= 10) {
                    setScrollPercentage(100);
                    setHasScrolledToEnd(true);
                } else {
                    const pct = Math.min(
                        100,
                        Math.max(
                            0,
                            Math.round((scrollTop / totalScrollable) * 100),
                        ),
                    );
                    setScrollPercentage(pct);

                    if (totalScrollable - scrollTop <= 50 || pct >= 98) {
                        setHasScrolledToEnd(true);
                    }
                }
            } catch {
                // Ignore if metrics are not ready yet
            }
        };

        if (viewportCapability) {
            updateScrollMetrics();
            setTimeout(updateScrollMetrics, 100);
            setTimeout(updateScrollMetrics, 300);

            const unsubViewport = viewportCapability.onViewportChange(() => {
                updateScrollMetrics();
            });
            const unsubResize = viewportCapability.onViewportResize(() => {
                updateScrollMetrics();
            });
            const unsubScroll = viewportCapability.onScrollChange(() => {
                updateScrollMetrics();
            });

            cleanupsRef.current.push(unsubViewport, unsubResize, unsubScroll);
        }

        if (scrollCapability) {
            const unsubLayoutReady = scrollCapability.onLayoutReady(() => {
                updateScrollMetrics();
            });
            const unsubLayoutChange = scrollCapability.onLayoutChange(() => {
                updateScrollMetrics();
            });
            const unsubScrollCap = scrollCapability.onScroll(() => {
                updateScrollMetrics();
            });

            cleanupsRef.current.push(
                unsubLayoutReady,
                unsubLayoutChange,
                unsubScrollCap,
            );
        }
    };

    const isPositiveSelected =
        isPositive === 'positive' ||
        isPositive === 'negative' ||
        isPositive === 'non_diagnostic';
    const isPositiveDropdownValue = isPositive ?? 'unselected';

    const handleStep1Continue = () => {
        if (
            !hasScrolledToEnd ||
            !effectiveCanConfirm ||
            isLoadingPermission ||
            !isPositiveSelected
        ) {
            return;
        }

        if (hasCommissionStep) {
            if (onBeforeCommissionStep && !onBeforeCommissionStep()) {
                handleOpenChange(false);

                return;
            }

            setStep(2);

            return;
        }

        handleOpenChange(false);
        onConfirm();
    };

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent
                onPointerDownOutside={(e) => e.preventDefault()}
                className="flex h-[96dvh] max-h-[96dvh] min-h-[95dvh] w-[96vw] max-w-6xl flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl"
            >
                <DialogHeader
                    className={cn(
                        'flex-none px-6 pt-3',
                        hasCommissionStep
                            ? 'pb-1.5'
                            : 'border-b border-border pb-3',
                    )}
                >
                    <div className="flex flex-col gap-3 pr-8 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-1">
                            <DialogTitle className="flex flex-wrap items-center gap-2 text-lg">
                                {step === 1 ? (
                                    <>
                                        <FileText className="h-5 w-5 text-primary" />
                                        <span>
                                            {isAlreadyFinalized
                                                ? '¿Confirmar cambios y bloquear edición del reporte?'
                                                : '¿Confirmar completado de microscopía y previsualizar reporte?'}
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        <Coins className="h-5 w-5 text-primary" />
                                        <span>
                                            Estado de Comisiones y Finalizar
                                            Muestra
                                        </span>
                                        {sequenceCode && (
                                            <Badge
                                                variant="secondary"
                                                className="ml-1 font-mono text-xs text-primary"
                                            >
                                                {sequenceCode}
                                            </Badge>
                                        )}
                                    </>
                                )}
                            </DialogTitle>
                            <DialogDescription>
                                {step === 1
                                    ? isAlreadyFinalized
                                        ? 'Verifique los cambios en la vista previa del PDF real antes de guardar y bloquear nuevamente la edición.'
                                        : 'Antes de finalizar, verifique el formato en la vista previa del PDF real.'
                                    : 'Verifique el estado de aprobación de las comisiones antes de finalizar el reporte. Puede finalizar aunque estén pendientes.'}
                            </DialogDescription>
                        </div>
                        {step === 1 && (
                            <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                                <div className="flex items-center gap-2">
                                    {isPositive === 'non_diagnostic' ? (
                                        <CircleMinus className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                                    ) : (
                                        <Flag
                                            className={cn(
                                                'h-3.5 w-3.5 shrink-0',
                                                isPositive === 'positive'
                                                    ? 'fill-red-500 text-red-600'
                                                    : 'text-muted-foreground',
                                            )}
                                        />
                                    )}
                                    <label
                                        htmlFor="specimen-is-positive-select"
                                        className="text-xs font-semibold whitespace-nowrap text-foreground"
                                    >
                                        ¿Resultado positivo?{' '}
                                        <span className="text-destructive">
                                            *
                                        </span>
                                    </label>
                                    <Select
                                        value={isPositiveDropdownValue}
                                        onValueChange={(val) => {
                                            if (
                                                val === 'positive' ||
                                                val === 'negative' ||
                                                val === 'non_diagnostic'
                                            ) {
                                                onIsPositiveChange(val);
                                            } else {
                                                onIsPositiveChange(null);
                                            }
                                        }}
                                    >
                                        <SelectTrigger
                                            id="specimen-is-positive-select"
                                            className={cn(
                                                'h-8 w-44 text-xs',
                                                !isPositiveSelected &&
                                                    'border-amber-500/70 focus:ring-amber-500/30',
                                            )}
                                        >
                                            <SelectValue placeholder="Sin seleccionar" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="unselected">
                                                Sin seleccionar
                                            </SelectItem>
                                            <SelectItem value="positive">
                                                Sí (Positivo)
                                            </SelectItem>
                                            <SelectItem value="negative">
                                                No (Negativo)
                                            </SelectItem>
                                            <SelectItem value="non_diagnostic">
                                                No diagnóstico
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                {!isPositiveSelected && (
                                    <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                        Campo obligatorio para continuar.
                                    </span>
                                )}
                            </div>
                        )}
                    </div>
                </DialogHeader>

                {hasCommissionStep && (
                    <div className="px-6 pt-1">
                        <div className="mx-auto flex w-full max-w-lg flex-nowrap items-center justify-center gap-2 border-b border-border/40 pb-2.5 sm:gap-4">
                            {/* Paso 1 */}
                            <button
                                type="button"
                                onClick={() => {
                                    if (step > 1) {
                                        setStep(1);
                                    }
                                }}
                                className={cn(
                                    'group flex cursor-pointer items-center gap-2 text-left focus:outline-none sm:gap-3',
                                    step > 1 && 'hover:opacity-80',
                                )}
                            >
                                <div
                                    className={cn(
                                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-all duration-200',
                                        step === 1
                                            ? 'bg-primary text-primary-foreground ring-4 ring-primary/10'
                                            : 'bg-emerald-500 text-white',
                                    )}
                                >
                                    {step > 1 ? (
                                        <Check className="h-4.5 w-4.5 stroke-[3]" />
                                    ) : (
                                        '1'
                                    )}
                                </div>
                                <div className="flex flex-col">
                                    <span
                                        className={cn(
                                            'text-xs leading-none font-bold transition-colors',
                                            step === 1
                                                ? 'text-foreground'
                                                : 'text-muted-foreground group-hover:text-foreground',
                                        )}
                                    >
                                        Paso 1
                                    </span>
                                    <span
                                        className={cn(
                                            'mt-1 hidden text-[11px] leading-none font-medium transition-colors sm:block',
                                            step === 1
                                                ? 'font-semibold text-primary'
                                                : 'text-muted-foreground group-hover:text-foreground',
                                        )}
                                    >
                                        Previsualizar Reporte
                                    </span>
                                </div>
                            </button>

                            <div className="h-[2px] w-8 shrink-0 overflow-hidden rounded-full bg-muted-foreground/20 sm:w-12">
                                <div
                                    className={cn(
                                        'h-full bg-primary transition-all duration-300 ease-out',
                                        step > 1 ? 'w-full' : 'w-0',
                                    )}
                                />
                            </div>

                            {/* Paso 2 */}
                            <button
                                type="button"
                                onClick={handleStep1Continue}
                                className={cn(
                                    'group flex cursor-pointer items-center gap-2 text-left focus:outline-none sm:gap-3',
                                    step !== 2 && 'hover:opacity-80',
                                )}
                            >
                                <div
                                    className={cn(
                                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-all duration-200',
                                        step === 2
                                            ? 'bg-primary text-primary-foreground ring-4 ring-primary/10'
                                            : 'border border-border bg-muted text-muted-foreground',
                                    )}
                                >
                                    2
                                </div>
                                <div className="flex flex-col">
                                    <span
                                        className={cn(
                                            'text-xs leading-none font-bold transition-colors',
                                            step === 2
                                                ? 'text-foreground'
                                                : 'text-muted-foreground group-hover:text-foreground',
                                        )}
                                    >
                                        Paso 2
                                    </span>
                                    <span
                                        className={cn(
                                            'mt-1 hidden text-[11px] leading-none font-medium transition-colors sm:block',
                                            step === 2
                                                ? 'font-semibold text-primary'
                                                : 'text-muted-foreground group-hover:text-foreground',
                                        )}
                                    >
                                        Revisar Comisiones
                                    </span>
                                </div>
                            </button>
                        </div>
                    </div>
                )}

                {/* Step 1: PDF Preview (kept mounted while open so returning from Step 2 preserves scroll) */}
                <div
                    className={
                        step === 1
                            ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
                            : 'hidden'
                    }
                >
                    <div className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden px-6 py-2.5">
                        {/* Progress indicators */}
                        <div className="mb-1.5 flex flex-none items-center justify-between px-1 text-xs">
                            <span className="font-medium text-muted-foreground">
                                Progreso de lectura del reporte
                            </span>
                            {isPdfLoaded ? (
                                <span className="font-bold text-fuchsia-600 dark:text-fuchsia-400">
                                    {scrollPercentage}%
                                </span>
                            ) : (
                                <span className="flex animate-pulse items-center gap-1.5 font-medium text-muted-foreground">
                                    <span className="inline-block h-2 w-2 animate-spin rounded-full border-2 border-fuchsia-600 border-t-transparent dark:border-fuchsia-400" />
                                    Cargando visor...
                                </span>
                            )}
                        </div>
                        <div className="mb-2.5 h-1.5 w-full flex-none overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            {isPdfLoaded ? (
                                <div
                                    className="h-full rounded-full bg-fuchsia-600 transition-all duration-200"
                                    style={{ width: `${scrollPercentage}%` }}
                                />
                            ) : (
                                <div className="h-full w-full animate-pulse bg-fuchsia-600/30 dark:bg-fuchsia-400/30" />
                            )}
                        </div>

                        {/* Scrollable Container */}
                        <div
                            ref={setDialogPreviewContainer}
                            className="relative flex min-h-0 w-full flex-1"
                        >
                            {tempPdfUrl && (
                                <div className="relative h-full w-full border border-gray-300 shadow-sm dark:border-gray-700">
                                    <PDFViewer
                                        config={{
                                            src: tempPdfUrl,
                                            tabBar: 'never',
                                            disabledCategories: [
                                                'print',
                                                'download',
                                                'annotation',
                                                'search',
                                                'zoom',
                                                'form',
                                                'redaction',
                                                'insert',
                                                'panel-comment',
                                                'page-settings',
                                                'mode',
                                            ],
                                            zoom: {
                                                defaultZoomLevel:
                                                    ZoomMode.FitWidth,
                                            },
                                            theme: {
                                                preference:
                                                    appearance || 'light',
                                            },
                                        }}
                                        className="h-full w-full rounded-lg"
                                        style={{
                                            width: '100%',
                                            height: '100%',
                                        }}
                                        onReady={handlePdfReady}
                                    />
                                </div>
                            )}
                        </div>

                        {/* Floating bottom cue */}
                        {isPdfLoaded && !hasScrolledToEnd && (
                            <div className="pointer-events-none absolute bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900/90 px-4 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur-sm transition-all duration-300 dark:bg-slate-50/90 dark:text-slate-900">
                                <ArrowDown className="h-3.5 w-3.5 animate-pulse" />
                                <span>{`Desplace para confirmar lectura (${scrollPercentage}%)`}</span>
                            </div>
                        )}
                    </div>

                    <DialogFooter className="flex flex-none flex-col gap-3 border-t border-border bg-muted/20 px-6 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-2 text-xs">
                            {isLoadingPermission && (
                                <span className="flex items-center gap-1 text-muted-foreground">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    Verificando permisos...
                                </span>
                            )}
                            {!isAlreadyFinalized &&
                                !isLoadingPermission &&
                                canFinalize === false && (
                                    <div className="flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                                        <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                        <span>
                                            Tu rol no tiene permiso para
                                            finalizar el reporte de esta
                                            muestra.
                                        </span>
                                    </div>
                                )}
                            {!isLoadingPermission &&
                                effectiveCanConfirm &&
                                hasCommissionStep && (
                                    <div className="flex items-center gap-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs text-foreground">
                                        <Coins className="h-4 w-4 shrink-0 text-primary" />
                                        <span>
                                            En el siguiente paso podrá verificar
                                            el estado de las comisiones antes de
                                            finalizar el reporte.
                                        </span>
                                    </div>
                                )}
                        </div>

                        <div className="flex items-center justify-end gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => handleOpenChange(false)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                type="button"
                                onClick={handleStep1Continue}
                                disabled={
                                    !hasScrolledToEnd ||
                                    !effectiveCanConfirm ||
                                    isLoadingPermission ||
                                    !isPositiveSelected
                                }
                                className={cn(
                                    'cursor-pointer gap-2 transition-all duration-300',
                                    hasScrolledToEnd &&
                                        effectiveCanConfirm &&
                                        !isLoadingPermission &&
                                        isPositiveSelected
                                        ? 'bg-fuchsia-600 text-white shadow-md shadow-fuchsia-500/25 hover:bg-fuchsia-700 active:scale-[0.98]'
                                        : 'pointer-events-none cursor-not-allowed bg-slate-200 text-slate-400 opacity-50 dark:bg-slate-800 dark:text-slate-500',
                                )}
                            >
                                {hasScrolledToEnd &&
                                effectiveCanConfirm &&
                                !isLoadingPermission &&
                                isPositiveSelected ? (
                                    <>
                                        {hasCommissionStep ? (
                                            <ArrowRight className="h-4 w-4" />
                                        ) : (
                                            <Unlock className="h-4 w-4" />
                                        )}
                                        <span>
                                            {isAlreadyFinalized
                                                ? 'Guardar y Bloquear Edición'
                                                : hasCommissionStep
                                                  ? 'Revisar Comisiones y Finalizar'
                                                  : 'Finalizar Reporte'}
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        <Lock className="h-4 w-4" />
                                        <span>
                                            {isAlreadyFinalized
                                                ? 'Guardar y Bloquear Edición'
                                                : hasCommissionStep
                                                  ? 'Revisar Comisiones y Finalizar'
                                                  : 'Finalizar Reporte'}
                                        </span>
                                    </>
                                )}
                            </Button>
                        </div>
                    </DialogFooter>
                </div>

                {/* Step 2: Independent Read-Only Commission Status Summary */}
                {open && step === 2 && specimenIdOrCode && (
                    <SpecimenCommissionReadOnlySummary
                        active={open && step === 2}
                        specimenIdOrCode={specimenIdOrCode}
                        canFinalize={canFinalize === true}
                        cancelLabel="Volver al Reporte"
                        confirmLabel="Finalizar Reporte"
                        onLoadedPreview={(payload) => {
                            setLoadedBadge({
                                key: String(specimenIdOrCode),
                                sequenceCode: payload.specimen.sequence_code,
                            });
                        }}
                        onCancel={() => setStep(1)}
                        onConfirmFinalize={() => {
                            handleOpenChange(false);
                            onConfirm();
                        }}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
};
