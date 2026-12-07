import { describe, expect, it } from 'vitest';
import { accidentalOf, signatureOf, spell, stepOf, writes } from './staff';

/** A natural, by letter and MIDI pitch. */
const natural = (letter: string, pitch: number) => ({ letter, alter: 0, pitch });

describe('stepOf', () => {
    it('puts middle C at 28', () => {
        expect(stepOf(natural('c', 60))).toBe(28);
    });

    it('puts the lines of the treble staff on E G B D F, at 30 to 38', () => {
        const lines = [natural('e', 64), natural('g', 67), natural('b', 71), natural('d', 74), natural('f', 77)];
        expect(lines.map(stepOf)).toEqual([30, 32, 34, 36, 38]);
    });

    it('puts the lines of the bass staff on G B D F A, at 18 to 26, with no break before the treble', () => {
        const lines = [natural('g', 43), natural('b', 47), natural('d', 50), natural('f', 53), natural('a', 57)];
        expect(lines.map(stepOf)).toEqual([18, 20, 22, 24, 26]);
        expect([natural('a', 57), natural('b', 59), natural('c', 60), natural('d', 62), natural('e', 64)].map(stepOf)).toEqual([26, 27, 28, 29, 30]);
    });

    it('puts the spaces between them, on odd numbers', () => {
        // F A C E, the spaces of the treble staff
        expect([natural('f', 65), natural('a', 69), natural('c', 72), natural('e', 76)].map(stepOf)).toEqual([31, 33, 35, 37]);
    });

    it('goes by the letter, not by the key that is struck', () => {
        // The same key, written three ways, sits in three places.
        expect(stepOf({ letter: 'c', alter: 1, pitch: 61 })).toBe(28);
        expect(stepOf({ letter: 'd', alter: -1, pitch: 61 })).toBe(29);
        expect(stepOf({ letter: 'b', alter: 2, pitch: 61 })).toBe(27);
    });

    it('keeps a note in its own octave when its accidental takes it across a C', () => {
        // C flat is the key of B, and still written on C; B sharp is the key of C, and still on B.
        expect(stepOf({ letter: 'c', alter: -1, pitch: 59 })).toBe(28);
        expect(stepOf({ letter: 'b', alter: 1, pitch: 60 })).toBe(27);
    });

    it('moves seven positions with every octave', () => {
        expect(stepOf(natural('a', 81)) - stepOf(natural('a', 69))).toBe(7);
        expect(stepOf(natural('a', 21))).toBe(5);
    });
});

describe('writes', () => {
    it('holds a spelling that sounds the key', () => {
        expect(writes({ letter: 'c', alter: 1, pitch: 61 })).toBe(true);
        expect(writes({ letter: 'd', alter: -1, pitch: 61 })).toBe(true);
        expect(writes({ letter: 'c', alter: -1, pitch: 59 })).toBe(true);
        expect(writes({ letter: 'b', alter: 1, pitch: 72 })).toBe(true);
    });

    it('refuses one that sounds another key, and a letter that is none', () => {
        expect(writes({ letter: 'c', alter: 0, pitch: 61 })).toBe(false);
        expect(writes({ letter: 'd', alter: 1, pitch: 61 })).toBe(false);
        expect(writes({ letter: '', alter: 0, pitch: 60 })).toBe(false);
        expect(writes({ letter: 'h', alter: 0, pitch: 71 })).toBe(false);
    });
});

describe('signatureOf', () => {
    const notes = (letter: string, alters: number[]) => alters.map((alter) => ({ letter, alter }));

    it('reads the signature that leaves the fewest notes to be marked', () => {
        const signature = signatureOf([...notes('b', [-1, -1, -1, 0]), ...notes('e', [-1, -1]), ...notes('f', [0, 0, 0])]);
        expect([...signature]).toEqual([
            ['b', -1],
            ['e', -1],
        ]);
    });

    it('is always a signature a score could have', () => {
        // A minor's raised seventh is no key: it is marked, and nothing is put in the signature.
        expect(signatureOf([...notes('g', [1, 1, 1, 0]), ...notes('a', [0, 0, 0]), ...notes('f', [0, 0])]).size).toBe(0);
        // E flat without B flat is none either: the signature that writes the E flats takes the B flat as well.
        expect([...signatureOf([...notes('e', [-1, -1, -1]), ...notes('b', [-1])])]).toEqual([
            ['b', -1],
            ['e', -1],
        ]);
        // And sharps are taken in their own order, from F.
        expect([...signatureOf([...notes('f', [1, 1]), ...notes('c', [1, 1]), ...notes('g', [0, 0, 0])])]).toEqual([
            ['f', 1],
            ['c', 1],
        ]);
    });

    it('leaves out a letter that is only altered now and then', () => {
        expect(signatureOf(notes('f', [1, 0, 0, 1, 0])).size).toBe(0);
        expect(signatureOf(notes('f', [1, 1, 0, 1, 1])).get('f')).toBe(1);
    });

    it('takes the one with fewer accidentals of its own, of two that mark as many notes', () => {
        // A double sharp is marked whatever the signature.
        expect(signatureOf(notes('f', [2, 2])).size).toBe(0);
        expect(signatureOf(notes('c', [0, 0])).size).toBe(0);
    });

    it('is empty for no notes at all', () => {
        expect(signatureOf([]).size).toBe(0);
    });

    it('reads one flat off Schumann\'s Träumerei, as its score spells it', () => {
        // The published reconstruction's 476 notes: B flat throughout, and E flat, A flat, C sharp and F sharp now and then.
        const traumerei = [
            ...notes('a', [...Array<number>(2).fill(-1), ...Array<number>(81).fill(0)]),
            ...notes('b', [...Array<number>(35).fill(-1), ...Array<number>(6).fill(0)]),
            ...notes('c', [...Array<number>(92).fill(0), ...Array<number>(5).fill(1)]),
            ...notes('e', [...Array<number>(6).fill(-1), ...Array<number>(40).fill(0)]),
            ...notes('f', [...Array<number>(88).fill(0), ...Array<number>(7).fill(1)]),
        ];
        expect([...signatureOf(traumerei)]).toEqual([['b', -1]]);
    });
});

describe('spell', () => {
    it('leaves a white key as it is', () => {
        expect(spell(60, new Map())).toEqual({ letter: 'c', alter: 0, pitch: 60 });
        expect(spell(71, new Map([['f', 1]]))).toEqual({ letter: 'b', alter: 0, pitch: 71 });
    });

    it('writes a black key as a flat in a flat key and where there is no key', () => {
        expect(spell(46, new Map([['b', -1]]))).toEqual({ letter: 'b', alter: -1, pitch: 46 });
        expect(spell(61, new Map())).toEqual({ letter: 'd', alter: -1, pitch: 61 });
    });

    it('writes it as a sharp in a sharp key', () => {
        expect(spell(66, new Map([['f', 1]]))).toEqual({ letter: 'f', alter: 1, pitch: 66 });
        expect(spell(61, new Map([['f', 1]]))).toEqual({ letter: 'c', alter: 1, pitch: 61 });
    });

    it('gives a spelling that sits where the pitch does', () => {
        for (let pitch = 21; pitch <= 108; pitch++) {
            const spelled = spell(pitch, new Map());
            expect(spelled.pitch).toBe(pitch);
            expect(stepOf(spelled)).toBeGreaterThanOrEqual(stepOf(spell(pitch - 1, new Map())));
        }
    });
});

describe('accidentalOf', () => {
    const f = new Map([['b', -1]]);

    it('marks a note that departs from the key signature with what it is', () => {
        expect(accidentalOf({ letter: 'c', alter: 1 }, f)).toBe(1);
        expect(accidentalOf({ letter: 'b', alter: 0 }, f)).toBe(0);
        expect(accidentalOf({ letter: 'e', alter: -1 }, f)).toBe(-1);
    });

    it('leaves one that keeps to it unmarked', () => {
        expect(accidentalOf({ letter: 'b', alter: -1 }, f)).toBeNull();
        expect(accidentalOf({ letter: 'c', alter: 0 }, f)).toBeNull();
    });
});
