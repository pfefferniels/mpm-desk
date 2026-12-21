/** What the description tests say of the published transcription: its bars, remarks and steps. */
import type { DescribeOptions } from '../../../src/fitting/transformers/index';
import type { DescriptionRun } from '../../../src/fitting/description/index';
import type { Call } from '../../../src/model/Work';

export const BAR = 2880;
/** The tick bar `n` begins on; the piece opens with an upbeat of a quarter. */
export const bar = (n: number) => 720 + (n - 1) * BAR;

type Steps = DescribeOptions['steps'];

/** A remark as a document holds it. */
export const remark = (id: string, steps: Steps, more: Partial<DescribeOptions> = {}): Call => ({
    id,
    name: 'Describe',
    options: {
        text: id,
        about: { kind: 'piece', from: 0, to: 0, notes: [] },
        model: null,
        date: null,
        steps,
        calls: [],
        ...more,
    },
});

export const step = (name: string, options: Record<string, unknown> = {}): Steps[number] => ({
    name,
    options,
});

const rms = (values: number[]) =>
    Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / Math.max(1, values.length));

/** How far chords were played from where the MPM has them, and a chord's notes apart, in ms. */
export const left = ({ roll }: DescriptionRun, from = -Infinity, to = Infinity) => {
    const notes = roll.notes.filter((note) => note.date >= from && note.date < to);
    const chords = Map.groupBy(notes, (note) => note.date);
    const means = new Map(
        [...chords].map(([date, chord]) => [
            date,
            chord.reduce((sum, note) => sum + note.late, 0) / chord.length,
        ]),
    );
    return {
        pulse: rms([...means.values()]),
        spread: rms(notes.map((note) => note.late - (means.get(note.date) ?? 0))),
        loud: rms(notes.map((note) => note.loud)),
    };
};
