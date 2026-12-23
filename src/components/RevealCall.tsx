import { useEffect } from 'react';
import type { CallOutcome } from '../fitting/fit';
import { useScrollSync } from '../hooks/ScrollSyncProvider';
import { useLatest } from '../hooks/useLatest';

interface RevealCallProps {
    /** The call just opened, a fresh object each time, so that reopening a call scrolls again. */
    opened: { id: string };
    /** Where each call acted, off the last fit; read only when a call is opened. */
    outcomes: readonly CallOutcome[];
}

/**
 * Scrolls the open desk to the call just opened, centred on where it acted. Render it after the
 * desk, keyed on it and inside the same boundary, so that the desk's scrollers are registered
 * when its effect runs.
 */
export const RevealCall = ({ opened, outcomes }: RevealCallProps) => {
    const { scrollToDate } = useScrollSync();
    // [knowledge] Read `outcomes` through a ref: a refit must not scroll.
    const outcomesRef = useLatest(outcomes);

    useEffect(() => {
        const range = outcomesRef.current.find((outcome) => outcome.id === opened.id)?.range;
        if (!range) return;
        scrollToDate((range.from + (range.to ?? range.from)) / 2);
    }, [opened, scrollToDate, outcomesRef]);

    return null;
};
