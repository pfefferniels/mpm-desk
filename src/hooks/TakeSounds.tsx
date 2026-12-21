import { createContext, useContext, type ReactNode } from 'react';

/**
 * The voices of the take desk's takes, as WAV files, by the name a `Take` call gives its `sound`.
 * Only ever added to, so that a take brought back by undo keeps its voice.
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
