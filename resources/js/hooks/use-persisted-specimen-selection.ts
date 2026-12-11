import { useCallback, useEffect, useState } from 'react';
import type { Priority, Specimen } from '@/pages/specimens/index';

export interface PersistedSelectedSpecimen {
    id: number;
    sequence_code?: string;
    status: string;
    customer_relation?: { id?: number; name: string } | null;
    type?: { id?: number; name: string } | null;
    users?: Array<{
        id: number;
        name?: string;
        pivot?: {
            macroscopy_access?: boolean;
            microscopy_access?: boolean;
        };
    }>;
    collaborators?: Array<{
        id: number;
        name?: string;
        pivot?: {
            macroscopy_access?: boolean;
            microscopy_access?: boolean;
        };
    }>;
}

interface StoredSelectionState {
    isSelectionMode: boolean;
    specimens: PersistedSelectedSpecimen[];
}

const STORAGE_PREFIX = 'patolab_specimens_selection_v1_user_';

export function toPersistedSpecimenSnapshot(
    specimen: Specimen | PersistedSelectedSpecimen,
): PersistedSelectedSpecimen {
    return {
        id: Number(specimen.id),
        sequence_code: specimen.sequence_code || undefined,
        status: specimen.status || 'received',
        customer_relation: specimen.customer_relation
            ? {
                  id: specimen.customer_relation.id,
                  name: specimen.customer_relation.name || 'Paciente N/A',
              }
            : null,
        type: specimen.type
            ? {
                  id: specimen.type.id,
                  name: specimen.type.name || 'N/A',
              }
            : null,
        users: Array.isArray(specimen.users)
            ? specimen.users.map((u: any) => ({
                  id: Number(u.id),
                  name: u.name,
                  pivot: u.pivot
                      ? {
                            macroscopy_access: Boolean(
                                u.pivot.macroscopy_access,
                            ),
                            microscopy_access: Boolean(
                                u.pivot.microscopy_access,
                            ),
                        }
                      : undefined,
              }))
            : [],
        collaborators: Array.isArray(specimen.collaborators)
            ? specimen.collaborators.map((c: any) => ({
                  id: Number(c.id),
                  name: c.name,
                  pivot: c.pivot
                      ? {
                            macroscopy_access: Boolean(
                                c.pivot.macroscopy_access,
                            ),
                            microscopy_access: Boolean(
                                c.pivot.microscopy_access,
                            ),
                        }
                      : undefined,
              }))
            : [],
    };
}

function readStoredSelection(storageKey: string): StoredSelectionState {
    if (typeof window === 'undefined') {
        return { isSelectionMode: false, specimens: [] };
    }

    try {
        const raw = window.localStorage.getItem(storageKey);

        if (!raw) {
            return { isSelectionMode: false, specimens: [] };
        }

        const parsed = JSON.parse(raw);

        if (!parsed || typeof parsed !== 'object') {
            return { isSelectionMode: false, specimens: [] };
        }

        const seen = new Set<number>();
        const validSpecimens: PersistedSelectedSpecimen[] = Array.isArray(
            parsed.specimens,
        )
            ? parsed.specimens
                  .filter(
                      (item: any) =>
                          item &&
                          typeof item === 'object' &&
                          typeof item.id === 'number' &&
                          Number.isFinite(item.id) &&
                          !seen.has(item.id) &&
                          (seen.add(item.id), true),
                  )
                  .map((item: PersistedSelectedSpecimen) =>
                      toPersistedSpecimenSnapshot(item),
                  )
            : [];

        return {
            isSelectionMode:
                Boolean(parsed.isSelectionMode) || validSpecimens.length > 0,
            specimens: validSpecimens,
        };
    } catch {
        return { isSelectionMode: false, specimens: [] };
    }
}

function writeStoredSelection(
    storageKey: string,
    state: StoredSelectionState,
): void {
    if (typeof window === 'undefined') {
        return;
    }

    try {
        if (!state.isSelectionMode && state.specimens.length === 0) {
            window.localStorage.removeItem(storageKey);

            return;
        }

        window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
        // Ignore storage quota or private-mode errors gracefully
    }
}

export function usePersistedSpecimenSelection(
    userId: number | string | null | undefined,
    priorities: Priority[],
) {
    const storageKey = `${STORAGE_PREFIX}${userId ?? 'guest'}`;

    const [state, setState] = useState<StoredSelectionState>(() =>
        readStoredSelection(storageKey),
    );

    const liveSpecimenById = new Map<number, Specimen>();

    for (const priority of priorities) {
        for (const specimen of priority.specimens || []) {
            if (!liveSpecimenById.has(specimen.id)) {
                liveSpecimenById.set(specimen.id, specimen);
            }
        }
    }

    // Prefer freshest live Specimen from current board when visible; fall back to localStorage snapshot
    const selectedSpecimens: Array<Specimen | PersistedSelectedSpecimen> =
        state.specimens.map(
            (persisted) => liveSpecimenById.get(persisted.id) ?? persisted,
        );

    const selectedIds: number[] = state.specimens.map((s) => s.id);

    const visibleSelectedCount = state.specimens.filter((s) =>
        liveSpecimenById.has(s.id),
    ).length;
    const offScreenSelectedCount =
        state.specimens.length - visibleSelectedCount;

    // Keep localStorage snapshots fresh whenever currently visible selected specimens receive updates
    useEffect(() => {
        if (!state.isSelectionMode && state.specimens.length === 0) {
            return;
        }

        const refreshed = state.specimens.map((persisted) => {
            const live = liveSpecimenById.get(persisted.id);

            return live ? toPersistedSpecimenSnapshot(live) : persisted;
        });

        writeStoredSelection(storageKey, {
            isSelectionMode: state.isSelectionMode,
            specimens: refreshed,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storageKey, state, priorities]);

    // Sync selection across browser tabs for the same user
    useEffect(() => {
        if (typeof window === 'undefined') {
            return;
        }

        const handleStorage = (event: StorageEvent) => {
            if (event.key === storageKey) {
                setState(readStoredSelection(storageKey));
            }
        };

        window.addEventListener('storage', handleStorage);

        return () => {
            window.removeEventListener('storage', handleStorage);
        };
    }, [storageKey]);

    const setSelectionMode = useCallback(
        (enabled: boolean) => {
            setState((prev) => {
                const next: StoredSelectionState = enabled
                    ? { isSelectionMode: true, specimens: prev.specimens }
                    : { isSelectionMode: false, specimens: [] };
                writeStoredSelection(storageKey, next);

                return next;
            });
        },
        [storageKey],
    );

    const toggleSelectionMode = useCallback(() => {
        setState((prev) => {
            const nextEnabled = !prev.isSelectionMode;
            const next: StoredSelectionState = nextEnabled
                ? { isSelectionMode: true, specimens: prev.specimens }
                : { isSelectionMode: false, specimens: [] };
            writeStoredSelection(storageKey, next);

            return next;
        });
    }, [storageKey]);

    const toggleSpecimen = useCallback(
        (id: number, explicitSpecimen?: Specimen | null) => {
            setState((prev) => {
                const exists = prev.specimens.some((s) => s.id === id);

                if (exists) {
                    const next: StoredSelectionState = {
                        ...prev,
                        specimens: prev.specimens.filter((s) => s.id !== id),
                    };
                    writeStoredSelection(storageKey, next);

                    return next;
                }

                const resolved = explicitSpecimen ?? liveSpecimenById.get(id);

                if (!resolved) {
                    return prev;
                }

                const next: StoredSelectionState = {
                    isSelectionMode: true,
                    specimens: [
                        ...prev.specimens,
                        toPersistedSpecimenSnapshot(resolved),
                    ],
                };
                writeStoredSelection(storageKey, next);

                return next;
            });
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [storageKey, priorities],
    );

    const removeSelectedSpecimen = useCallback(
        (id: number) => {
            setState((prev) => {
                const next: StoredSelectionState = {
                    ...prev,
                    specimens: prev.specimens.filter((s) => s.id !== id),
                };
                writeStoredSelection(storageKey, next);

                return next;
            });
        },
        [storageKey],
    );

    const toggleSelectVisible = useCallback(
        (visibleSpecimens: Specimen[]) => {
            if (visibleSpecimens.length === 0) {
                return;
            }

            const visibleIdSet = new Set(visibleSpecimens.map((s) => s.id));

            setState((prev) => {
                const selectedIdSet = new Set(prev.specimens.map((s) => s.id));
                const allVisibleAlreadySelected = visibleSpecimens.every((s) =>
                    selectedIdSet.has(s.id),
                );

                let nextSpecimens: PersistedSelectedSpecimen[];

                if (allVisibleAlreadySelected) {
                    nextSpecimens = prev.specimens.filter(
                        (s) => !visibleIdSet.has(s.id),
                    );
                } else {
                    const toAdd = visibleSpecimens
                        .filter((s) => !selectedIdSet.has(s.id))
                        .map((s) => toPersistedSpecimenSnapshot(s));
                    nextSpecimens = [...prev.specimens, ...toAdd];
                }

                const next: StoredSelectionState = {
                    isSelectionMode: true,
                    specimens: nextSpecimens,
                };
                writeStoredSelection(storageKey, next);

                return next;
            });
        },
        [storageKey],
    );

    const clearSelection = useCallback(
        (exitSelectionMode = false) => {
            setState((prev) => {
                const next: StoredSelectionState = {
                    isSelectionMode: exitSelectionMode
                        ? false
                        : prev.isSelectionMode,
                    specimens: [],
                };
                writeStoredSelection(storageKey, next);

                return next;
            });
        },
        [storageKey],
    );

    return {
        isSelectionMode: state.isSelectionMode,
        selectedIds,
        selectedSpecimens,
        visibleSelectedCount,
        offScreenSelectedCount,
        setSelectionMode,
        toggleSelectionMode,
        toggleSpecimen,
        removeSelectedSpecimen,
        toggleSelectVisible,
        clearSelection,
    };
}
