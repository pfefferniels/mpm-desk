/**
 * Which notes are played for a remark or a call: the ones it is about, and nothing around them.
 */
import type { RemarkReport, Roll, RollNote, Sounded, StepReport } from '../../../fitting/description/client';
import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';
import type { PlayableNote } from '../../../performance/buildMidiFile';
import { keyOf } from './hearing';

/** The playing begins this long before the first note, */
const LEAD_IN_MS = 40;
/** gives the last chord this long to be heard where nothing of the remark's sounds longer, */
const LAST_CHORD_MS = 700;
/** and ends this long after. */
const RELEASE_MS = 300;

/** What a remark wrote, as far as playing it goes. */
export interface Wrote {
    /** The ids of the MPM elements its steps wrote: what there is to bring out. */
    elements: string[];
}

/**
 * What a remark wrote: its steps, and the calls made by hand it points to, which it speaks of as
 * its steps would.
 *
 * @param pointed what each of those calls wrote (`DescriptionRun.wrote`).
 */
export const wroteOf = (
    { steps }: Pick<RemarkReport, 'steps'>,
    pointed: readonly Pick<StepReport, 'elements'>[] = [],
): Wrote => ({ elements: [...new Set([...steps, ...pointed].flatMap((step) => step.elements))] });

/**
 * The notes of a remark on a passage or on single notes: the ones it names, or every one that
 * begins in its passage. Nothing before or after them is played with them.
 *
 * @returns null where the remark's place holds no note.
 */
export const playedFor = (roll: Roll, place: DescribedPlace): RollNote[] | null => {
    const named = place.kind === 'notes' || place.kind === 'box' ? new Set(place.notes) : null;
    const notes = roll.notes.filter((note) =>
        named ? named.has(note.id) : note.date >= place.from && note.date < place.to,
    );
    return notes.length ? notes : null;
};

/**
 * The notes to play for a remark on the whole piece: every one the MPM has from `line` on, in ms
 * of the recording.
 */
export const playedFrom = (roll: Roll, line: number): RollNote[] | null => {
    const notes = roll.notes.filter((note) => note.mpm.ms >= line);
    return notes.length ? notes : null;
};

/** The notes as the piano strikes them in one rendering. */
export const soundsOf = (notes: readonly RollNote[], soundOf: (note: RollNote) => Sounded): PlayableNote[] =>
    notes.map((note) => keyOf(note.id, note.pitch, soundOf(note)));

/** When to begin and end playing some sounds: a moment before the first, and the last chord given time to be heard. */
export const timesOf = (sounds: readonly Sounded[]): { from: number; until: number } => {
    const onsets = sounds.map((sound) => sound.ms);
    return {
        from: Math.min(...onsets) - LEAD_IN_MS,
        until: Math.max(...sounds.map((sound) => sound.msEnd), Math.max(...onsets) + LAST_CHORD_MS) + RELEASE_MS,
    };
};
