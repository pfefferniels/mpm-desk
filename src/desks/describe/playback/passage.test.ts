/**
 * Which notes are played for a remark, on two bars: the right hand in quarters (`r0` to `r7`),
 * the left hand a whole note to the bar (`l0`, `l1`).
 */
import { describe, expect, it } from 'vitest';
import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';
import { aRun, places, QUARTER, step } from './fixture';
import { playedFor, playedFrom, soundsOf, timesOf, wroteOf } from './passage';

const run = aRun();
const { roll } = run;
const tempo = places().get('tempo')!;

const ids = (notes: readonly { id: string }[] | null) => notes?.map((note) => note.id) ?? null;
const on = (id: string): DescribedPlace => {
    const { date } = roll.notes.find((note) => note.id === id)!;
    return { kind: 'notes', from: date, to: date + QUARTER, notes: [id] };
};

describe('what a remark wrote', () => {
    it('is read off the elements of its steps', () => {
        expect(wroteOf(run.remarks[0])).toEqual({ elements: ['tempo_2880'] });
    });

    it('takes in what the calls made by hand it points to wrote, as if its steps had', () => {
        const said = { steps: [] };
        const pointed = [step(['<tempo date="0" xml:id="t" />']), step(['<articulation date="720" xml:id="a" />'])];
        expect(wroteOf(said, pointed)).toEqual({ elements: ['t', 'a'] });
        // Its own steps first, and an element written twice once.
        expect(wroteOf(run.remarks[0], [step(['<tempo date="0" xml:id="tempo_2880" />'])]).elements).toEqual(['tempo_2880']);
    });

    it('is nothing where every step failed', () => {
        expect(wroteOf(run.remarks[1])).toEqual({ elements: [] });
    });
});

describe('the notes played for a remark', () => {
    it('are those that begin in its passage, and nothing around them', () => {
        // The whole note of the first bar is still sounding there, and is not played.
        expect(ids(playedFor(roll, tempo))).toEqual(['r4', 'r5', 'l1']);
    });

    it('are the notes it names, without the other hand or their neighbours', () => {
        expect(ids(playedFor(roll, on('r4')))).toEqual(['r4']);
    });

    it('are none where its place holds no note', () => {
        const nowhere: DescribedPlace = { kind: 'span', from: 100, to: 200, notes: [] };
        expect(playedFor(roll, nowhere)).toBeNull();
        expect(playedFor(roll, { ...on('r0'), notes: ['gone'] })).toBeNull();
    });

    it('are all of them from the line on, for a remark on the whole piece', () => {
        expect(ids(playedFrom(roll, 1200))).toEqual(['r3', 'r4', 'r5', 'r6', 'r7', 'l1']);
        expect(playedFrom(roll, 3600)).toBeNull();
    });
});

describe('the notes, as the piano strikes them', () => {
    it('sound where the rendering has them', () => {
        const keys = soundsOf(playedFor(roll, tempo)!, (note) => note.mpm);
        expect(keys.find((key) => key.id === 'l1')).toEqual({
            id: 'l1',
            pitch: 43,
            onsetMs: 2000,
            offsetMs: 3950,
            velocity: 60,
        });
        expect(keys).toHaveLength(3);
    });
});

describe('when the playing begins and ends', () => {
    const sound = (ms: number, msEnd: number) => ({ ms, msEnd, velocity: 60 });

    it('begins a moment before the first sound, and ends after the last has', () => {
        expect(
            timesOf([sound(1000, 1450), sound(2000, 5000), sound(3500, 3950)]),
        ).toEqual({ from: 960, until: 5300 });
    });

    it('gives the last chord time to be heard where it ends sooner', () => {
        expect(timesOf([sound(1000, 1450), sound(3500, 3700)])).toEqual({
            from: 960,
            until: 4500,
        });
    });
});
