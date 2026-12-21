import { useEffect } from 'react';
import { useCallSelection } from '../hooks/CallSelection';
import { usePlayback } from '../hooks/PlaybackProvider';
import { callAddress } from '../model/callAddress';

/**
 * Keeps the viewer's URL hash naming the selected call, or empty where none or several are
 * selected. Replaces the history entry rather than pushing one, and writes nothing while the
 * piece plays.
 */
export const ViewerAddress = () => {
    const { activeCallIds, calls } = useCallSelection();
    const { isPlaying } = usePlayback();

    useEffect(() => {
        if (isPlaying) return;
        const [only] = activeCallIds;
        const hash =
            activeCallIds.size === 1 && only !== undefined
                ? '#' + callAddress(only, calls.map((call) => call.id))
                : '';
        if (window.location.hash === hash) return;
        // [knowledge] Pass the entry's state on: `ViewHistory` keeps Back's view in it.
        window.history.replaceState(
            window.history.state,
            '',
            window.location.pathname + window.location.search + hash,
        );
    }, [activeCallIds, calls, isPlaying]);

    return null;
};
