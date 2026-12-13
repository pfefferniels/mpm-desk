import { describe, expect, it } from 'vitest';
import { gutterOf, heightOf, nameOf, notationOf, octavesOf, pitchedOf, rowsOf, writtenOf, yOf } from './rows';

/** Two hands that meet on middle C: C4 to A5, and F2 to C4, as the score spells them. */
const piece = [
    { id: 't-low', pitch: 60, letter: 'c', alter: 0 },
    { id: 't-high', pitch: 81, letter: 'a', alter: 0 },
    { id: 'b-low', pitch: 41, letter: 'f', alter: 0 },
    { id: 'b-high', pitch: 60, letter: 'c', alter: 0 },
];
const { reach } = notationOf(piece);

describe('the rows of a roll', () => {
    it('gives a row to every staff position the notes reach', () => {
        expect(rowsOf({ top: 0, room: 400, reach })).toMatchObject({ low: 17, high: 40 });
        expect(heightOf(reach, 1)).toBe(24);
    });

    it('shares the room out among the rows, as tall as `most` allows, and what is left above and below', () => {
        const rows = rowsOf({ top: 30, room: 480, reach, most: 12 });
        expect(rows.rowHeight).toBe(12);
        expect(rows.pad).toBe((480 - 24 * 12) / 2);
        expect(yOf(rows, rows.high) - rows.rowHeight / 2).toBe(30 + rows.pad);
        expect(yOf(rows, rows.low) + rows.rowHeight / 2).toBeCloseTo(30 + 480 - rows.pad, 10);
        // Too little room, and the rows keep to `least` and run past it.
        expect(rowsOf({ top: 0, room: 24, reach, least: 3 })).toMatchObject({ rowHeight: 3, pad: 0 });
    });

    it('puts a C sharp on the row of its C', () => {
        const notation = notationOf([...piece, { id: 'sharp', pitch: 61, letter: 'c', alter: 1 }]);
        const sharp = writtenOf(notation, { id: 'sharp', pitch: 61 });
        const c = writtenOf(notation, { id: 't-low', pitch: 60 });
        expect(sharp.step).toBe(c.step);
    });

    it('spells a note it was never told of in the key', () => {
        const flats = notationOf([
            { id: 'b-flat', pitch: 70, letter: 'b', alter: -1 },
            { id: 'e-flat', pitch: 63, letter: 'e', alter: -1 },
        ]);
        expect(writtenOf(flats, { id: 'unknown', pitch: 68 })).toMatchObject({ letter: 'a', alter: -1, step: 33 });
    });

    it('names every C it runs a line under', () => {
        expect(octavesOf(rowsOf({ top: 0, room: 400, reach })).map(({ name }) => name)).toEqual(['C3', 'C4', 'C5']);
    });
});

describe('a note of the alignment', () => {
    it('is written as the score spells it, whatever case its letter is given in', () => {
        expect(pitchedOf({ 'xml:id': 'n', 'midi.pitch': 61, pitchname: 'C', accidentals: 1 })).toEqual({
            id: 'n',
            pitch: 61,
            letter: 'c',
            alter: 1,
        });
    });
});

describe('the gutter beside a roll', () => {
    it('is wide enough for the name of a C, and for the key signature as well', () => {
        const sharps = notationOf(
            ['f', 'c', 'g', 'd', 'a', 'e', 'b'].map((letter, i) => ({ id: letter, pitch: [66, 61, 68, 63, 70, 65, 72][i]!, letter, alter: 1 })),
        ).signature;
        expect(sharps.size).toBe(7);
        expect(gutterOf(new Map())).toBe(34);
        expect(gutterOf(sharps)).toBeGreaterThan(34);
    });
});

describe('nameOf', () => {
    const named = (letter: string, alter: number, pitch: number) => nameOf(writtenOf(notationOf([{ id: 'n', pitch, letter, alter }]), { id: 'n', pitch }));

    it('names a note as it is written, middle C being C4', () => {
        expect(named('c', 0, 60)).toBe('C4');
        expect(named('f', 1, 54)).toBe('F♯3');
        expect(named('e', -1, 75)).toBe('E♭5');
        expect(named('g', 2, 69)).toBe('G♯♯4');
    });

    it('counts the octave by the letter, as the Cs are counted', () => {
        expect(named('c', -1, 59)).toBe('C♭4');
        expect(named('b', 1, 60)).toBe('B♯3');
    });
});
