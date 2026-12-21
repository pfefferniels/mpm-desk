import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { usePiano } from '../../../performance/piano';
import { createPlayer } from './player';
import type { DescribePlayback, PlaybackInput } from './types';

/**
 * Playback of the describe desk's roll (`player.ts`). The result changes only when what it shows
 * does, not with the playhead; its functions are stable while mounted.
 */
export const useDescribePlayback = (input: PlaybackInput): DescribePlayback => {
    const piano = usePiano();
    const [player] = useState(createPlayer);

    // Every render: `usePiano` returns a new object each time, and a new run is told by identity.
    useEffect(() => {
        player.update(input, piano);
    });
    useEffect(() => player.dispose, [player]);

    const shown = useSyncExternalStore(player.subscribe, player.shown);
    return useMemo(() => ({ ...shown, ...player.controls }), [shown, player]);
};
