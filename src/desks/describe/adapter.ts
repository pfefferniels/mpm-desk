import type { Roll, Sounded } from '../../fitting/description/client';
import type { AlignmentData } from '../../fitting/fit.worker';
import { PULSES_PER_WHOLE } from '../../fitting/ppq';
import { bars } from '../../fitting/timeSignature';
import type { DescribeRollProps } from './roll/DescribeRoll';
import type { RollGrace, RollNote, RollPedals } from './roll/types';

/**
 * A run, as the roll is handed it.
 *
 * The run knows every note as the base text has it and as the MPM renders it; how a note is written, its
 * spelling, is the score's to say, and is read off the alignment.
 */

/** How each note of the score is written: its letter, and its alteration in semitones. */
type Spelling = ReadonlyMap<string, { letter: string; alter: number }>;

export const spellingOf = ({ allNotes }: Pick<AlignmentData, 'allNotes'>): Spelling =>
    new Map(allNotes.map((note) => [note['xml:id'], { letter: note.pitchname, alter: note.accidentals }]));

/**
 * The notes of a run for the roll: each as the base text has it, and as the MPM renders it.
 *
 * @param moved where a remark brought out has each note, in place of where the MPM has it.
 */
export const notesOf = (
    roll: Pick<Roll, 'notes'>,
    spelling: Spelling,
    moved: ReadonlyMap<string, Sounded> | null,
): RollNote[] =>
    roll.notes.map((note) => {
        const written = spelling.get(note.id);
        return {
            id: note.id,
            part: note.part,
            pitch: note.pitch,
            // Where the score has none, the roll spells the note in the key.
            ...written,
            date: note.date,
            duration: note.duration,
            played: { ms: note.ms, msEnd: note.msEnd, velocity: note.velocity },
            rendered: moved?.get(note.id) ?? note.mpm,
        };
    });

/** The bars of the score, numbered as the score numbers them. */
export const barsOf = ({ timeSignatures, end }: Pick<Roll, 'timeSignatures' | 'end'>): DescribeRollProps['bars'] =>
    bars(timeSignatures, end, PULSES_PER_WHOLE).map(({ date, ticks, number }) => ({
        n: number,
        from: date,
        to: Math.min(date + ticks, end),
    }));

/** Everything of a run the roll draws that does not move while a remark is brought out. */
export const groundOf = (
    roll: Roll,
    { graces }: Pick<AlignmentData, 'graces'>,
): Pick<DescribeRollProps, 'graces' | 'pedals' | 'beats' | 'bars' | 'assumed'> => {
    // As the score spells it: the key alone would write a C sharp in F major as a D flat.
    const spelling = new Map(graces.map((grace) => [grace['xml:id'], { letter: grace.pitchname, alter: grace.accidentals }]));
    return {
        graces: roll.graces.map((grace): RollGrace => ({ id: grace.id, pitch: grace.pitch, ...spelling.get(grace.id), ms: grace.ms })),
        pedals: { played: roll.pedals.played, rendered: roll.pedals.mpm } satisfies RollPedals,
        beats: roll.beats,
        bars: barsOf(roll),
        assumed: roll.assumed.tempo,
    };
};
