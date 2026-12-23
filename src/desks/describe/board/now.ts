/** Which of a playing remark's calls are heard at the playhead, for the board to light. */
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
 * The score onset of the last note struck by `ms` (recording ms), or null before the first. With
 * `moved`, only moved notes count, where they were moved to.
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

/** The calls whose reach holds `tick`; one that names a moment is heard on the chord there. */
export const heardAt = (tick: number | null, ids: readonly string[], reaches: ReadonlyMap<string, Reach>): string[] =>
    tick === null
        ? []
        : ids.filter((id) => {
              const reach = reaches.get(id);
              if (!reach) return false;
              const to = reach.to !== null && reach.to > reach.from ? reach.to : reach.from + 1;
              return reach.from <= tick && tick < to;
          });
