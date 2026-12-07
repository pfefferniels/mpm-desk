import { describe, expect, it } from 'vitest';
import { Alignment, type AlignedNote } from '../../fitting/alignment';
import type { Call } from '../../model/Work';
import { reachOf, stack } from './correctionLane';

const note = (id: string, date: number): AlignedNote => ({
    'xml:id': id,
    part: 1,
    staff: '1',
    layer: '1',
    date,
    duration: 720,
    pitchname: 'c',
    accidentals: 0,
    octave: 4,
    'milliseconds.date': date,
    'milliseconds.date.end': date + 500,
    'midi.pitch': 60,
    velocity: 64,
});

const msm = new Alignment([note('a', 0), note('b', 720), note('c', 1440)]);

const modify = (options: Record<string, unknown>): Call => ({
    id: 'call',
    name: 'Modify',
    options: { scope: 'global', aspect: 'velocity', change: -2, ...options },
});

describe('reachOf', () => {
    it('reads a stretch of ticks as it is written', () => {
        expect(reachOf(modify({ from: 720, to: 1440 }), msm)).toEqual({ kind: 'stretch', from: 720, to: 1440 });
    });

    it('reads notes as the dates they stand at, marking each where there are several', () => {
        expect(reachOf(modify({ noteIDs: ['c', 'a'] }), msm)).toEqual({
            kind: 'stretch',
            from: 0,
            to: 1440,
            dates: [0, 1440],
        });
        expect(reachOf(modify({ noteIDs: ['b'] }), msm)).toEqual({ kind: 'stretch', from: 720, to: 720 });
    });

    it('reaches everything without a selector, and nothing where it names what the plot does not draw', () => {
        expect(reachOf(modify({}), msm)).toEqual({ kind: 'everything' });
        expect(reachOf(modify({ noteIDs: ['set-aside'] }), msm)).toEqual({ kind: 'nothing' });
        expect(reachOf(modify({ pedalIDs: ['p1'] }), msm)).toEqual({ kind: 'nothing' });
        expect(reachOf({ id: 'line', name: 'CorrectPedal', options: { pedal: 'p1', remove: true } }, msm)).toEqual({
            kind: 'nothing',
        });
    });
});

describe('stack', () => {
    it('puts a mark below every earlier one that reaches the same ticks', () => {
        expect(
            stack([
                { reach: [0, 2000], span: [0, 2000] },
                { reach: [720, 720], span: [700, 740] },
                { reach: [720, 1440], span: [700, 1460] },
            ]),
        ).toEqual([0, 1, 2]);
    });

    it('lets marks that reach different ticks share a row, and moves one on only for its label', () => {
        expect(
            stack([
                { reach: [0, 0], span: [-10, 10] },
                { reach: [720, 720], span: [700, 740] },
                // Reaches nothing the first two do, but its label runs into the second's.
                { reach: [760, 760], span: [742, 778] },
                // And this one fits beside the third on the first row again.
                { reach: [1440, 1440], span: [1420, 1460] },
            ]),
        ).toEqual([0, 0, 1, 0]);
    });
});
