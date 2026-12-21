import type { AlignedNote } from '../fitting/alignment';
import React, { createContext, useContext, ReactNode, useMemo, useCallback } from 'react';

interface NotesContextValue {
    notes: AlignedNote[];
    slice: (start: number, end?: number) => AlignedNote[];
}

const NotesContext = createContext<NotesContextValue | undefined>(undefined);

interface NotesProviderProps {
    notes: AlignedNote[]
    children: ReactNode;
}

/** The first index whose note's date is at least `target`; O(log n). */
function lowerBound(sortedNotes: AlignedNote[], target: number): number {
    let lo = 0, hi = sortedNotes.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sortedNotes[mid].date < target) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

export const NotesProvider: React.FC<NotesProviderProps> = ({ notes, children }) => {
    const sortedNotes = useMemo(() => {
        return notes.slice().sort((a, b) => a.date - b.date);
    }, [notes]);

    const slice = useCallback((start: number, end?: number) => {
        if (end && start > end) return [];

        const firstIndex = lowerBound(sortedNotes, start);
        const lastIndex = end !== undefined
            ? lowerBound(sortedNotes, end)
            : sortedNotes.length;

        return sortedNotes.slice(firstIndex, lastIndex);
    }, [sortedNotes]);

    const value = useMemo(() => ({ notes, slice }), [notes, slice]);

    return (
        <NotesContext value={value}>
            {children}
        </NotesContext>
    );
};

export const useNotes = (): NotesContextValue => {
    const context = useContext(NotesContext);
    if (!context) {
        throw new Error('useNotes must be used within a NotesProvider');
    }
    return context;
};
