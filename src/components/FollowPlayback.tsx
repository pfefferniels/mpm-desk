import { useEffect, useEffectEvent } from 'react';
import {
    instructionsEffectiveAtDate,
    instructionTypes,
    type Mpm,
} from '../fitting/instructions/index';
import { usePlayback, type PlaybackNoteEvent } from '../hooks/PlaybackProvider';
import { useCallSelection } from '../hooks/CallSelection';
import { useScrollSync } from '../hooks/ScrollSyncProvider';
import { setsEqual } from '../utils/utils';
import type { DatedTimeSignature } from '../fitting/timeSignature';

interface FollowPlaybackProps {
    mpm: Mpm;
    /** The score's metre, which is what an `<accentuationPattern>`'s length is counted in. */
    signatures: readonly DatedTimeSignature[];
}

/**
 * Follows the playhead: selects the calls whose instructions are in effect at each sounding
 * note's date, and scrolls the desk along. A note no call claims leaves the selection as it is.
 * Renders nothing.
 */
export const FollowPlayback = ({ mpm, signatures }: FollowPlaybackProps) => {
    const { subscribeNoteEvents } = usePlayback();
    const { setActiveCallIds, callForElement } = useCallSelection();
    const { scrollToDate } = useScrollSync();

    const follow = useEffectEvent(({ date }: PlaybackNoteEvent) => {
        const sounding = new Set<string>();
        for (const type of instructionTypes) {
            const effective = instructionsEffectiveAtDate(mpm, date, type, undefined, signatures);
            for (const instruction of effective) {
                if (instruction.id === undefined) continue;
                const owner = callForElement(instruction.id);
                if (owner !== undefined) sounding.add(owner);
            }
        }
        if (sounding.size > 0) {
            setActiveCallIds((prev) => (setsEqual(prev, sounding) ? prev : sounding));
        }
        scrollToDate(date);
    });

    useEffect(() => subscribeNoteEvents(follow), [subscribeNoteEvents]);

    return null;
};
