import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export interface RegenerateSequenceCodeDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    currentCode: string | null;
    isLoading?: boolean;
    onConfirm: () => void | Promise<void>;
}

export function RegenerateSequenceCodeDialog({
    open,
    onOpenChange,
    currentCode,
    isLoading = false,
    onConfirm,
}: RegenerateSequenceCodeDialogProps) {
    return (
        <AlertDialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!isLoading) {
                    onOpenChange(nextOpen);
                }
            }}
        >
            <AlertDialogContent className="z-[120] max-w-[460px]">
                <AlertDialogHeader>
                    <AlertDialogTitle className="flex items-center gap-2">
                        <RefreshCw className="h-5 w-5 text-primary" />
                        <span>¿Regenerar código de muestra?</span>
                    </AlertDialogTitle>
                    <AlertDialogDescription asChild>
                        <div className="space-y-3 pt-1 text-sm text-muted-foreground">
                            <p>
                                ¿Está seguro que desea solicitar un nuevo código
                                de secuencia disponible directamente desde la
                                base de datos para reemplazar el código actual?
                            </p>

                            {currentCode && (
                                <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                                    <span className="font-medium text-muted-foreground">
                                        Código actual:
                                    </span>
                                    <span className="font-mono font-bold text-foreground">
                                        {currentCode}
                                    </span>
                                </div>
                            )}

                            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                <span>
                                    Si ya imprimió el sticker del frasco con el
                                    código anterior, deberá imprimir un nuevo
                                    sticker con el código regenerado.
                                </span>
                            </div>
                        </div>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isLoading}>
                        Cancelar
                    </AlertDialogCancel>
                    <Button
                        type="button"
                        disabled={isLoading}
                        onClick={() => void onConfirm()}
                    >
                        {isLoading ? (
                            <Spinner className="mr-2" />
                        ) : (
                            <RefreshCw className="mr-2 h-4 w-4" />
                        )}
                        {isLoading
                            ? 'Generando...'
                            : 'Sí, generar nuevo código'}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

export interface RegenerateSequenceCodeButtonProps {
    onClick: () => void;
    hasConflict?: boolean;
    disabled?: boolean;
    label?: string;
    size?: 'icon' | 'sm';
    className?: string;
}

export function RegenerateSequenceCodeButton({
    onClick,
    hasConflict = false,
    disabled = false,
    label,
    size = 'sm',
    className,
}: RegenerateSequenceCodeButtonProps) {
    const button = (
        <Button
            type="button"
            variant={hasConflict ? 'destructive' : 'outline'}
            size={size}
            disabled={disabled}
            onClick={onClick}
            aria-label={label || 'Regenerar código de muestra'}
            className={cn(
                size === 'icon'
                    ? 'h-5 w-5 p-0'
                    : 'h-7 gap-1 px-2 text-xs font-medium',
                !hasConflict &&
                    size === 'icon' &&
                    'border-transparent bg-transparent text-amber-700 hover:bg-amber-100 hover:text-amber-900 dark:text-amber-400 dark:hover:bg-amber-900/30',
                hasConflict && 'animate-pulse shadow-sm',
                className,
            )}
        >
            <RefreshCw
                className={cn(size === 'icon' ? 'h-3 w-3' : 'h-3.5 w-3.5')}
            />
            {label && <span>{label}</span>}
        </Button>
    );

    return (
        <TooltipProvider delayDuration={200}>
            <Tooltip>
                <TooltipTrigger asChild>{button}</TooltipTrigger>
                <TooltipContent side="top" className="z-[130] text-xs">
                    {hasConflict
                        ? 'Código en conflicto: haga clic para regenerar un nuevo código disponible'
                        : 'Regenerar código de muestra desde la base de datos'}
                </TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}
