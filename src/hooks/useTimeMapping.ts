import { useMemo, useCallback } from 'react';
import type { Alignment } from '../fitting/alignment';
import type { Scope } from '../fitting/instructions/index';
import { onsetSeconds, wasSounded } from '../desks/noteTiming';
import { buildLookupTable, tickToSeconds as tickToSecondsImpl, secondsToTick as secondsToTickImpl } from '../utils/timeMapping';

type TimeMapping = {
    tickToSeconds: ((tick: number) => number) | null;
    secondsToTick: ((seconds: number) => number) | null;
};

/**
 * The recording's own tick ⇄ seconds mapping, from where it sounded each note of `scope`; null
 * functions without `msm`. `extraPairs` are `[tick, seconds]` pairs, taken as given. Where a tick
 * sounds twice, the first pair in score order wins.
 */
export const useTimeMapping = (
    msm: Alignment | null | undefined,
    extraPairs?: [number, number][],
    scope: Scope = 'global',
): TimeMapping => {
    const lookupTable = useMemo(() => {
        if (!msm) return null;

        // [knowledge] Never build this from the tempo map: the desks fit the tempo map, so a ground
        // built from it would agree with whatever curve was last drawn.
        const pairs: [number, number][] = [];
        for (const note of msm.in(scope).notes()) {
            if (!wasSounded(note)) continue;
            pairs.push([note.date, onsetSeconds(note)]);
        }

        return buildLookupTable(pairs, extraPairs);
    }, [msm, extraPairs, scope]);

    const tickToSeconds = useCallback(
        (tick: number) => tickToSecondsImpl(lookupTable!, tick),
        [lookupTable]
    );

    const secondsToTick = useCallback(
        (seconds: number) => secondsToTickImpl(lookupTable!, seconds),
        [lookupTable]
    );

    if (!lookupTable) {
        return { tickToSeconds: null, secondsToTick: null };
    }

    return { tickToSeconds, secondsToTick };
};
