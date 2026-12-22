import { useEffect, useEffectEvent, useState } from 'react';
import type { View } from '../components/ViewHistory';
import { deskAt } from '../desks/DeskSwitch';
import { deskOfCall } from '../desks/transformerAliases';
import { isScope, type Scope } from '../fitting/instructions/index';
import type { Followed } from '../hooks/FollowBack';
import { useLatest } from '../hooks/useLatest';
import { callAddress, callAt, missedAddress, selectionHash } from '../model/callAddress';
import type { Call, WorkFile } from '../model/Work';
import type { Message } from './Notice';

/** The desk the viewer opens on and falls back to. */
export const VIEWER_DESK = 'tempo';

/** The registry key of the desk the viewer follows a note back to. */
export const BASE_TEXT = 'Base Text';

/** Whether `state` is a view `ViewHistory` wrote. */
const isView = (state: unknown): state is View => {
    if (typeof state !== 'object' || state === null) return false;
    const { desk, scope, calls } = state as Partial<Record<keyof View, unknown>>;
    return (
        typeof desk === 'string' &&
        isScope(scope) &&
        Array.isArray(calls) &&
        calls.every((id) => typeof id === 'string')
    );
};

/** Puts `hash` in the URL in place of its own, keeping the history entry and its state. */
const replaceHash = (hash: string) => {
    window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search + hash,
    );
};

/**
 * What the reader sees of the document (the open desk, its scope, the selected calls) and the
 * URL kept in step with it: a hash names a call, and Back and Forward return to a view.
 */
export const useView = (
    editable: boolean,
    calls: readonly Call[],
    notify: (message: Message) => void,
) => {
    /** The registry key of the open desk. */
    const [desk, setDesk] = useState(editable ? 'metadata' : VIEWER_DESK);
    const [scope, setScope] = useState<Scope>('global');
    const [selected, select] = useState<Set<string>>(() => new Set());
    /** The call last opened, for `RevealCall` to scroll to. */
    const [opened, setOpened] = useState<{ id: string } | null>(null);
    /** The notes last followed back to Base Text, for `RevealNote` to scroll to and mark. */
    const [followed, setFollowed] = useState<Followed | null>(null);
    const callsRef = useLatest(calls);
    const deskRef = useLatest(desk);

    // Followed notes stay marked only while Base Text is open.
    if (followed && desk !== BASE_TEXT) setFollowed(null);

    /** Selects a call, opening the desk and scope it was made on where there is one. */
    const open = (call: Call) => {
        const made = deskOfCall(call.name, editable);
        if (made) setDesk(made);
        const on = call.options.scope;
        if (isScope(on)) setScope(on);
        select(new Set([call.id]));
        setOpened({ id: call.id });
    };

    /**
     * Opens the call `address` names in `chain`, unless it alone is `current`ly selected; where it
     * names none, says so and puts the hash back on the selection.
     */
    const follow = (address: string, chain: readonly Call[], current: ReadonlySet<string>) => {
        const call = callAt(address, chain);
        if (call) {
            // The selected call is not reopened, which would move the reader off their desk.
            if (current.size !== 1 || !current.has(call.id)) open(call);
            return;
        }
        notify({ text: missedAddress(address, chain), severity: 'info' });
        replaceHash(selectionHash(current, chain));
    };

    /**
     * Restores the desk, scope and selection `ViewHistory` recorded in the entry reached, dropping
     * calls the document no longer holds. An entry without a view is left to `onHashChange`.
     */
    const onPopState = useEffectEvent(() => {
        const state: unknown = window.history.state;
        if (!isView(state)) return;

        if (deskAt(state.desk)) setDesk(state.desk);
        setScope(state.scope);
        const held = state.calls.filter((id) => calls.some((call) => call.id === id));
        select(new Set(held));
        setOpened(held.length === 1 ? { id: held[0] } : null);
    });

    /** Follows an address put in the hash; emptying the hash lets go of the selection. */
    const onHashChange = useEffectEvent(() => {
        // Back and Forward also fire `popstate`, which has restored this entry's view.
        if (isView(window.history.state)) return;

        const hash = window.location.hash.slice(1);
        if (hash) follow(hash, calls, selected);
        else if (selected.size > 0) {
            select(new Set());
            replaceHash('');
        }
    });

    useEffect(() => {
        window.addEventListener('popstate', onPopState);
        window.addEventListener('hashchange', onHashChange);
        return () => {
            window.removeEventListener('popstate', onPopState);
            window.removeEventListener('hashchange', onHashChange);
        };
    }, []);

    return {
        desk,
        setDesk,
        scope,
        setScope,
        selected,
        select,
        opened,
        followed,

        /**
         * Opens the desk and scope a call was made on, selects it, and names it in the hash.
         * Pushes a history entry when that moves the reader to another call or desk.
         */
        focusCall: (id: string) => {
            const chain = callsRef.current;
            const call = chain.find((entry) => entry.id === id);
            if (!call) return;

            const address = callAddress(call.id, chain.map((entry) => entry.id));
            const here = deskRef.current;
            const moves =
                window.location.hash.slice(1) !== address ||
                (deskOfCall(call.name, editable) ?? here) !== here;

            open(call);
            if (moves) window.history.pushState(null, '', '#' + address);
        },

        /** Opens Base Text at notes clicked on another desk and marks them, in a new history entry. */
        followToBaseText: (notes: Followed) => {
            setFollowed({ notes: notes.notes, date: notes.date });
            setDesk(BASE_TEXT);
            window.history.pushState(null, '');
        },

        /** Opens the markup desk with a call selected, in a new history entry. */
        showInMarkup: (id: string) => {
            select(new Set([id]));
            setDesk('markup');
            window.history.pushState(null, '');
        },

        /** Puts the view on a score just opened. */
        scoreOpened: (mei: string) => {
            // The scope picker is a `Select`: a part the new score lacks renders blank.
            setScope('global');
            // Without a `<when>`, no other desk has anything to plot.
            if (editable && !mei.includes('<when')) setDesk('alignment');
        },

        /** Opens the call a link names, as the URL still does once the document is open. */
        workOpened: (work: WorkFile) => {
            const address = window.location.hash.slice(1);
            if (address) follow(address, work.provenance, new Set());
        },
    };
};
