import { describe, expect, it } from 'vitest';
import type { Reach } from '../place';
import { heardAt, tickAt } from './now';

/** Quarters at 500 ms each; a chord of two on the third. */
const notes = [
    { id: 'a', date: 0, mpm: { ms: 0 } },
    { id: 'b', date: 720, mpm: { ms: 500 } },
    { id: 'c', date: 1440, mpm: { ms: 1000 } },
    { id: 'd', date: 1440, mpm: { ms: 1000 } },
    { id: 'e', date: 2160, mpm: { ms: 1500 } },
];

describe('where the line is in the score', () => {
    it('is the onset of the last note struck by then', () => {
        expect(tickAt(-10, notes, null)).toBeNull();
        expect(tickAt(0, notes, null)).toBe(0);
        expect(tickAt(999, notes, null)).toBe(720);
        expect(tickAt(1200, notes, null)).toBe(1440);
        expect(tickAt(9000, notes, null)).toBe(2160);
    });

    it('goes by the notes moved, where a rendering moved some, and by no other', () => {
        const moved = new Map([
            ['c', { ms: 1000, msEnd: 1400, velocity: 60 }],
            ['e', { ms: 2400, msEnd: 2800, velocity: 60 }],
        ]);
        expect(tickAt(500, notes, moved)).toBeNull();
        expect(tickAt(2000, notes, moved)).toBe(1440);
        expect(tickAt(2400, notes, moved)).toBe(2160);
    });
});

describe('the calls heard there', () => {
    const reaches = new Map<string, Reach>([
        ['tempo', { from: 0, to: 1440 }],
        ['dynamics', { from: 720, to: 2880 }],
        ['accent', { from: 1440, to: null }],
        ['nowhere', null],
    ]);
    const ids = ['tempo', 'dynamics', 'accent', 'nowhere', 'unknown'];

    it('are those whose stretch holds it, and one at a moment on the chord there', () => {
        expect(heardAt(0, ids, reaches)).toEqual(['tempo']);
        expect(heardAt(720, ids, reaches)).toEqual(['tempo', 'dynamics']);
        expect(heardAt(1440, ids, reaches)).toEqual(['dynamics', 'accent']);
        expect(heardAt(2160, ids, reaches)).toEqual(['dynamics']);
    });

    it('are none before the first note', () => {
        expect(heardAt(null, ids, reaches)).toEqual([]);
    });
});
