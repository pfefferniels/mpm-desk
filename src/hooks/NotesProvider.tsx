import type { AlignedNote } from '../fitting/alignment';
import React, { createContext, useContext, ReactNode, useMemo, useCallback } from 'react';
import { lowerBoundBy } from 'espressivo';

interface NotesContextValue {
    notes: AlignedNote[];
    slice: (start: number, end?: number) => AlignedNote[];
}

const NotesContext = createContext<NotesContextValue | undefined>(undefined);

interface NotesProviderProps {
    notes: AlignedNote[]
    children: ReactNode;
}

export const NotesProvider: React.FC<NotesProviderProps> = ({ notes, children }) => {
    const sortedNotes = useMemo(() => {
        return notes.slice().sort((a, b) => a.date - b.date);
    }, [notes]);

    const slice = useCallback((start: number, end?: number) => {
        if (end && start > end) return [];

        const dateOf = (note: AlignedNote) => note.date;
        const firstIndex = lowerBoundBy(sortedNotes, dateOf, start);
        const lastIndex = end !== undefined ? lowerBoundBy(sortedNotes, dateOf, end) : sortedNotes.length;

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
