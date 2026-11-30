/** The messages between the take desk and its worker (`take.worker.ts`). */
import type { Tracks } from './body';
import type { Misfit } from './inversion';
import type { MovementOptions, Movements } from './movements';
import type { Reading, ReadingOptions, TakeTiming } from './reading';
import type { Roll } from './roll';

/** What the desk sets of how a take is read. */
export interface TakeSettings {
    readonly movements: MovementOptions;
    readonly reading: Pick<ReadingOptions, 'between' | 'tapLead'>;
}

/** The desk to the worker. `key` names the take: the id its `Take` call has, or will have. */
export type TakeRequest =
    | {
          readonly type: 'analyse';
          readonly key: string;
          /** Mono, 44.1 kHz. */
          readonly samples: Float32Array;
          readonly timing: TakeTiming;
          readonly roll: Roll;
          readonly settings: TakeSettings;
      }
    /**
     * A take inverted before read again, with other settings or against a roll since corrected,
     * without inverting it again. Answered `unknown` where the worker no longer holds it.
     */
    | {
          readonly type: 'reread';
          readonly key: string;
          readonly timing: TakeTiming;
          readonly roll: Roll;
          readonly settings: TakeSettings;
      };

/** A take inverted and read, as the desk shows it. */
export interface TakeResult {
    readonly tracks: Tracks;
    readonly voiced: Uint8Array;
    /** The model's copy of the voice: mono, 44.1 kHz. */
    readonly copy: Float32Array;
    readonly misfits: readonly Misfit[];
    readonly movements: Movements;
    readonly reading: Reading;
}

/** The worker to the desk; `key` names the take an answer is about. */
export type TakeResponse =
    | {
          readonly type: 'round';
          readonly key: string;
          readonly pass: number;
          readonly passes: number;
          readonly misfit: Misfit;
      }
    | { readonly type: 'done'; readonly key: string; readonly result: TakeResult }
    | {
          readonly type: 'reread';
          readonly key: string;
          readonly movements: Movements;
          readonly reading: Reading;
      }
    | { readonly type: 'unknown'; readonly key: string }
    | { readonly type: 'failed'; readonly key: string; readonly message: string };
