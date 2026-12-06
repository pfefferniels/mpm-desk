import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { usePiano } from '../../performance/piano';
import { createComparePlayer, type CompareControls, type CompareInput, type CompareShown } from './player';

export type ComparePlayback = CompareShown & CompareControls;

/**
 * Hearing a passage in one version and another; see `player.ts`, which does the playing.
 *
 * What is returned changes when what it shows does. Its functions are the same ones for as long as
 * the desk is mounted.
 */
export const useComparePlayback = (input: CompareInput): ComparePlayback => {
    const piano = usePiano();
    const [player] = useState(createComparePlayer);

    // After every render: `usePiano` hands back another object each time, and the desk's versions
    // are told from the last ones by being other arrays.
    useEffect(() => {
        player.update(input, piano);
    });
    useEffect(() => player.dispose, [player]);

    const shown = useSyncExternalStore(player.subscribe, player.shown);
    return useMemo(() => ({ ...shown, ...player.controls }), [shown, player]);
};
