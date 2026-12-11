import { Coins } from 'lucide-react';
import { useState } from 'react';
import { SpecimenCommissionForm } from '@/components/commissions/specimen-commission-form';
import { Badge } from '@/components/ui/badge';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

export type {
    CommissionCalcType,
    CommissionParticipantRole,
    PreviewCommissionEntry,
} from '@/components/commissions/specimen-commission-form';

interface CommissionApprovalDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    specimenIdOrCode: number | string | null;
    finalize?: boolean;
    onApproved?: (specimen?: any) => void;
}

export function CommissionApprovalDialog({
    open,
    onOpenChange,
    specimenIdOrCode,
    finalize = true,
    onApproved,
}: CommissionApprovalDialogProps) {
    const [loadedBadge, setLoadedBadge] = useState<{
        key: string;
        sequenceCode: string;
    } | null>(null);

    const currentKey = specimenIdOrCode ? String(specimenIdOrCode) : null;
    const sequenceCode =
        currentKey && loadedBadge?.key === currentKey
            ? loadedBadge.sequenceCode
            : null;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex h-[90vh] max-h-[95vh] min-h-[90vh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[95vw] md:max-w-[960px] lg:max-w-[1140px]">
                <DialogHeader className="flex-none border-b border-border px-6 py-4">
                    <DialogTitle className="flex items-center gap-2 text-lg">
                        <Coins className="h-5 w-5 text-primary" />
                        {finalize
                            ? 'Aprobar Comisiones y Finalizar Muestra'
                            : 'Configurar / Editar Comisiones de la Muestra'}
                        {sequenceCode && (
                            <Badge
                                variant="secondary"
                                className="ml-1 font-mono text-xs text-primary"
                            >
                                {sequenceCode}
                            </Badge>
                        )}
                    </DialogTitle>
                    <DialogDescription>
                        {finalize
                            ? 'Por favor revise y apruebe las comisiones de la muestra antes de cerrar el reporte y finalizarla.'
                            : 'Edite los montos o porcentajes aprobados para esta muestra.'}
                    </DialogDescription>
                </DialogHeader>

                {open && specimenIdOrCode && (
                    <SpecimenCommissionForm
                        active={open}
                        specimenIdOrCode={specimenIdOrCode}
                        finalize={finalize}
                        onLoadedPreview={(payload) => {
                            setLoadedBadge({
                                key: String(specimenIdOrCode),
                                sequenceCode: payload.specimen.sequence_code,
                            });
                        }}
                        onCancel={() => onOpenChange(false)}
                        onApproved={(updatedSpecimen) => {
                            onOpenChange(false);
                            onApproved?.(updatedSpecimen);
                        }}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}
