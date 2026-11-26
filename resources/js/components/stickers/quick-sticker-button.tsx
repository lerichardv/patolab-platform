import { Printer } from 'lucide-react';
import { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import StickerProgressSheet from './sticker-progress-sheet';
import type {
    StickerType,
    StickerPreviewItem,
    CassettePreviewItem,
} from './types';

const EMPTY_ARRAY: never[] = [];

interface QuickStickerButtonProps {
    type?: StickerType;
    specimenId?: number;
    specimenIds?: number[];
    cuttingId?: number;
    cuttingIds?: number[];
    previewSpecimens?: StickerPreviewItem[];
    previewCuttings?: CassettePreviewItem[];
    variant?: 'default' | 'outline' | 'secondary' | 'ghost';
    size?: 'default' | 'sm' | 'lg' | 'icon';
    title?: string;
    label?: string;
    className?: string;
}

export default function QuickStickerButton({
    type = 'muestra',
    specimenId,
    specimenIds,
    cuttingId,
    cuttingIds,
    previewSpecimens = EMPTY_ARRAY,
    previewCuttings = EMPTY_ARRAY,
    variant = 'outline',
    size = 'sm',
    title = 'Imprimir Sticker',
    label,
    className,
}: QuickStickerButtonProps) {
    const [open, setOpen] = useState(false);

    const resolvedSpecimenIds = useMemo(
        () => (specimenId ? [specimenId] : (specimenIds ?? EMPTY_ARRAY)),
        [specimenId, specimenIds],
    );
    const resolvedCuttingIds = useMemo(
        () => (cuttingId ? [cuttingId] : (cuttingIds ?? EMPTY_ARRAY)),
        [cuttingId, cuttingIds],
    );

    return (
        <>
            <Button
                type="button"
                variant={variant}
                size={size}
                onClick={() => setOpen(true)}
                title={title}
                className={className}
            >
                <Printer className="h-3.5 w-3.5" />
                {label && <span className="ml-1.5">{label}</span>}
            </Button>

            <StickerProgressSheet
                open={open}
                onOpenChange={setOpen}
                initialType={type}
                specimenId={specimenId}
                specimenIds={resolvedSpecimenIds}
                cuttingId={cuttingId}
                cuttingIds={resolvedCuttingIds}
                previewSpecimens={previewSpecimens}
                previewCuttings={previewCuttings}
                autoStart={true}
            />
        </>
    );
}
