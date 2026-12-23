import type { AlignedNote, Alignment } from '../../fitting/alignment';
import type { Scope } from '../DeskProps';
import type { Range } from '../tempo/Tempo';

/**
 * One dot on a velocity plot: a date, the velocity the recording sounded there, and the note it
 * came from.
 */
export interface DynamicsSegment {
    date: Range;
    velocity: number;
    active: boolean;
    noteID?: string;
}

/** The dates of the chords with any note among `ids` (the selected calls' evidence). */
export const evidenceDates = (
    notes: readonly AlignedNote[],
    ids: ReadonlySet<string>,
): ReadonlySet<number> => {
    if (ids.size === 0) return new Set();
    return new Set(notes.filter((note) => ids.has(note['xml:id'])).map((note) => note.date));
};

/**
 * The velocities of a part, one dot per distinct velocity per chord.
 *
 * @param velocityOf where a note's dot stands, or `undefined` for a note that has none; absent,
 *   at the velocity it was recorded at
 */
export const extractDynamicsSegments = (
    msm: Alignment,
    part: Scope,
    velocityOf: (note: AlignedNote) => number | undefined = (note) => note.velocity,
): DynamicsSegment[] => {
    const segments: DynamicsSegment[] = [];
    msm.in(part).chords().forEach((notes, date) => {
        for (const note of notes) {
            const velocity = velocityOf(note);
            if (velocity === undefined) continue;
            if (segments.some((s) => s.date.start === date && s.velocity === velocity)) continue;
            segments.push({
                date: {
                    start: date,
                    end: date,
                },
                velocity,
                active: false,
                noteID: note['xml:id'],
            });
        }
    });

    return segments;
};
