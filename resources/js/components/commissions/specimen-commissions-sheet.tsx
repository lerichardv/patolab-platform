import { Coins } from 'lucide-react';
import { useState } from 'react';
import { SpecimenCommissionForm } from '@/components/commissions/specimen-commission-form';
import { SpecimenCommissionReadOnlySummary } from '@/components/commissions/specimen-commission-readonly-summary';
import HeadingSheet from '@/components/heading-sheet';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent } from '@/components/ui/sheet';

interface SpecimenCommissionsSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    specimenIdOrCode: number | string | null;
    readOnly?: boolean;
    onSaved?: (specimen?: any) => void;
    onApproved?: (specimen?: any) => void;
}

export function SpecimenCommissionsSheet({
    open,
    onOpenChange,
    specimenIdOrCode,
    readOnly = false,
    onSaved,
    onApproved,
}: SpecimenCommissionsSheetProps) {
    const [loadedBadge, setLoadedBadge] = useState<{
        key: string;
        sequenceCode: string;
    } | null>(null);

    const currentKey = specimenIdOrCode ? String(specimenIdOrCode) : null;
    const sequenceCode =
        currentKey && loadedBadge?.key === currentKey
            ? loadedBadge.sequenceCode
            : typeof specimenIdOrCode === 'string'
              ? specimenIdOrCode
              : null;

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                className={
                    readOnly
                        ? 'flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[95vw] md:max-w-[760px]'
                        : 'flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[95vw] md:max-w-[980px] lg:max-w-[1180px]'
                }
            >
                <div className="flex-none border-b border-border pb-4">
                    <HeadingSheet
                        title={
                            <div className="flex flex-wrap items-center gap-2 pr-6">
                                <Coins className="h-5 w-5 text-primary" />
                                <span>
                                    {readOnly
                                        ? 'Comisiones de la Muestra'
                                        : 'Configurar y Aprobar Comisiones'}
                                </span>
                                {sequenceCode && (
                                    <Badge
                                        variant="secondary"
                                        className="font-mono text-xs text-primary"
                                    >
                                        {sequenceCode}
                                    </Badge>
                                )}
                            </div>
                        }
                        description={
                            readOnly
                                ? 'Consulte el estado y detalle de las comisiones registradas para esta muestra.'
                                : 'Cree, edite o apruebe las comisiones de patólogos y colaboradores de forma individual o en conjunto.'
                        }
                    />
                </div>

                {open &&
                    specimenIdOrCode &&
                    (readOnly ? (
                        <SpecimenCommissionReadOnlySummary
                            active={open}
                            specimenIdOrCode={specimenIdOrCode}
                            cancelLabel="Cerrar"
                            onCancel={() => onOpenChange(false)}
                            onLoadedPreview={(payload) => {
                                setLoadedBadge({
                                    key: String(specimenIdOrCode),
                                    sequenceCode:
                                        payload.specimen.sequence_code,
                                });
                            }}
                            bodyClassName="px-5 py-4"
                            footerClassName="px-5 py-4"
                        />
                    ) : (
                        <SpecimenCommissionForm
                            active={open}
                            specimenIdOrCode={specimenIdOrCode}
                            finalize={false}
                            onLoadedPreview={(payload) => {
                                setLoadedBadge({
                                    key: String(specimenIdOrCode),
                                    sequenceCode:
                                        payload.specimen.sequence_code,
                                });
                            }}
                            onCancel={() => onOpenChange(false)}
                            onSaved={(updatedSpecimen) => {
                                onSaved?.(updatedSpecimen);
                            }}
                            onApproved={(updatedSpecimen) => {
                                onOpenChange(false);
                                onApproved?.(updatedSpecimen);
                            }}
                            bodyClassName="px-5 py-4"
                            footerClassName="px-5 py-4"
                        />
                    ))}
            </SheetContent>
        </Sheet>
    );
}
