import { useEffect } from 'react';
import type { Scope } from '../fitting/instructions/index';
import { useCallSelection } from '../hooks/CallSelection';
import { usePlayback } from '../hooks/PlaybackProvider';

/** What a history entry takes the reader back to: the open desk, its scope and selected calls. */
export interface View {
    /** The registry key of the desk. */
    desk: string;
    scope: Scope;
    /** The selected call ids. */
    calls: readonly string[];
}

/**
 * Keeps the state of the current history entry equal to the view on screen, so that Back and
 * Forward return to it; `App` restores a {@link View} on `popstate`. Leaves the URL alone, and
 * while the piece plays writes nothing until it stops.
 */
export const ViewHistory = ({ desk, scope }: { desk: string; scope: Scope }) => {
    const { activeCallIds } = useCallSelection();
    const { isPlaying } = usePlayback();

    // [knowledge] Keep the entry current rather than write it on leaving: Back allows no write into
    // the entry it leaves. Skip while playing: browsers throttle frequent replaceState calls.
    useEffect(() => {
        if (isPlaying) return;
        const view: View = { desk, scope, calls: [...activeCallIds] };
        window.history.replaceState(view, '');
    }, [desk, scope, activeCallIds, isPlaying]);

    return null;
};
