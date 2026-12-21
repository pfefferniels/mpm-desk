import type { DescriptionClient, DescriptionRun, Sounded } from '../../../fitting/description/client';
import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';

/** What is heard: the recording, or the MPM's rendering of the score. */
export type Hearing = 'played' | 'rendered';

export interface PlaybackInput {
    /** The document as it stands; null until its first run is in. */
    run: DescriptionRun | null;
    /** Where each remark of the run was made, by the id of its `Describe` call. */
    places: ReadonlyMap<string, DescribedPlace>;
    /** The hand-made calls each remark points to, by remark id; brought out with the remark. */
    pointsTo?: ReadonlyMap<string, readonly string[]>;
    client: DescriptionClient;
    /** Stops whatever else plays on the Desk's one piano; called before the desk plays. */
    silence?: () => void;
}

export interface DescribePlayback {
    readonly playing: boolean;
    /** Play was asked for while the samples were still coming, and starts by itself. */
    readonly pending: boolean;
    readonly hearing: Hearing;
    setHearing: (hearing: Hearing) => void;
    /** Starts at the line, or stops and leaves the line where it was. */
    toggle: () => void;
    stop: () => void;
    /** Puts the line at `ms` of the recording. Playing goes on from there. */
    seek: (ms: number) => void;
    /**
     * Plays a remark's passage alone, with its own and its pointed calls' instructions brought
     * out; given a call's id, that call alone. Null stops and restores every note.
     */
    bring: (remark: string | null) => void;
    /** The remark, or the call, brought out now. */
    readonly brought: string | null;
    /** How strongly, from 1 (as written) to 1.9. */
    readonly strength: number;
    setStrength: (strength: number) => void;
    /** Where the brought-out rendering puts the heard notes, in recording ms; null otherwise. */
    readonly moved: ReadonlyMap<string, Sounded> | null;
    /** The playhead in recording ms, as a store so only what draws it re-renders. */
    readonly line: { subscribe: (listener: () => void) => () => void; read: () => number };
}
