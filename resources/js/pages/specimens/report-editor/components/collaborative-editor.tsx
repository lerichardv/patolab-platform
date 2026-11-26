import type { HocuspocusProvider } from '@hocuspocus/provider';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import { TableKit } from '@tiptap/extension-table';
import { useEditor, EditorContent } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Loader2, Check } from 'lucide-react';
import React, { useEffect, useState, useRef } from 'react';
import { toast } from 'sonner';
import type * as Y from 'yjs';
import { cn } from '@/lib/utils';
import { uploadReportImage } from '../actions';
import { ImageCropperDialog } from '../image-grid-component';
import { isSelectionInTable, removeHyperlinks } from '../utils';
import { EditorRegistryContext } from './editor-registry-context';
import {
    CustomBulletList,
    sharedExtensions,
    handleListAndBlockKeyDown,
} from './tiptap-extensions';

interface CollaborativeEditorProps {
    reportId: number;
    field: string;
    userName: string;
    cursorColor: string;
    initialContent: string;
    onUpdate: (html: string) => void;
    onUsersChange: (users: Array<{ name: string; color: string }>) => void;
    specimenSequenceCode: string;
    doc: Y.Doc | null;
    provider: HocuspocusProvider | null;
    onFocus?: (editor: Editor) => void;
    onBlur?: () => void;
    onEditorReady?: (editor: Editor | null) => void;
}

function CollaborativeEditorInner({
    field,
    userName,
    cursorColor,
    initialContent,
    onUpdate,
    onUsersChange,
    specimenSequenceCode,
    doc,
    provider,
    onFocus,
    onBlur,
    onEditorReady,
}: {
    reportId: number;
    field: string;
    userName: string;
    cursorColor: string;
    initialContent: string;
    onUpdate: (html: string) => void;
    onUsersChange: (users: Array<{ name: string; color: string }>) => void;
    specimenSequenceCode: string;
    doc: Y.Doc;
    provider: HocuspocusProvider;
    onFocus?: (editor: Editor) => void;
    onBlur?: () => void;
    onEditorReady?: (editor: Editor | null) => void;
}) {
    const registry = React.useContext(EditorRegistryContext);

    useEffect(() => {
        provider.awareness?.setLocalStateField('user', {
            name: userName,
            color: cursorColor,
        });
    }, [provider, userName, cursorColor]);

    useEffect(() => {
        const handleAwarenessUpdate = () => {
            const states = provider.awareness?.getStates() || new Map();
            const activeUsers: Array<{ name: string; color: string }> = [];
            states.forEach((state: any) => {
                if (state.user) {
                    activeUsers.push({
                        name: state.user.name,
                        color: state.user.color,
                    });
                }
            });
            onUsersChange(activeUsers);
        };
        provider.awareness?.on('update', handleAwarenessUpdate);
        handleAwarenessUpdate();

        return () => {
            provider.awareness?.off('update', handleAwarenessUpdate);
            onUsersChange([]);
        };
    }, [provider, onUsersChange]);

    const [isSynced, setIsSynced] = useState(provider.isSynced);

    useEffect(() => {
        const handleSynced = () => {
            setIsSynced(provider.isSynced);
        };

        provider.on('synced', handleSynced);

        if (provider.isSynced) {
            setIsSynced(true);
        }

        return () => {
            provider.off('synced', handleSynced);
        };
    }, [provider]);

    const [isFocused, setIsFocused] = useState(false);
    const [characterCount, setCharacterCount] = useState(0);
    const [individualCroppingImage, setIndividualCroppingImage] = useState<{
        src: string;
        pos: number;
    } | null>(null);

    const onFocusRef = useRef(onFocus);
    onFocusRef.current = onFocus;
    const onBlurRef = useRef(onBlur);
    onBlurRef.current = onBlur;
    const onUpdateRef = useRef(onUpdate);
    onUpdateRef.current = onUpdate;
    const initialContentRef = useRef(initialContent);
    initialContentRef.current = initialContent;
    const hasSeededRef = useRef(false);
    const lastEmittedHtmlRef = useRef<string | null>(null);

    const getNormalizedEditorHtml = (currentEditor: Editor | null): string => {
        if (!currentEditor) {
            return '';
        }

        const rawHtml = removeHyperlinks(currentEditor.getHTML());
        const cleanText = rawHtml
            .replace(
                /<\s*p\b[^>]*>(?:\s|&nbsp;|\xc2\xa0|<\s*br\s*\/?>)*<\s*\/p\s*>/gi,
                '',
            )
            .replace(/&nbsp;|\xc2\xa0/gi, ' ')
            .trim();
        const hasMediaOrTable = /<img|<table|<figure/i.test(rawHtml);
        const isEditorEmpty =
            currentEditor.isEmpty ||
            (!hasMediaOrTable && cleanText === '') ||
            rawHtml === '<p></p>' ||
            rawHtml === '';

        return isEditorEmpty ? '' : rawHtml;
    };

    const extensions = React.useMemo(
        () => [
            StarterKit.configure({
                undoRedo: false,
                bulletList: false,
                trailingNode: false,
                underline: false,
            }),
            CustomBulletList,
            TableKit.configure({
                table: { resizable: true },
            }),
            ...sharedExtensions.map((ext) => {
                if (ext.name === 'imageGrid') {
                    return ext.configure({ specimenSequenceCode });
                }

                return ext;
            }),
            Collaboration.configure({ document: doc, field: 'content' }),
            CollaborationCursor.configure({
                provider: provider,
                user: {
                    name: userName,
                    color: cursorColor,
                },
                render: (user) => {
                    const cursor = document.createElement('span');
                    cursor.classList.add('collaboration-cursor__caret');
                    cursor.style.borderColor = user.color || '#3b82f6';

                    const label = document.createElement('div');
                    label.classList.add('collaboration-cursor__label');
                    label.style.backgroundColor = user.color || '#3b82f6';
                    label.style.borderColor = user.color || '#3b82f6';
                    label.textContent = user.name || 'Invitado';

                    cursor.appendChild(label);

                    return cursor;
                },
                selectionRender: (user) => {
                    return {
                        nodeName: 'span',
                        class: 'collaboration-cursor__selection',
                        style: `background-color: ${user.color || '#3b82f6'}25`,
                    };
                },
            }),
        ],
        [doc, provider, userName, cursorColor, specimenSequenceCode],
    );

    const editor = useEditor({
        extensions,
        editable: isSynced,
        editorProps: {
            handleKeyDown: (view, event) => {
                return handleListAndBlockKeyDown(view, event);
            },
        },
        onCreate({ editor }) {
            setCharacterCount(editor.storage.characterCount?.characters() ?? 0);
        },
        onUpdate({ editor }) {
            setCharacterCount(editor.storage.characterCount?.characters() ?? 0);

            if (provider?.isSynced && hasSeededRef.current) {
                setTimeout(() => {
                    const newHtml = getNormalizedEditorHtml(editor);

                    if (lastEmittedHtmlRef.current !== newHtml) {
                        lastEmittedHtmlRef.current = newHtml;
                        onUpdateRef.current?.(newHtml);
                    }
                }, 0);
            }

            const isDictating = editor.extensionManager.extensions.find(
                (ext) => ext.name === 'dictationCursor',
            )?.options.isDictating;

            if (isDictating) {
                setTimeout(() => {
                    editor.commands.focus('end');
                }, 50);
            }
        },
        onFocus({ editor }) {
            setIsFocused(true);
            onFocusRef.current?.(editor);
        },
        onBlur() {
            setIsFocused(false);
            onBlurRef.current?.();
        },
    });

    useEffect(() => {
        if (!editor) {
            return;
        }

        if (!editor.isDestroyed) {
            editor.setEditable(isSynced);
        }

        const updateCharCount = () => {
            setCharacterCount(editor.storage.characterCount?.characters() ?? 0);
        };

        editor.on('update', updateCharCount);
        editor.on('transaction', updateCharCount);

        return () => {
            editor.off('update', updateCharCount);
            editor.off('transaction', updateCharCount);
        };
    }, [editor, isSynced]);

    useEffect(() => {
        if (editor) {
            if (onEditorReady) {
                onEditorReady(editor);
            }

            if (registry) {
                registry.registerEditor(field, editor);
            }

            return () => {
                if (onEditorReady) {
                    onEditorReady(null);
                }

                if (registry) {
                    registry.registerEditor(field, null);
                }
            };
        }
    }, [editor, onEditorReady, registry, field]);

    useEffect(() => {
        if (!editor) {
            return;
        }

        const handleActivity = () => {
            if (
                editor.isFocused ||
                !editor.state.selection.empty ||
                isSelectionInTable(editor)
            ) {
                setIsFocused(true);
                onFocusRef.current?.(editor);
            }
        };

        editor.on('selectionUpdate', handleActivity);
        editor.on('focus', handleActivity);

        const dom = editor.view?.dom;

        if (dom) {
            dom.addEventListener('focusin', handleActivity);
            dom.addEventListener('pointerdown', handleActivity);
            dom.addEventListener('selectstart', handleActivity);
        }

        return () => {
            editor.off('selectionUpdate', handleActivity);
            editor.off('focus', handleActivity);

            if (dom) {
                dom.removeEventListener('focusin', handleActivity);
                dom.removeEventListener('pointerdown', handleActivity);
                dom.removeEventListener('selectstart', handleActivity);
            }
        };
    }, [editor]);

    useEffect(() => {
        if (!editor || !provider) {
            return;
        }

        /**
         * Called once when the Yjs document is fully synced from the server.
         * The server (Hocuspocus) is the single authoritative source for seeding;
         * the client must NOT call setContent here to avoid CRDT double-insertion.
         */
        const handleSynced = () => {
            if (!provider.isSynced) {
                return;
            }

            // Mark as seeded so the transaction handler can start emitting updates.
            hasSeededRef.current = true;

            const currentEditorHtml = getNormalizedEditorHtml(editor);
            const isEditorEmpty = currentEditorHtml === '';

            const init = initialContentRef.current || '';
            const initClean = init
                .replace(/<[^>]*>/g, '')
                .replace(/&nbsp;|\xc2\xa0/gi, ' ')
                .trim();
            const initHasMediaOrTable = /<img|<table/i.test(init);
            const hasInitialContent = initClean !== '' || initHasMediaOrTable;

            // CRITICAL DEFENSE: If the server Yjs document is empty, but initialContent from Laravel
            // database has real content, the server failed to seed (e.g. timeout or missing Yjs state).
            // Recover by seeding the editor with initialContent instead of overwriting with blank!
            if (isEditorEmpty && hasInitialContent) {
                console.warn(
                    `[CollaborativeEditor] Server synced empty doc for "${field}", recovering from initialContent.`,
                );
                editor.commands.setContent(init);
                lastEmittedHtmlRef.current = init;

                return;
            }

            // Emit initial HTML to parent so its state reflects the server content.
            const newHtml = currentEditorHtml;

            if (lastEmittedHtmlRef.current !== newHtml) {
                lastEmittedHtmlRef.current = newHtml;
                onUpdateRef.current?.(newHtml);
            }
        };

        // Listen to transactions to capture both local & remote collaborative edits.
        const handleTransaction = () => {
            if (!provider.isSynced || !hasSeededRef.current) {
                return;
            }

            const newHtml = getNormalizedEditorHtml(editor);

            // Only emit when the HTML actually changed to avoid unnecessary re-renders
            // in the parent (report-editor.tsx) that would create a new initialContent
            // string, remount this effect, and start the ghost-text feedback loop.
            if (lastEmittedHtmlRef.current !== newHtml) {
                lastEmittedHtmlRef.current = newHtml;
                onUpdateRef.current?.(newHtml);
            }
        };

        provider.on('synced', handleSynced);
        editor.on('transaction', handleTransaction);

        // If already synced (e.g. reconnection), handle immediately.
        if (provider.isSynced) {
            handleSynced();
        }

        return () => {
            provider.off('synced', handleSynced);
            editor.off('transaction', handleTransaction);
        };
        // Intentionally omit initialContent and onUpdate — using refs instead
        // so this effect never remounts on content changes.
    }, [editor, provider, field]);

    useEffect(() => {
        if (!editor) {
            return;
        }

        const handleOpenCropper = (e: Event) => {
            const customEvent = e as CustomEvent<{
                src: string;
                pos: number;
                editor: any;
            }>;

            if (customEvent.detail.editor === editor) {
                setIndividualCroppingImage({
                    src: customEvent.detail.src,
                    pos: customEvent.detail.pos,
                });
            }
        };

        document.addEventListener('open-image-cropper', handleOpenCropper);

        return () => {
            document.removeEventListener(
                'open-image-cropper',
                handleOpenCropper,
            );
        };
    }, [editor]);

    const handleCropIndividualImage = async (croppedBlob: Blob) => {
        if (!individualCroppingImage || !editor) {
            return;
        }

        const uploadToast = toast.loading('Guardando imagen recortada...');

        try {
            const data = await uploadReportImage(
                specimenSequenceCode,
                croppedBlob,
                'cropped.jpg',
            );

            if (data.url) {
                const pos = individualCroppingImage.pos;

                // Update the image src and reset width/height attributes atomically
                editor
                    .chain()
                    .focus()
                    .command(({ tr }: any) => {
                        const node = tr.doc.nodeAt(pos);

                        if (node && node.type.name === 'image') {
                            tr.setNodeMarkup(pos, undefined, {
                                ...node.attrs,
                                src: data.url,
                                width: null,
                                height: null,
                            });
                        }

                        return true;
                    })
                    .run();

                toast.dismiss(uploadToast);
                toast.success('Imagen recortada con éxito');
                setIndividualCroppingImage(null);

                return;
            }
        } catch (err) {
            console.error(err);
        }

        toast.dismiss(uploadToast);
        toast.error('Error al guardar la imagen recortada');
    };

    const focusColorClass =
        field === 'diagnosis'
            ? 'border-blue-500 ring-1 ring-blue-500/20 shadow-md'
            : field === 'macroscopy'
              ? 'border-violet-500 ring-1 ring-violet-500/20 shadow-md'
              : field === 'microscopy'
                ? 'border-fuchsia-500 ring-1 ring-fuchsia-500/20 shadow-md'
                : 'border-primary ring-1 ring-primary/20 shadow-md';

    return (
        <div className="space-y-1">
            <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                Editor de texto enriquecido
            </span>
            <div
                id={`editor-container-${field}`}
                onMouseDown={() => {
                    if (editor && isSynced) {
                        onFocusRef.current?.(editor);
                    }
                }}
                className={cn(
                    'relative rounded-lg border bg-card text-card-foreground shadow-xs transition-all duration-200',
                    isFocused ? focusColorClass : 'border-border',
                )}
            >
                {!isSynced && !hasSeededRef.current && initialContent && (
                    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden p-4 text-sm leading-relaxed">
                        <div
                            className="tiptap select-text"
                            dangerouslySetInnerHTML={{ __html: initialContent }}
                        />
                    </div>
                )}
                <EditorContent
                    editor={editor}
                    className="min-h-[160px] p-4 focus:outline-hidden"
                />
            </div>
            <div className="flex items-center justify-between pt-1">
                <span
                    className={cn(
                        'text-[10px] tracking-tight transition-colors',
                        characterCount >= 65535
                            ? 'font-bold text-destructive'
                            : characterCount >= 60000
                              ? 'font-semibold text-amber-600 dark:text-amber-400'
                              : 'font-medium text-muted-foreground',
                    )}
                >
                    {characterCount.toLocaleString()} / 65,535 caracteres
                    {characterCount >= 65535 && ' (Límite alcanzado)'}
                </span>
                {isSynced ? (
                    <span className="flex items-center gap-1 rounded border border-emerald-500/10 bg-emerald-500/5 px-2 py-0.5 text-[9px] font-bold tracking-wider text-emerald-600 uppercase">
                        <Check className="h-3.5 w-3.5" /> Editable colaborativo
                    </span>
                ) : (
                    <span className="flex items-center gap-1.5 rounded border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[9px] font-bold tracking-wider text-amber-600 uppercase">
                        <Loader2 className="h-3 w-3 animate-spin text-amber-600" />{' '}
                        Sincronizando...
                    </span>
                )}
            </div>

            {individualCroppingImage && (
                <ImageCropperDialog
                    src={individualCroppingImage.src}
                    isOpen={individualCroppingImage !== null}
                    onOpenChange={(open) => {
                        if (!open) {
                            setIndividualCroppingImage(null);
                        }
                    }}
                    onCrop={handleCropIndividualImage}
                />
            )}
        </div>
    );
}

export function CollaborativeEditor(props: CollaborativeEditorProps) {
    const [isMounted, setIsMounted] = useState(false);
    useEffect(() => {
        setIsMounted(true);
    }, []);

    if (
        !isMounted ||
        typeof window === 'undefined' ||
        !props.doc ||
        !props.provider
    ) {
        return (
            <div className="space-y-1">
                <span className="block text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                    Editor de texto enriquecido
                </span>
                <div className="relative min-h-[160px] rounded-lg border border-border bg-card p-4 text-card-foreground shadow-xs">
                    {props.initialContent ? (
                        <div
                            className="tiptap text-sm leading-relaxed select-text"
                            dangerouslySetInnerHTML={{
                                __html: props.initialContent,
                            }}
                        />
                    ) : (
                        <div className="flex min-h-[128px] items-center justify-center">
                            <span className="text-xs text-muted-foreground/60">
                                Sin contenido registrado
                            </span>
                        </div>
                    )}
                </div>
                <div className="flex items-center justify-between pt-1">
                    <span className="text-[10px] font-medium text-muted-foreground">
                        {props.initialContent
                            ? props.initialContent
                                  .replace(/<[^>]*>/g, '')
                                  .trim()
                                  .length.toLocaleString()
                            : 0}{' '}
                        / 65,535 caracteres
                    </span>
                    <span className="flex items-center gap-1.5 rounded border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-[9px] font-bold tracking-wider text-amber-600 uppercase">
                        <Loader2 className="h-3 w-3 animate-spin text-amber-600" />{' '}
                        Conectando...
                    </span>
                </div>
            </div>
        );
    }

    return (
        <CollaborativeEditorInner
            {...props}
            doc={props.doc}
            provider={props.provider}
            onEditorReady={props.onEditorReady}
        />
    );
}
export default CollaborativeEditor;
