import {
    createContext,
    useCallback,
    useContext,
    useMemo,
    type ReactNode,
    type SetStateAction,
} from 'react';
import { useLatest } from './useLatest';
import type { Call } from '../model/Work';
import type { CallOutcome } from '../fitting/fit';

/**
 * What the editor has selected: calls, and the MPM elements they wrote.
 *
 * Each element answers to one call ({@link ownersOf}), so selecting a call lights its elements
 * and clicking an element selects its call.
 */
interface CallSelectionValue {
    /** The calls of the chain, in the order the file records them. */
    calls: readonly Call[];
    activeCallIds: Set<string>;
    /** The `xml:id`s that answer to the selected calls, which a desk highlights. */
    activeElements: string[];
    /** The `xml:id`s of the recorded notes and presses the selected calls were fitted to. */
    activeEvidence: ReadonlySet<string>;
    setActiveCallIds: (ids: SetStateAction<Set<string>>) => void;
    toggleActiveCall: (id: string) => void;
    /**
     * A click on a call: it becomes the selection, or is let go where it alone was selected; with
     * `additive` (a modifier held), it is added to the selection or dropped from it.
     */
    selectCall: (id: string, additive: boolean) => void;
    /** Selects the call answerable for this MPM element. */
    setActiveElement: (elementId: string) => void;
    /** The call answerable for this element, without selecting it. */
    callForElement: (elementId: string) => string | undefined;
    removeCall: (id: string) => void;
    removeActiveCalls: () => void;
    /** Opens the desk that made a call, on the call's scope, and selects it. */
    focusCall: (id: string) => void;
}

const CallSelectionContext = createContext<CallSelectionValue | null>(null);

/**
 * Which call each element answers to, where several calls wrote or changed it.
 *
 * A call that names a place outranks a placeless one (a pass or a default). Among placed calls,
 * one that leads with the element outranks one that lists it, and then the later wins; among
 * placeless calls, the first wins.
 */
const ownersOf = (outcomes: readonly CallOutcome[]): ReadonlyMap<string, string> => {
    const claims = (
        by: readonly CallOutcome[],
        pick: (elements: readonly string[]) => readonly string[],
    ) => by.flatMap((outcome) => pick(outcome.elements).map((id) => [id, outcome.id] as const));
    const placed = outcomes.filter((outcome) => outcome.range !== null);
    const placeless = outcomes.filter((outcome) => outcome.range === null).reverse();
    const all = (elements: readonly string[]) => elements;
    const lead = (elements: readonly string[]) => elements.slice(0, 1);

    return new Map([...claims(placeless, all), ...claims(placed, all), ...claims(placed, lead)]);
};

export const useCallSelection = (): CallSelectionValue => {
    const context = useContext(CallSelectionContext);
    if (!context) throw new Error('useCallSelection must be used within a CallSelectionProvider');
    return context;
};

interface CallSelectionProviderProps {
    children: ReactNode;
    calls: readonly Call[];
    /** Per call, what it wrote and where, from the last fit. */
    outcomes: readonly CallOutcome[];
    activeCallIds: Set<string>;
    setActiveCallIds: (ids: SetStateAction<Set<string>>) => void;
    onRemoveCalls: (ids: readonly string[]) => void;
    focusCall: (id: string) => void;
}

export const CallSelectionProvider = ({
    children,
    calls,
    outcomes,
    activeCallIds,
    setActiveCallIds,
    onRemoveCalls,
    focusCall,
}: CallSelectionProviderProps) => {
    const callsRef = useLatest(calls);
    const activeRef = useLatest(activeCallIds);
    const removeRef = useLatest(onRemoveCalls);

    const owners = useMemo(() => ownersOf(outcomes), [outcomes]);
    const ownersRef = useLatest(owners);

    const activeElements = useMemo(() => {
        if (activeCallIds.size === 0) return [];
        return [...owners].filter(([, owner]) => activeCallIds.has(owner)).map(([id]) => id);
    }, [activeCallIds, owners]);
    const activeElementsRef = useLatest(activeElements);

    const evidenceById = useMemo(
        () => new Map(outcomes.map((outcome) => [outcome.id, outcome.evidence])),
        [outcomes],
    );
    const activeEvidence = useMemo(() => {
        const ids = new Set<string>();
        for (const call of activeCallIds)
            for (const id of evidenceById.get(call) ?? []) ids.add(id);
        return ids as ReadonlySet<string>;
    }, [activeCallIds, evidenceById]);
    const activeEvidenceRef = useLatest(activeEvidence);

    const toggleActiveCall = useCallback(
        (id: string) => {
            const next = new Set(activeRef.current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            setActiveCallIds(next);
        },
        [activeRef, setActiveCallIds],
    );

    const selectCall = useCallback(
        (id: string, additive: boolean) => {
            const active = activeRef.current;
            if (additive) toggleActiveCall(id);
            else setActiveCallIds(active.size === 1 && active.has(id) ? new Set() : new Set([id]));
        },
        [activeRef, setActiveCallIds, toggleActiveCall],
    );

    const setActiveElement = useCallback(
        (elementId: string) => {
            const owner = ownersRef.current.get(elementId);
            if (owner !== undefined) setActiveCallIds(new Set([owner]));
        },
        [ownersRef, setActiveCallIds],
    );

    const callForElement = useCallback(
        (elementId: string) => ownersRef.current.get(elementId),
        [ownersRef],
    );

    const removeCall = useCallback(
        (id: string) => {
            removeRef.current([id]);
            if (activeRef.current.has(id)) {
                const next = new Set(activeRef.current);
                next.delete(id);
                setActiveCallIds(next);
            }
        },
        [removeRef, activeRef, setActiveCallIds],
    );

    const removeActiveCalls = useCallback(() => {
        if (activeRef.current.size === 0) return;
        removeRef.current([...activeRef.current]);
        setActiveCallIds(new Set());
    }, [removeRef, activeRef, setActiveCallIds]);

    // Getters, so that a chain edit does not re-render consumers; only `activeCallIds` does.
    const value = useMemo<CallSelectionValue>(
        () => ({
            get calls() {
                return callsRef.current;
            },
            get activeElements() {
                return activeElementsRef.current;
            },
            get activeEvidence() {
                return activeEvidenceRef.current;
            },
            activeCallIds,
            setActiveCallIds,
            toggleActiveCall,
            selectCall,
            setActiveElement,
            callForElement,
            removeCall,
            removeActiveCalls,
            focusCall,
        }),
        [
            callsRef,
            activeElementsRef,
            activeEvidenceRef,
            activeCallIds,
            setActiveCallIds,
            toggleActiveCall,
            selectCall,
            setActiveElement,
            callForElement,
            removeCall,
            removeActiveCalls,
            focusCall,
        ],
    );

    return <CallSelectionContext value={value}>{children}</CallSelectionContext>;
};
