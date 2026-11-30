import { router } from '@inertiajs/react';
import axios from 'axios';
import { User, Trash2, Microscope, UserPlus } from 'lucide-react';
import { useState, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import HeadingSheet from '@/components/heading-sheet';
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
import { Button } from '@/components/ui/button';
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
import { Separator } from '@/components/ui/separator';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { usePathologistFormData } from '@/hooks/use-pathologist-form-data';
import SpecimenBulkPathologistSkeleton from './specimen-bulk-pathologist-skeleton';

interface Props {
    selectedSpecimens: any[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
    usersList?: any[];
    pathologists?: any[];
    onSuccess?: () => void;
}

export default function SpecimenBulkCollaboratorSheet({
    selectedSpecimens = [],
    open,
    onOpenChange,
    usersList = [],
    pathologists = [],
    onSuccess,
}: Props) {
    const { data: formData, isLoading } = usePathologistFormData({
        enabled: open,
    });

    const resolvedUsers = useMemo(() => {
        if (formData?.usersList && formData.usersList.length > 0) {
            return formData.usersList;
        }

        if (usersList && usersList.length > 0) {
            return usersList;
        }

        if (pathologists && pathologists.length > 0) {
            return pathologists;
        }

        return formData?.pathologists || [];
    }, [formData, usersList, pathologists]);

    const selectedSpecimensKey = useMemo(() => {
        return selectedSpecimens
            .map((s) => s.id)
            .sort((a, b) => a - b)
            .join(',');
    }, [selectedSpecimens]);

    const [prevSelectedSpecimensKey, setPrevSelectedSpecimensKey] =
        useState(selectedSpecimensKey);
    const [localSpecimens, setLocalSpecimens] = useState<any[] | null>(null);
    const [isAssigning, setIsAssigning] = useState(false);
    const hasMutatedRef = useRef(false);

    if (selectedSpecimensKey !== prevSelectedSpecimensKey) {
        setPrevSelectedSpecimensKey(selectedSpecimensKey);
        setLocalSpecimens(null);
    }

    const currentSpecimens = localSpecimens ?? selectedSpecimens;

    const [selectedCollaboratorId, setSelectedCollaboratorId] =
        useState<string>('');
    const [collabMacroscopyAccess, setCollabMacroscopyAccess] =
        useState<boolean>(true);
    const [collabMicroscopyAccess, setCollabMicroscopyAccess] =
        useState<boolean>(true);
    const [isConfirmDialogOpen, setIsConfirmDialogOpen] =
        useState<boolean>(false);

    const specimenIds = useMemo(() => {
        return currentSpecimens.map((s) => s.id);
    }, [currentSpecimens]);

    const displayedSpecimens = useMemo(() => {
        if (currentSpecimens.length <= 7) {
            return currentSpecimens;
        }

        return currentSpecimens.slice(0, 6);
    }, [currentSpecimens]);

    // Collaborators that are assigned to at least one of the selected specimens
    const assignedCollaborators = useMemo(() => {
        const assignedIds = new Set<number>();
        currentSpecimens.forEach((specimen) => {
            specimen.collaborators?.forEach((c: any) => {
                assignedIds.add(c.id);
            });
        });

        return resolvedUsers.filter((p) => assignedIds.has(p.id));
    }, [resolvedUsers, currentSpecimens]);

    // Collaborators that are NOT assigned to all of the selected specimens
    const availableCollaborators = useMemo(() => {
        return resolvedUsers.filter((p) => {
            const assignedCount = currentSpecimens.filter((specimen) =>
                specimen.collaborators?.some((c: any) => c.id === p.id),
            ).length;

            return assignedCount < currentSpecimens.length;
        });
    }, [resolvedUsers, currentSpecimens]);

    const selectedCollaboratorName = useMemo(() => {
        return (
            resolvedUsers.find(
                (p: any) => p.id.toString() === selectedCollaboratorId,
            )?.name || 'el colaborador seleccionado'
        );
    }, [resolvedUsers, selectedCollaboratorId]);

    const handleAssignClick = () => {
        if (
            !selectedCollaboratorId ||
            specimenIds.length === 0 ||
            isAssigning
        ) {
            return;
        }

        if (specimenIds.length > 1) {
            setIsConfirmDialogOpen(true);
        } else {
            handleAssignCollaborator(selectedCollaboratorId);
        }
    };

    const handleAssignCollaborator = async (userId: string) => {
        if (!userId || specimenIds.length === 0 || isAssigning) {
            return;
        }

        setIsAssigning(true);

        try {
            const response = await axios.post(
                '/specimens/bulk-action',
                {
                    ids: specimenIds,
                    action: 'assign_collaborator',
                    value: userId,
                    macroscopy_access: collabMacroscopyAccess,
                    microscopy_access: collabMicroscopyAccess,
                },
                {
                    headers: { Accept: 'application/json' },
                },
            );

            if (response.data.specimens) {
                const updatedMap = new Map(
                    response.data.specimens.map((s: any) => [s.id, s]),
                );
                setLocalSpecimens((prev) =>
                    (prev ?? selectedSpecimens).map((s) => {
                        const updated = updatedMap.get(s.id) as any;

                        return updated
                            ? {
                                  ...s,
                                  users: updated.users,
                                  collaborators: updated.collaborators,
                              }
                            : s;
                    }),
                );
            }

            hasMutatedRef.current = true;
            toast.success(
                response.data.message ||
                    'Colaborador asignado en lote correctamente',
            );
            setSelectedCollaboratorId('');
            setCollabMacroscopyAccess(true);
            setCollabMicroscopyAccess(true);
        } catch (error: any) {
            const message =
                error.response?.data?.message ||
                'Error al asignar colaborador en lote';
            toast.error(message);
        } finally {
            setIsAssigning(false);
        }
    };

    const handleToggleCollaboratorAccess = async (
        userId: number,
        field: 'macroscopy' | 'microscopy',
        checked: boolean,
    ) => {
        const assignedSpecimens = currentSpecimens.filter((specimen) =>
            specimen.collaborators?.some((c: any) => c.id === userId),
        );

        const currentMacro = assignedSpecimens.every((specimen) => {
            const c = specimen.collaborators?.find(
                (collab: any) => collab.id === userId,
            );

            return c?.pivot?.macroscopy_access
                ? Boolean(c.pivot.macroscopy_access)
                : false;
        });
        const currentMicro = assignedSpecimens.every((specimen) => {
            const c = specimen.collaborators?.find(
                (collab: any) => collab.id === userId,
            );

            return c?.pivot?.microscopy_access
                ? Boolean(c.pivot.microscopy_access)
                : false;
        });

        const macro = field === 'macroscopy' ? checked : currentMacro;
        const micro = field === 'microscopy' ? checked : currentMicro;

        // Optimistic update
        setLocalSpecimens((prev) =>
            (prev ?? selectedSpecimens).map((specimen) => {
                if (
                    !specimen.collaborators?.some((c: any) => c.id === userId)
                ) {
                    return specimen;
                }

                return {
                    ...specimen,
                    collaborators: specimen.collaborators.map((c: any) =>
                        c.id === userId
                            ? {
                                  ...c,
                                  pivot: {
                                      ...c.pivot,
                                      macroscopy_access: macro,
                                      microscopy_access: micro,
                                  },
                              }
                            : c,
                    ),
                };
            }),
        );

        try {
            const response = await axios.post(
                '/specimens/bulk-action',
                {
                    ids: specimenIds,
                    action: 'assign_collaborator',
                    value: userId.toString(),
                    macroscopy_access: macro,
                    microscopy_access: micro,
                },
                {
                    headers: { Accept: 'application/json' },
                },
            );

            if (response.data.specimens) {
                const updatedMap = new Map(
                    response.data.specimens.map((s: any) => [s.id, s]),
                );
                setLocalSpecimens((prev) =>
                    (prev ?? selectedSpecimens).map((s) => {
                        const updated = updatedMap.get(s.id) as any;

                        return updated
                            ? {
                                  ...s,
                                  users: updated.users,
                                  collaborators: updated.collaborators,
                              }
                            : s;
                    }),
                );
            }

            hasMutatedRef.current = true;
            toast.success(
                response.data.message ||
                    'Permisos de colaborador actualizados en lote',
            );
        } catch (error: any) {
            // Revert optimistic update
            setLocalSpecimens((prev) =>
                (prev ?? selectedSpecimens).map((specimen) => {
                    if (
                        !specimen.collaborators?.some(
                            (c: any) => c.id === userId,
                        )
                    ) {
                        return specimen;
                    }

                    return {
                        ...specimen,
                        collaborators: specimen.collaborators.map((c: any) =>
                            c.id === userId
                                ? {
                                      ...c,
                                      pivot: {
                                          ...c.pivot,
                                          macroscopy_access: currentMacro,
                                          microscopy_access: currentMicro,
                                      },
                                  }
                                : c,
                        ),
                    };
                }),
            );
            const message =
                error.response?.data?.message ||
                'Error al actualizar permisos en lote';
            toast.error(message);
        }
    };

    const handleUnassignCollaborator = async (userId: number) => {
        if (specimenIds.length === 0) {
            return;
        }

        try {
            const response = await axios.post(
                '/specimens/bulk-action',
                {
                    ids: specimenIds,
                    action: 'unassign_collaborator',
                    value: userId,
                },
                {
                    headers: { Accept: 'application/json' },
                },
            );

            if (response.data.specimens) {
                const updatedMap = new Map(
                    response.data.specimens.map((s: any) => [s.id, s]),
                );
                setLocalSpecimens((prev) =>
                    (prev ?? selectedSpecimens).map((s) => {
                        const updated = updatedMap.get(s.id) as any;

                        return updated
                            ? {
                                  ...s,
                                  users: updated.users,
                                  collaborators: updated.collaborators,
                              }
                            : s;
                    }),
                );
            }

            hasMutatedRef.current = true;
            toast.success(
                response.data.message ||
                    'Colaborador desasignado en lote correctamente',
            );
        } catch (error: any) {
            const message =
                error.response?.data?.message ||
                'Error al desasignar colaborador en lote';
            toast.error(message);
        }
    };

    const handleOpenChange = (newOpen: boolean) => {
        if (!newOpen) {
            setLocalSpecimens(null);

            if (hasMutatedRef.current) {
                hasMutatedRef.current = false;

                if (onSuccess) {
                    onSuccess();
                }

                router.reload({
                    only: ['assignments', 'priorities', 'specimens'],
                });
            }
        }

        onOpenChange(newOpen);
    };

    return (
        <Sheet open={open} onOpenChange={handleOpenChange}>
            <SheetContent className="w-full overflow-y-auto sm:max-w-[90vw] md:max-w-[650px] lg:max-w-[750px]">
                {/* Header */}
                <div className="border-b pr-12 pb-4">
                    <HeadingSheet
                        title="Asignar Colaboradores en Lote"
                        description="Asigne o desasigne colaboradores en lote para las muestras seleccionadas."
                    />
                </div>

                {isLoading &&
                !formData &&
                usersList.length === 0 &&
                pathologists.length === 0 ? (
                    <SpecimenBulkPathologistSkeleton />
                ) : (
                    <div className="mt-4 flex h-full flex-col gap-6 px-5 pr-2 pb-8">
                        {/* Selected Specimens Summary */}
                        <div className="space-y-4 rounded-lg border border-border/80 bg-muted/30 p-5 shadow-sm">
                            <h3 className="flex items-center gap-2 text-sm font-semibold tracking-wider text-primary uppercase">
                                <Microscope className="h-4 w-4 text-primary" />{' '}
                                Muestras Seleccionadas (
                                {currentSpecimens.length})
                            </h3>
                            <Separator className="opacity-60" />

                            <div className="flex flex-wrap gap-2 py-1">
                                {displayedSpecimens.map((specimen) => (
                                    <div
                                        key={specimen.id}
                                        title={`${specimen.customer_relation?.name || 'Paciente N/A'} - ${specimen.type?.name || 'N/A'}`}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary shadow-sm transition-colors hover:bg-primary/10"
                                    >
                                        <span className="font-mono font-bold">
                                            {specimen.sequence_code ||
                                                `#${specimen.id}`}
                                        </span>
                                        <span className="max-w-[100px] truncate border-l pl-1.5 text-[10px] text-muted-foreground">
                                            {specimen.customer_relation?.name ||
                                                'Paciente N/A'}
                                        </span>
                                    </div>
                                ))}

                                {currentSpecimens.length >
                                    displayedSpecimens.length && (
                                    <Popover>
                                        <PopoverTrigger asChild>
                                            <button
                                                type="button"
                                                className="inline-flex cursor-pointer items-center rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary shadow-sm transition-all hover:bg-primary/20 focus:outline-none"
                                            >
                                                +
                                                {currentSpecimens.length -
                                                    displayedSpecimens.length}{' '}
                                                más
                                            </button>
                                        </PopoverTrigger>
                                        <PopoverContent
                                            className="w-80 p-4"
                                            align="start"
                                        >
                                            <div className="space-y-3">
                                                <h4 className="border-b pb-2 text-sm leading-none font-semibold text-foreground">
                                                    Todas las Muestras
                                                    Seleccionadas (
                                                    {currentSpecimens.length})
                                                </h4>
                                                <div className="max-h-[220px] space-y-2 overflow-y-auto pr-1">
                                                    {currentSpecimens.map(
                                                        (specimen) => (
                                                            <div
                                                                key={
                                                                    specimen.id
                                                                }
                                                                className="flex items-center justify-between border-b border-border/40 pb-1.5 text-xs last:border-0 last:pb-0"
                                                            >
                                                                <span className="rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono font-bold text-primary">
                                                                    {specimen.sequence_code ||
                                                                        `#${specimen.id}`}
                                                                </span>
                                                                <span
                                                                    className="max-w-[150px] truncate font-medium text-foreground"
                                                                    title={
                                                                        specimen
                                                                            .customer_relation
                                                                            ?.name
                                                                    }
                                                                >
                                                                    {specimen
                                                                        .customer_relation
                                                                        ?.name ||
                                                                        'Paciente N/A'}
                                                                </span>
                                                            </div>
                                                        ),
                                                    )}
                                                </div>
                                            </div>
                                        </PopoverContent>
                                    </Popover>
                                )}
                            </div>
                        </div>

                        {/* Adder Dropdown */}
                        <div className="space-y-3.5 rounded-lg border border-border/60 bg-muted/20 p-4 shadow-sm">
                            <label className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                                <UserPlus className="h-4 w-4 text-primary" />{' '}
                                Asignar Nuevo Colaborador
                            </label>
                            {availableCollaborators.length > 0 ? (
                                <div className="flex flex-col gap-4">
                                    <Select
                                        value={selectedCollaboratorId}
                                        onValueChange={
                                            setSelectedCollaboratorId
                                        }
                                    >
                                        <SelectTrigger className="h-11 w-full bg-background">
                                            <SelectValue placeholder="Seleccione un colaborador para agregar a las muestras..." />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {availableCollaborators.map((p) => (
                                                <SelectItem
                                                    key={p.id}
                                                    value={p.id.toString()}
                                                >
                                                    {p.name} ({p.email})
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>

                                    <div className="flex flex-wrap items-center justify-between gap-4">
                                        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                                            <div className="flex items-center space-x-2">
                                                <Switch
                                                    id="new-collab-macro-access"
                                                    checked={
                                                        collabMacroscopyAccess
                                                    }
                                                    onCheckedChange={
                                                        setCollabMacroscopyAccess
                                                    }
                                                />
                                                <label
                                                    htmlFor="new-collab-macro-access"
                                                    className="cursor-pointer text-sm leading-none font-medium text-muted-foreground transition-colors hover:text-foreground"
                                                >
                                                    Acceso a Macroscopía
                                                </label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <Switch
                                                    id="new-collab-micro-access"
                                                    checked={
                                                        collabMicroscopyAccess
                                                    }
                                                    onCheckedChange={
                                                        setCollabMicroscopyAccess
                                                    }
                                                />
                                                <label
                                                    htmlFor="new-collab-micro-access"
                                                    className="cursor-pointer text-sm leading-none font-medium text-muted-foreground transition-colors hover:text-foreground"
                                                >
                                                    Acceso a Microscopía
                                                </label>
                                            </div>
                                        </div>

                                        <Button
                                            type="button"
                                            onClick={handleAssignClick}
                                            disabled={
                                                !selectedCollaboratorId ||
                                                isAssigning
                                            }
                                            className="h-10 px-5 font-semibold"
                                        >
                                            {isAssigning
                                                ? 'Asignando...'
                                                : 'Asignar'}
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <div className="rounded-md border border-dashed bg-muted/40 p-3.5 text-center text-xs text-muted-foreground">
                                    Todos los colaboradores disponibles ya están
                                    asignados a todas las muestras
                                    seleccionadas.
                                </div>
                            )}
                        </div>

                        {/* Assigned Collaborators List Table */}
                        <div className="flex min-h-0 flex-1 flex-col space-y-2.5">
                            <label className="text-sm font-semibold text-foreground">
                                Colaboradores Asignados (a una o más de las
                                muestras seleccionadas)
                            </label>
                            <div className="max-h-[300px] w-full overflow-y-auto rounded-lg border border-border/80 bg-card shadow-sm">
                                {assignedCollaborators.length > 0 ? (
                                    <div className="w-full overflow-x-auto">
                                        <table className="w-full border-collapse text-left text-sm">
                                            <thead className="sticky top-0 z-10 border-b bg-muted/95 backdrop-blur-sm">
                                                <tr className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                                                    <th className="p-3.5">
                                                        Colaborador y accesos
                                                    </th>
                                                    <th className="p-3.5 text-center">
                                                        Asignaciones
                                                    </th>
                                                    <th className="w-20 p-3.5 text-right">
                                                        Acciones
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-border/60">
                                                {assignedCollaborators.map(
                                                    (user: any) => {
                                                        const assignedSpecimens =
                                                            currentSpecimens.filter(
                                                                (specimen) =>
                                                                    specimen.collaborators?.some(
                                                                        (
                                                                            c: any,
                                                                        ) =>
                                                                            c.id ===
                                                                            user.id,
                                                                    ),
                                                            );
                                                        const assignedCount =
                                                            assignedSpecimens.length;

                                                        const isMacroChecked =
                                                            assignedSpecimens.every(
                                                                (specimen) => {
                                                                    const c =
                                                                        specimen.collaborators?.find(
                                                                            (
                                                                                collab: any,
                                                                            ) =>
                                                                                collab.id ===
                                                                                user.id,
                                                                        );

                                                                    return c
                                                                        ?.pivot
                                                                        ?.macroscopy_access
                                                                        ? Boolean(
                                                                              c
                                                                                  .pivot
                                                                                  .macroscopy_access,
                                                                          )
                                                                        : false;
                                                                },
                                                            );

                                                        const isMicroChecked =
                                                            assignedSpecimens.every(
                                                                (specimen) => {
                                                                    const c =
                                                                        specimen.collaborators?.find(
                                                                            (
                                                                                collab: any,
                                                                            ) =>
                                                                                collab.id ===
                                                                                user.id,
                                                                        );

                                                                    return c
                                                                        ?.pivot
                                                                        ?.microscopy_access
                                                                        ? Boolean(
                                                                              c
                                                                                  .pivot
                                                                                  .microscopy_access,
                                                                          )
                                                                        : false;
                                                                },
                                                            );

                                                        return (
                                                            <tr
                                                                key={user.id}
                                                                className="transition-colors hover:bg-muted/20"
                                                            >
                                                                <td className="p-3.5 text-left">
                                                                    <div className="flex flex-col items-start gap-2.5">
                                                                        <div className="flex items-center gap-3">
                                                                            <div className="flex flex-col">
                                                                                <span className="text-sm leading-tight font-semibold text-foreground">
                                                                                    {
                                                                                        user.name
                                                                                    }
                                                                                </span>
                                                                                <span className="text-xs font-normal text-muted-foreground">
                                                                                    {
                                                                                        user.email
                                                                                    }
                                                                                </span>
                                                                            </div>
                                                                        </div>
                                                                        <div className="flex flex-nowrap items-start gap-3">
                                                                            <div className="flex items-center gap-2 rounded-full border border-border/80 bg-muted/30 px-2.5 py-1 text-[11px] transition-colors hover:bg-muted/50">
                                                                                <span className="font-medium text-muted-foreground">
                                                                                    Macroscopía
                                                                                </span>
                                                                                <Switch
                                                                                    checked={
                                                                                        isMacroChecked
                                                                                    }
                                                                                    onCheckedChange={(
                                                                                        checked,
                                                                                    ) =>
                                                                                        handleToggleCollaboratorAccess(
                                                                                            user.id,
                                                                                            'macroscopy',
                                                                                            checked,
                                                                                        )
                                                                                    }
                                                                                    title="Alternar acceso a macroscopía en lote"
                                                                                    className="scale-90"
                                                                                />
                                                                            </div>
                                                                            <div className="flex items-center gap-2 rounded-full border border-border/80 bg-muted/30 px-2.5 py-1 text-[11px] transition-colors hover:bg-muted/50">
                                                                                <span className="font-medium text-muted-foreground">
                                                                                    Microscopía
                                                                                </span>
                                                                                <Switch
                                                                                    checked={
                                                                                        isMicroChecked
                                                                                    }
                                                                                    onCheckedChange={(
                                                                                        checked,
                                                                                    ) =>
                                                                                        handleToggleCollaboratorAccess(
                                                                                            user.id,
                                                                                            'microscopy',
                                                                                            checked,
                                                                                        )
                                                                                    }
                                                                                    title="Alternar acceso a microscopía en lote"
                                                                                    className="scale-90"
                                                                                />
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                </td>
                                                                <td className="p-3.5 text-center font-medium">
                                                                    <div className="flex flex-col items-center gap-1.5">
                                                                        <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                                                                            {
                                                                                assignedCount
                                                                            }{' '}
                                                                            /{' '}
                                                                            {
                                                                                currentSpecimens.length
                                                                            }
                                                                        </span>
                                                                        <div className="flex max-w-[280px] flex-wrap justify-center gap-1">
                                                                            {(assignedCount <=
                                                                            4
                                                                                ? assignedSpecimens
                                                                                : assignedSpecimens.slice(
                                                                                      0,
                                                                                      3,
                                                                                  )
                                                                            ).map(
                                                                                (
                                                                                    specimen,
                                                                                ) => (
                                                                                    <div
                                                                                        key={
                                                                                            specimen.id
                                                                                        }
                                                                                        title={`${specimen.customer_relation?.name || 'Paciente N/A'} - ${specimen.type?.name || 'N/A'}`}
                                                                                        className="inline-flex items-center gap-1 rounded-full border border-primary/20 bg-primary/5 px-2 py-0.5 text-[10px] font-medium text-primary transition-colors hover:bg-primary/10"
                                                                                    >
                                                                                        <span className="font-mono font-bold">
                                                                                            {specimen.sequence_code ||
                                                                                                `#${specimen.id}`}
                                                                                        </span>
                                                                                    </div>
                                                                                ),
                                                                            )}
                                                                            {assignedCount >
                                                                                4 && (
                                                                                <Popover>
                                                                                    <PopoverTrigger
                                                                                        asChild
                                                                                    >
                                                                                        <button
                                                                                            type="button"
                                                                                            className="inline-flex cursor-pointer items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary shadow-sm transition-all hover:bg-primary/20 focus:outline-none"
                                                                                        >
                                                                                            +
                                                                                            {assignedCount -
                                                                                                3}{' '}
                                                                                            más
                                                                                        </button>
                                                                                    </PopoverTrigger>
                                                                                    <PopoverContent
                                                                                        className="w-80 p-4"
                                                                                        align="center"
                                                                                    >
                                                                                        <div className="space-y-3">
                                                                                            <h4 className="border-b pb-2 text-sm leading-none font-semibold text-foreground">
                                                                                                Muestras
                                                                                                Asignadas
                                                                                                a{' '}
                                                                                                {
                                                                                                    user.name
                                                                                                }{' '}
                                                                                                (
                                                                                                {
                                                                                                    assignedCount
                                                                                                }

                                                                                                )
                                                                                            </h4>
                                                                                            <div className="max-h-[220px] space-y-2 overflow-y-auto pr-1">
                                                                                                {assignedSpecimens.map(
                                                                                                    (
                                                                                                        specimen,
                                                                                                    ) => (
                                                                                                        <div
                                                                                                            key={
                                                                                                                specimen.id
                                                                                                            }
                                                                                                            className="flex items-center justify-between border-b border-border/40 pb-1.5 text-xs last:border-0 last:pb-0"
                                                                                                        >
                                                                                                            <span className="rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 font-mono font-bold text-primary">
                                                                                                                {specimen.sequence_code ||
                                                                                                                    `#${specimen.id}`}
                                                                                                            </span>
                                                                                                            <span
                                                                                                                className="max-w-[150px] truncate font-medium text-foreground"
                                                                                                                title={
                                                                                                                    specimen
                                                                                                                        .customer_relation
                                                                                                                        ?.name
                                                                                                                }
                                                                                                            >
                                                                                                                {specimen
                                                                                                                    .customer_relation
                                                                                                                    ?.name ||
                                                                                                                    'Paciente N/A'}
                                                                                                            </span>
                                                                                                        </div>
                                                                                                    ),
                                                                                                )}
                                                                                            </div>
                                                                                        </div>
                                                                                    </PopoverContent>
                                                                                </Popover>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </td>
                                                                <td className="p-3.5 text-right">
                                                                    <Button
                                                                        type="button"
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        className="h-8 w-8 text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive"
                                                                        onClick={() =>
                                                                            handleUnassignCollaborator(
                                                                                user.id,
                                                                            )
                                                                        }
                                                                        title="Eliminar asignación en todas las seleccionadas"
                                                                    >
                                                                        <Trash2 className="h-4 w-4" />
                                                                    </Button>
                                                                </td>
                                                            </tr>
                                                        );
                                                    },
                                                )}
                                            </tbody>
                                        </table>
                                    </div>
                                ) : (
                                    <div className="flex h-full flex-col items-center justify-center space-y-2 px-4 py-12 text-center">
                                        <div className="rounded-full bg-muted/60 p-3">
                                            <User className="h-6 w-6 text-muted-foreground" />
                                        </div>
                                        <h4 className="text-sm font-semibold text-foreground">
                                            Sin colaboradores asignados
                                        </h4>
                                        <p className="max-w-xs text-xs text-muted-foreground">
                                            Ninguna de las muestras
                                            seleccionadas tiene colaboradores
                                            asignados. Utilice el selector de
                                            arriba para añadir uno.
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Footer Close Button */}
                        <div className="flex justify-end border-t pt-4">
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={() => handleOpenChange(false)}
                                className="h-10 px-6 font-medium"
                            >
                                Cerrar
                            </Button>
                        </div>
                    </div>
                )}
            </SheetContent>

            <AlertDialog
                open={isConfirmDialogOpen}
                onOpenChange={setIsConfirmDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            ¿Confirmar asignación en lote?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            ¿Está seguro de que desea asignar al colaborador{' '}
                            <span className="font-semibold text-foreground">
                                {selectedCollaboratorName}
                            </span>{' '}
                            a las{' '}
                            <span className="font-semibold text-foreground">
                                {specimenIds.length}
                            </span>{' '}
                            muestras seleccionadas?
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setIsConfirmDialogOpen(false);
                                handleAssignCollaborator(
                                    selectedCollaboratorId,
                                );
                            }}
                        >
                            Confirmar y Asignar
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Sheet>
    );
}
