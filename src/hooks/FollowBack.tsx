import { createContext, useContext, useMemo, type ReactNode } from 'react';

/** Notes a reader follows back to Base Text, and the date they are struck at. */
export interface Followed {
    /** The `xml:id`s of the score notes. */
    readonly notes: readonly string[];
    /** Where they are struck, in ticks. */
    readonly date: number;
}

interface FollowBackValue {
    /** Opens Base Text at the notes; absent in the editor and where Base Text cannot open. */
    follow?: (followed: Followed) => void;
    /** The notes last followed while Base Text is open, which it marks; `null` anywhere else. */
    followed: Followed | null;
}

const FollowBackContext = createContext<FollowBackValue>({ followed: null });

/** Following a note back to the roll through Base Text, in the viewer; outside a provider, none. */
export const useFollowBack = (): FollowBackValue => useContext(FollowBackContext);

interface FollowBackProviderProps extends FollowBackValue {
    children: ReactNode;
}

export const FollowBackProvider = ({ follow, followed, children }: FollowBackProviderProps) => {
    const value = useMemo(() => ({ follow, followed }), [follow, followed]);
    return <FollowBackContext value={value}>{children}</FollowBackContext>;
};
