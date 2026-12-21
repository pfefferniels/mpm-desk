import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import {
    alignmentsOf,
    canRedo as historyCanRedo,
    canUndo as historyCanUndo,
    metadataOf,
    voicesOf,
    type MetadataUpdate,
    type VoicesUpdate,
    type WorkAlignment,
    type WorkHistory,
    type WorkHistoryAction,
    type WorkMetadata,
    type WorkVoices,
} from '../model/workReducer';
import type { Call } from '../model/Work';

/**
 * The document, and the ways it changes, for the desks that need more than the fit.
 *
 * Selection, `addTransformer` and `secondary` are not here. The value changes only when the
 * document does.
 */
interface WorkDocumentValue {
    /** The calls of the chain, in the order the file records them. */
    calls: readonly Call[];
    /** Title and author, read off the chain's own `InsertMetadata` call. */
    metadata: WorkMetadata;
    /** The voice layout, read off the chain's own `ProcessVoices` call. */
    voices: WorkVoices;
    /** What was decided about each take that has been aligned, one entry per `<recording>`. */
    alignments: readonly WorkAlignment[];

    removeCalls: (ids: readonly string[]) => void;
    /** Removes the calls `remove` names and appends `add`, as one undo step (none if unchanged). */
    replaceCalls: (remove: readonly string[], add: readonly Call[]) => void;
    /** Gives a call other options, keeping its id and its place in the chain. */
    editCall: (id: string, options: Call['options']) => void;
    setMetadata: (update: MetadataUpdate) => void;
    setVoices: (update: VoicesUpdate) => void;
    /**
     * Records what was decided about one take, on the `AlignSource` call naming its `@source`;
     * `readings` are the readings just written into the score for it.
     */
    setAlignment: (alignment: WorkAlignment, readings?: readonly string[]) => void;

    undo: () => void;
    redo: () => void;
    canUndo: boolean;
    canRedo: boolean;
}

const WorkDocumentContext = createContext<WorkDocumentValue | null>(null);

export const useWorkDocument = (): WorkDocumentValue => {
    const context = useContext(WorkDocumentContext);
    if (!context) throw new Error('useWorkDocument must be used within a WorkDocumentProvider');
    return context;
};

interface WorkDocumentProviderProps {
    history: WorkHistory;
    dispatch: (action: WorkHistoryAction) => void;
    children: ReactNode;
}

export const WorkDocumentProvider = ({
    history,
    dispatch,
    children,
}: WorkDocumentProviderProps) => {
    const work = history.present;

    const removeCalls = useCallback(
        (ids: readonly string[]) => {
            dispatch({ type: 'remove-calls', ids });
        },
        [dispatch],
    );

    const replaceCalls = useCallback(
        (remove: readonly string[], add: readonly Call[]) => {
            dispatch({ type: 'replace-calls', remove, add });
        },
        [dispatch],
    );

    const editCall = useCallback(
        (id: string, options: Call['options']) => {
            dispatch({ type: 'edit-call', id, options });
        },
        [dispatch],
    );

    // Ids are minted here so the reducer stays pure; used only when the chain has no such call yet.
    const setMetadata = useCallback(
        (update: MetadataUpdate) => {
            dispatch({ type: 'set-metadata', update, newCallId: crypto.randomUUID() });
        },
        [dispatch],
    );

    const setVoices = useCallback(
        (update: VoicesUpdate) => {
            dispatch({ type: 'set-voices', update, newCallId: crypto.randomUUID() });
        },
        [dispatch],
    );

    const setAlignment = useCallback(
        (alignment: WorkAlignment, readings?: readonly string[]) => {
            dispatch({
                type: 'set-alignment',
                alignment,
                ...(readings !== undefined && { readings }),
                newCallId: crypto.randomUUID(),
            });
        },
        [dispatch],
    );

    const undo = useCallback(() => {
        dispatch({ type: 'undo' });
    }, [dispatch]);

    const redo = useCallback(() => {
        dispatch({ type: 'redo' });
    }, [dispatch]);

    const metadata = useMemo(() => metadataOf(work), [work]);
    const voices = useMemo(() => voicesOf(work), [work]);
    const alignments = useMemo(() => alignmentsOf(work), [work]);

    const value = useMemo<WorkDocumentValue>(
        () => ({
            calls: work.provenance,
            metadata,
            voices,
            alignments,
            removeCalls,
            replaceCalls,
            editCall,
            setMetadata,
            setVoices,
            setAlignment,
            undo,
            redo,
            canUndo: historyCanUndo(history),
            canRedo: historyCanRedo(history),
        }),
        [
            work.provenance,
            metadata,
            voices,
            alignments,
            removeCalls,
            replaceCalls,
            editCall,
            setMetadata,
            setVoices,
            setAlignment,
            undo,
            redo,
            history,
        ],
    );

    return <WorkDocumentContext value={value}>{children}</WorkDocumentContext>;
};
