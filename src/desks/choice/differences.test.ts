import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertMeiToMsm } from 'espressivo';
import type { AlignedNote, AlignedPedal } from '../../fitting/alignment';
import { asMSM } from '../../fitting/asMSM';
import { performanceReading } from '../../mei/performanceReading';
import { publishedPath } from '../../test/published';
import { noteDifference, pedalDivergence, timingDifferences, velocitiesAgree } from './differences';

/** A note as one reading plays it, struck at `onset` and held `length`, in milliseconds. */
const row = (id: string, source: string, onset: number, length = 500, velocity = 64): AlignedNote => ({
    'xml:id': id,
    part: 1,
    staff: '1',
    layer: '1',
    date: 0,
    duration: 720,
    pitchname: 'c',
    accidentals: 0,
    octave: 4,
    'milliseconds.date': onset,
    'milliseconds.date.end': onset + length,
    'midi.pitch': 60,
    velocity,
    source,
});

const press = (source: string, from: number, to: number, type: AlignedPedal['type'] = 'sustain'): AlignedPedal => ({
    'xml:id': `${type}-${String(from)}`,
    type,
    'milliseconds.date': from,
    'milliseconds.date.end': to,
    source,
});

describe('how the readings of a note differ', () => {
    it('finds none where they strike and hold it within a few milliseconds', () => {
        const difference = noteDifference([row('a', 'rec1', 1000), row('a', 'rec2', 1003, 498)], ['rec1', 'rec2'], undefined);

        expect(difference?.differs).toBe(false);
        expect(difference?.departures).toEqual([
            { source: 'rec2', onset: expect.closeTo(3) as number, length: expect.closeTo(-2) as number },
        ]);
    });

    it('measures from the reading taken, and otherwise from the first', () => {
        const rows = [row('a', 'rec1', 1000), row('a', 'rec2', 1117, 372)];

        const from = (taken?: string) =>
            noteDifference(rows, ['rec1', 'rec2'], taken)?.departures.map(({ source, onset, length }) =>
                `${source} ${String(Math.round(onset))} ${String(Math.round(length))}`);

        expect(from()).toEqual(['rec2 117 -128']);
        expect(from('rec2')).toEqual(['rec1 -117 128']);
        expect(noteDifference(rows, ['rec1', 'rec2'], 'rec2')?.differs).toBe(true);
    });

    it('counts a reading that holds a note longer, struck alike, as a difference', () => {
        expect(noteDifference([row('a', 'rec1', 1000), row('a', 'rec2', 1000, 674)], ['rec1', 'rec2'], undefined)?.differs).toBe(true);
    });

    it('counts a reading that leaves the note out as a difference', () => {
        const difference = noteDifference([row('a', 'rec1', 1000)], ['rec1', 'rec2'], undefined);

        expect(difference?.silent).toEqual(['rec2']);
        expect(difference?.differs).toBe(true);
    });
});

describe('whether the readings strike a note at one velocity', () => {
    it('finds them alike where every reading strikes it at the same velocity, however it times it', () => {
        expect(velocitiesAgree([row('a', 'rec1', 1000), row('a', 'rec2', 1117, 372)], ['rec1', 'rec2'])).toBe(true);
    });

    it('takes a step apart for a difference', () => {
        expect(velocitiesAgree([row('a', 'rec1', 1000), row('a', 'rec2', 1000, 500, 65)], ['rec1', 'rec2'])).toBe(false);
    });

    it('counts a reading that leaves the note out, or does not sound it, as a difference', () => {
        expect(velocitiesAgree([row('a', 'rec1', 1000)], ['rec1', 'rec2'])).toBe(false);
        expect(velocitiesAgree([row('a', 'rec1', 1000), row('a', 'rec2', NaN)], ['rec1', 'rec2'])).toBe(false);
    });

    it('leaves out no reading from a note written outside every recording', () => {
        expect(velocitiesAgree([{ ...row('a', '', 1000), source: undefined }], ['rec1', 'rec2'])).toBe(true);
    });
});

describe('where the readings pedal differently', () => {
    it('finds the stretch between two lifts, not the whole of both presses', () => {
        const pedals = [press('rec1', 26794, 104333, 'soft'), press('rec2', 26794, 108043, 'soft')];

        expect(pedalDivergence(pedals, 'soft', ['rec1', 'rec2'])).toEqual([{ from: 104.333, to: 108.043 }]);
    });

    it('finds the lift one reading makes and the other holds through, and passes over a sliver', () => {
        const pedals = [
            press('rec1', 103184, 105400),
            press('rec1', 105798, 108360),
            press('rec2', 103184, 108362),
        ];

        expect(pedalDivergence(pedals, 'sustain', ['rec1', 'rec2'])).toEqual([{ from: 105.4, to: 105.798 }]);
    });

    it('finds a press only one reading makes, and nothing where they agree', () => {
        const pedals = [press('rec1', 1000, 2000), press('rec2', 1000, 2000), press('rec1', 5000, 6000)];

        expect(pedalDivergence(pedals, 'sustain', ['rec1', 'rec2'])).toEqual([{ from: 5, to: 6 }]);
    });
});

describe('the places to go to', () => {
    it('takes differences close together as one place, and leaves notes that agree out', () => {
        const notes = [
            row('a', 'rec1', 1000), row('a', 'rec2', 1000),
            row('b', 'rec1', 2000), row('b', 'rec2', 2040),
            row('c', 'rec1', 9000), row('c', 'rec2', 9000, 700),
        ];
        const pedals = [press('rec1', 2000, 3000), press('rec2', 2000, 3300)];

        const { notes: byNote, places } = timingDifferences(notes, pedals, ['rec1', 'rec2'], new Map());

        expect(byNote.get('a')?.differs).toBe(false);
        expect(places).toEqual([
            { from: 2, to: 3.3 },
            { from: 9, to: 9.7 },
        ]);
    });
});

/**
 * The two takes of WM 225, which agree to the millisecond on all but eight notes and part of the
 * pedalling between 104 s and 124 s, and once at the end.
 */
describe('the published reconstruction', () => {
    it('finds the eight notes and the pedalling its takes differ in', () => {
        const mei = readFileSync(publishedPath('mei'), 'utf-8');
        const movement = convertMeiToMsm(performanceReading(mei))[0];
        if (!movement) throw new Error('no movement');
        const recorded = asMSM(mei, movement.msm, movement.graces);
        const readings = [...recorded.sources()];

        const { notes, places } = timingDifferences(recorded.allNotes, recorded.pedals, readings, new Map());

        expect([...notes].filter(([, difference]) => difference.differs).map(([id]) => id).sort()).toEqual([
            'n1diq0re', 'n1dkdu1', 'n1qopko1-rend2', 'n1tx276h', 'n1w4q0p7', 'n2oaybz', 'nh1xkvc', 'nvlszd',
        ]);
        expect(places.length).toBeGreaterThan(7);
        expect(places.length).toBeLessThan(15);
    });

    it('finds the takes striking a third of its notes at one velocity', () => {
        const mei = readFileSync(publishedPath('mei'), 'utf-8');
        const movement = convertMeiToMsm(performanceReading(mei))[0];
        if (!movement) throw new Error('no movement');
        const recorded = asMSM(mei, movement.msm, movement.graces);
        const readings = [...recorded.sources()];

        const notes = [...Map.groupBy(recorded.allNotes, note => note['xml:id']).values()];
        expect(notes).toHaveLength(450);
        expect(notes.filter(rows => velocitiesAgree(rows, readings))).toHaveLength(158);
    });
});
