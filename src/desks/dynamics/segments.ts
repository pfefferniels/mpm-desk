import type { AlignedNote, Alignment } from '../../fitting/alignment';
import type { Scope } from '../TransformerViewProps';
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

/** The recorded velocities of a part, one dot per distinct velocity per chord. */
export const extractDynamicsSegments = (msm: Alignment, part: Scope): DynamicsSegment[] => {
    const segments: DynamicsSegment[] = [];
    msm.in(part).chords().forEach((notes, date) => {
        if (!notes.length) return;

        for (const note of notes) {
            if (segments.findIndex((s) => s.date.start === date && s.velocity === note.velocity) !== -1)
                continue;
            segments.push({
                date: {
                    start: date,
                    end: date,
                },
                velocity: note.velocity,
                active: false,
                noteID: note['xml:id'],
            });
        }
    });

    return segments;
};
