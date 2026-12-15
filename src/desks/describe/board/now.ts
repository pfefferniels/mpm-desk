/**
 * Which of a remark's calls are heard where the line is, while the remark plays: the board lights
 * their badges as the passage goes by.
 */
import type { Sounded } from '../../../fitting/description/client';
import type { Reach } from '../place';

/** A note of the roll, as far as telling where the line is goes. */
export interface Timed {
    id: string;
    /** Its onset in the score, in ticks. */
    date: number;
    /** Where the MPM as it stands has it, in ms of the recording. */
    mpm: { ms: number };
}

/**
 * Where in the score the line is: the onset of the last note struck by then. Of a rendering with
 * notes moved, only those are played, and where they are moved to is where they sound.
 *
 * @param ms the line, in ms of the recording.
 * @returns null before the first note.
 */
export const tickAt = (ms: number, notes: readonly Timed[], moved: ReadonlyMap<string, Sounded> | null): number | null => {
    let last: { at: number; date: number } | null = null;
    for (const note of notes) {
        const at = moved ? moved.get(note.id)?.ms : note.mpm.ms;
        if (at === undefined || at > ms) continue;
        if (last === null || at > last.at || (at === last.at && note.date > last.date)) last = { at, date: note.date };
    }
    return last?.date ?? null;
};

/**
 * The calls heard at `tick`: those whose reach holds it. A call that names a moment rather than a
 * stretch is heard on the chord at that moment.
 */
export const heardAt = (tick: number | null, ids: readonly string[], reaches: ReadonlyMap<string, Reach>): string[] =>
    tick === null
        ? []
        : ids.filter((id) => {
              const reach = reaches.get(id);
              if (!reach) return false;
              const to = reach.to !== null && reach.to > reach.from ? reach.to : reach.from + 1;
              return reach.from <= tick && tick < to;
          });
