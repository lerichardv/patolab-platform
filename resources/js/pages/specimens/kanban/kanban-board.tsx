import type { DropResult } from '@hello-pangea/dnd';
import { DragDropContext } from '@hello-pangea/dnd';
import { router } from '@inertiajs/react';
import { useRef } from 'react';
import { toast } from 'sonner';
import { updateOrder as updateSpecimenOrder } from '@/actions/App/Http/Controllers/SpecimenController';
import type { Priority, Specimen } from '../index';
import { KanbanColumn } from './kanban-column';
import { KanbanScrollButtons } from './kanban-scroll-buttons';

export interface KanbanBoardProps {
    priorities: Priority[];
    setPriorities: React.Dispatch<React.SetStateAction<Priority[]>>;
    initialPriorities: Priority[];
    deduplicateSpecimens: (prioritiesList: Priority[]) => Priority[];
    loadingMoreByPriority: Record<number, boolean>;
    auth: any;
    isSelectionMode: boolean;
    selectedIds: number[];
    toggleSelectSpecimen: (id: number) => void;
    handleView: (specimen: Specimen) => void;
    handleAssignClick: (specimen: Specimen) => void;
    handleCollaboratorClick?: (specimen: Specimen) => void;
    handleEdit: (specimen: Specimen) => void;
    handleLoadGroupAndOpenSheet: (groupId: number) => void;
    handleCancelClick: (specimen: Specimen) => void;
    handleDeleteClick: (specimen: Specimen) => void;
    handleSendReportClick?: (specimen: Specimen) => void;
    handleLoadMore: (priorityId: number) => void;
}

export function KanbanBoard({
    priorities,
    setPriorities,
    initialPriorities,
    deduplicateSpecimens,
    loadingMoreByPriority,
    auth,
    isSelectionMode,
    selectedIds,
    toggleSelectSpecimen,
    handleView,
    handleAssignClick,
    handleCollaboratorClick,
    handleEdit,
    handleLoadGroupAndOpenSheet,
    handleCancelClick,
    handleDeleteClick,
    handleSendReportClick,
    handleLoadMore,
}: KanbanBoardProps) {
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    const onDragEnd = (result: DropResult) => {
        const { source, destination, draggableId } = result;

        if (!destination) {
            return;
        }

        if (
            source.droppableId === destination.droppableId &&
            source.index === destination.index
        ) {
            return;
        }

        const movedSpecimenId = parseInt(draggableId);
        const sourcePriorityId = parseInt(source.droppableId);
        const destPriorityId = parseInt(destination.droppableId);

        const sourcePriorityIndex = priorities.findIndex(
            (p) => p.id === sourcePriorityId,
        );
        const destPriorityIndex = priorities.findIndex(
            (p) => p.id === destPriorityId,
        );

        if (sourcePriorityIndex === -1 || destPriorityIndex === -1) {
            return;
        }

        const sourcePriority = priorities[sourcePriorityIndex];
        const destPriority = priorities[destPriorityIndex];

        const sourceSpecimens = [...sourcePriority.specimens];
        const destSpecimens =
            sourcePriorityId === destPriorityId
                ? sourceSpecimens
                : [...destPriority.specimens];

        const sourceIndex = sourceSpecimens.findIndex(
            (s) => s.id === movedSpecimenId,
        );

        if (sourceIndex === -1) {
            return;
        }

        const [movedSpecimen] = sourceSpecimens.splice(sourceIndex, 1);
        movedSpecimen.priority_id = destPriorityId;

        const targetIndex = Math.min(destination.index, destSpecimens.length);
        destSpecimens.splice(targetIndex, 0, movedSpecimen);

        const newPriorities = [...priorities];

        if (sourcePriorityId === destPriorityId) {
            newPriorities[sourcePriorityIndex] = {
                ...sourcePriority,
                specimens: destSpecimens,
            };
        } else {
            newPriorities[sourcePriorityIndex] = {
                ...sourcePriority,
                specimens: sourceSpecimens,
                pagination: sourcePriority.pagination
                    ? {
                          ...sourcePriority.pagination,
                          total: Math.max(
                              0,
                              sourcePriority.pagination.total - 1,
                          ),
                      }
                    : undefined,
            };

            newPriorities[destPriorityIndex] = {
                ...destPriority,
                specimens: destSpecimens,
                pagination: destPriority.pagination
                    ? {
                          ...destPriority.pagination,
                          total: destPriority.pagination.total + 1,
                      }
                    : undefined,
            };

            const specimenIdentifier = movedSpecimen.sequence_code
                ? `${movedSpecimen.sequence_code} - ${movedSpecimen.customer_relation?.name || ''}`
                : movedSpecimen.customer_relation?.name ||
                  `Muestra #${movedSpecimen.id}`;

            toast.success('Prioridad de muestra actualizada', {
                description: `La muestra "${specimenIdentifier}" ha sido trasladada a la prioridad "${destPriority.name}".`,
            });
        }

        setPriorities(newPriorities);

        const itemsToUpdate = destSpecimens.map((specimen, index) => ({
            id: specimen.id,
            priority_id: destPriorityId,
            order: index + 1,
        }));

        router.post(
            updateSpecimenOrder().url,
            { items: itemsToUpdate },
            {
                preserveScroll: true,
                preserveState: true,
                onError: () => {
                    toast.error('Error al actualizar el orden');
                    setPriorities(deduplicateSpecimens(initialPriorities));
                },
            },
        );
    };

    return (
        <div className="group/kanban relative flex-1 overflow-hidden">
            <KanbanScrollButtons
                containerRef={scrollContainerRef}
                dependencies={[priorities]}
            />

            <div
                ref={scrollContainerRef}
                className="h-full w-full overflow-x-auto pb-4"
            >
                <DragDropContext onDragEnd={onDragEnd}>
                    <div className="flex min-h-[calc(100vh-200px)] gap-4">
                        {priorities.map((priority) => (
                            <KanbanColumn
                                key={priority.id}
                                priority={priority}
                                isLoadingMore={Boolean(
                                    loadingMoreByPriority[priority.id],
                                )}
                                auth={auth}
                                isSelectionMode={isSelectionMode}
                                selectedIds={selectedIds}
                                toggleSelectSpecimen={toggleSelectSpecimen}
                                handleView={handleView}
                                handleAssignClick={handleAssignClick}
                                handleCollaboratorClick={
                                    handleCollaboratorClick
                                }
                                handleEdit={handleEdit}
                                handleLoadGroupAndOpenSheet={
                                    handleLoadGroupAndOpenSheet
                                }
                                handleCancelClick={handleCancelClick}
                                handleDeleteClick={handleDeleteClick}
                                handleSendReportClick={handleSendReportClick}
                                handleLoadMore={handleLoadMore}
                            />
                        ))}
                    </div>
                </DragDropContext>
            </div>
        </div>
    );
}
