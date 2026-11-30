import { createContext, useContext, type ReactNode } from 'react';

/**
 * The voices of the take desk's takes, as WAV files, by the name a `Take` call gives its `sound`.
 *
 * Evidence, as the recordings are (`Performances.tsx`), and kept apart from the chain for the same
 * reason: the chain never hears a voice. What a take was read as is in its calls; the voice is
 * what lets it be heard again, and read again with other settings.
 *
 * Only ever added to. A take taken out of the document and brought back by undo still has its
 * voice, and the archive keeps only the voices the document's takes name (`soundsNamed`).
 */
interface TakeSoundsValue {
    sounds: ReadonlyMap<string, Uint8Array>;
    putSound: (name: string, bytes: Uint8Array) => void;
}

const TakeSoundsContext = createContext<TakeSoundsValue | null>(null);

export const useTakeSounds = (): TakeSoundsValue => {
    const context = useContext(TakeSoundsContext);
    if (!context) throw new Error('useTakeSounds must be used within a TakeSoundsProvider');
    return context;
};

export const TakeSoundsProvider = ({ value, children }: { value: TakeSoundsValue; children: ReactNode }) => (
    <TakeSoundsContext value={value}>{children}</TakeSoundsContext>
);
