import { Skeleton } from '@/components/ui/skeleton';

interface Props {
    sectionCount?: number;
    rowsPerSection?: number;
}

export default function MyAssignmentsSkeleton({
    sectionCount = 2,
    rowsPerSection = 5,
}: Props) {
    const sections = Array.from({ length: sectionCount });
    const rows = Array.from({ length: rowsPerSection });

    return (
        <div className="flex flex-col gap-8">
            {sections.map((_, sectionIdx) => (
                <div key={sectionIdx} className="flex flex-col gap-3">
                    <div className="flex items-center gap-2 px-1">
                        <Skeleton className="h-3 w-3 rounded-full bg-muted-foreground/20" />
                        <Skeleton className="h-5 w-32 bg-muted-foreground/20" />
                        <Skeleton className="ml-2 h-5 w-20 rounded-full bg-muted-foreground/20" />
                    </div>
                    <div className="overflow-hidden rounded-md border bg-card">
                        <div className="border-b border-border/60 px-4 py-3">
                            <div className="grid grid-cols-6 gap-4">
                                <Skeleton className="h-4 w-24 bg-muted" />
                                <Skeleton className="h-4 w-16 bg-muted" />
                                <Skeleton className="h-4 w-28 bg-muted" />
                                <Skeleton className="h-4 w-32 bg-muted" />
                                <Skeleton className="h-4 w-20 bg-muted" />
                                <Skeleton className="ml-auto h-4 w-16 bg-muted" />
                            </div>
                        </div>
                        <div className="divide-y divide-border/40">
                            {rows.map((__, rowIdx) => (
                                <div
                                    key={rowIdx}
                                    className="grid grid-cols-6 items-center gap-4 px-4 py-3.5"
                                >
                                    <div className="flex flex-col gap-1.5">
                                        <Skeleton className="h-4 w-28 bg-muted" />
                                        <Skeleton className="h-3 w-20 bg-muted/60" />
                                    </div>
                                    <Skeleton className="h-12 w-14 rounded-md bg-muted" />
                                    <Skeleton className="h-4 w-36 bg-muted" />
                                    <div className="flex flex-col gap-1">
                                        <Skeleton className="h-4 w-24 bg-muted" />
                                        <Skeleton className="h-3 w-32 bg-muted/60" />
                                    </div>
                                    <Skeleton className="h-6 w-24 rounded-full bg-muted" />
                                    <div className="ml-auto flex gap-1">
                                        <Skeleton className="h-8 w-8 rounded-md bg-muted" />
                                        <Skeleton className="h-8 w-8 rounded-md bg-muted" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
}
