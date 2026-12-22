import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Alignment } from '../fitting/alignment';

/** The score as it stands (the MEI), and which reading of it the chain prefers. */
interface ScoreDocumentValue {
    /** The MEI as it stands. `undefined` before a file is open. */
    mei: string | undefined;
    /**
     * Replaces the MEI; only the alignment desk may, writing the `<performance>` the chain reads
     * before it fits. Each write costs a fit.
     */
    setMei: (mei: string) => void;
    /** The `@source` of the recording the chain prefers, or `''` for whichever comes first. */
    recording: string;
    /**
     * The alignment as loaded, never run over, which corrections are measured against. Null
     * until an MEI is open.
     */
    pristine: Alignment | null;
}

const ScoreDocumentContext = createContext<ScoreDocumentValue | null>(null);

export const useScoreDocument = (): ScoreDocumentValue => {
    const context = useContext(ScoreDocumentContext);
    if (!context) throw new Error('useScoreDocument must be used within a ScoreDocumentProvider');
    return context;
};

interface ScoreDocumentProviderProps {
    mei: string | undefined;
    setMei: (mei: string) => void;
    recording: string;
    pristine: Alignment | null;
    children: ReactNode;
}

export const ScoreDocumentProvider = ({
    mei,
    setMei,
    recording,
    pristine,
    children,
}: ScoreDocumentProviderProps) => {
    const value = useMemo(
        () => ({ mei, setMei, recording, pristine }),
        [mei, setMei, recording, pristine],
    );
    return <ScoreDocumentContext value={value}>{children}</ScoreDocumentContext>;
};
