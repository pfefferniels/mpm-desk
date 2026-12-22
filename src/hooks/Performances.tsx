import { createContext, useContext, type ReactNode } from 'react';
import type { MidiFile } from 'midifile-ts';

/** The recordings the score has been opened with, and the way one more is added. */
export interface Performance {
    /** The `<recording @source>` this take is written under, minted where the file names none. */
    source: string;
    /** The file's own name, which the archive stores it under and an `AlignSource` records. */
    name: string;
    midi: MidiFile;
    /** The bytes as opened, for the archive; parsing is not reversible. */
    bytes: Uint8Array;
}

interface PerformancesValue {
    performances: readonly Performance[];
    /**
     * Reads one more take off disk and adds it, reporting whatever is wrong with it; resolves to
     * the take, or `undefined` where the file was refused.
     */
    openPerformance: (file: File) => Promise<Performance | undefined>;
}

const PerformancesContext = createContext<PerformancesValue | null>(null);

export const usePerformances = (): PerformancesValue => {
    const context = useContext(PerformancesContext);
    if (!context) throw new Error('usePerformances must be used within a PerformancesProvider');
    return context;
};

export const PerformancesProvider = ({
    value,
    children,
}: {
    value: PerformancesValue;
    children: ReactNode;
}) => <PerformancesContext value={value}>{children}</PerformancesContext>;
