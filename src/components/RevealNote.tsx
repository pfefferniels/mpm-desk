import { useEffect } from 'react';
import type { Followed } from '../hooks/FollowBack';
import { useScrollSync } from '../hooks/ScrollSyncProvider';

/**
 * Scrolls Base Text to the notes just followed to it, centred on where they are struck. Render it
 * after the desk, keyed on it, and after `RevealCall`, so that the notes win over the call.
 */
export const RevealNote = ({ followed }: { followed: Followed }) => {
    const { scrollToDate } = useScrollSync();

    useEffect(() => {
        scrollToDate(followed.date);
    }, [followed, scrollToDate]);

    return null;
};
