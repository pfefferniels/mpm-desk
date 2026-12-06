import { describe, expect, it } from 'vitest';
import { selectNotes, selectorWords } from './selection';

const DATES: Record<string, number> = { a: 720, b: 1440, c: 2880 };
const dateOf = (id: string): number | undefined => DATES[id];

const plain = { metaKey: false, shiftKey: false };
const cmd = { metaKey: true, shiftKey: false };
const shift = { metaKey: false, shiftKey: true };

describe('the three clicks on notes both desks share', () => {
    it('takes the notes clicked, and nothing else, on a plain click', () => {
        expect(selectNotes(undefined, { ids: ['a'], date: 720 }, plain, dateOf)).toEqual({ noteIDs: ['a'] });
        expect(selectNotes({ noteIDs: ['b'] }, { ids: ['a'], date: 720 }, plain, dateOf)).toEqual({
            noteIDs: ['a'],
        });
        expect(selectNotes({ from: 0, to: 2880 }, { ids: ['a'], date: 720 }, plain, dateOf)).toEqual({
            noteIDs: ['a'],
        });
    });

    it('adds to the list on a cmd click, and takes back out what is all in it already', () => {
        expect(selectNotes({ noteIDs: ['a'] }, { ids: ['b', 'c'], date: 1440 }, cmd, dateOf)).toEqual({
            noteIDs: ['a', 'b', 'c'],
        });
        expect(selectNotes({ noteIDs: ['a', 'b'] }, { ids: ['b'], date: 1440 }, cmd, dateOf)).toEqual({
            noteIDs: ['a'],
        });
        // Only some of a chord in the list: the click adds the rest rather than taking any out.
        expect(selectNotes({ noteIDs: ['a', 'b'] }, { ids: ['b', 'c'], date: 1440 }, cmd, dateOf)).toEqual({
            noteIDs: ['a', 'b', 'c'],
        });
    });

    it('starts a list of its own on a cmd click over a stretch', () => {
        expect(selectNotes({ from: 0, to: 1440 }, { ids: ['c'], date: 2880 }, cmd, dateOf)).toEqual({
            noteIDs: ['c'],
        });
    });

    it('reaches from a list to the click on a shift click, whichever way it reaches', () => {
        expect(selectNotes({ noteIDs: ['a', 'b'] }, { ids: ['c'], date: 2880 }, shift, dateOf)).toEqual({
            from: 720,
            to: 2880,
        });
        expect(selectNotes({ noteIDs: ['c'] }, { ids: ['a'], date: 720 }, shift, dateOf)).toEqual({
            from: 720,
            to: 2880,
        });
    });

    it('moves the nearer end of a stretch on a shift click', () => {
        expect(selectNotes({ from: 720, to: 2880 }, { ids: ['b'], date: 1440 }, shift, dateOf)).toEqual({
            from: 1440,
            to: 2880,
        });
        expect(selectNotes({ from: 720, to: 2880 }, { ids: ['b'], date: 2160 }, shift, dateOf)).toEqual({
            from: 720,
            to: 2160,
        });
    });

    it('lets a shift click stand on its own where the list has nothing to reach from', () => {
        expect(selectNotes({ noteIDs: [] }, { ids: ['a'], date: 720 }, shift, dateOf)).toEqual({
            noteIDs: ['a'],
        });
        expect(selectNotes({ noteIDs: ['unknown'] }, { ids: ['a'], date: 720 }, shift, dateOf)).toEqual({
            noteIDs: ['a'],
        });
    });

    it('hands back a list of its own rather than the one it was given', () => {
        const ids = ['a'];
        const next = selectNotes(undefined, { ids, date: 720 }, plain, dateOf);
        expect('noteIDs' in next && next.noteIDs).not.toBe(ids);
    });
});

describe('a selector in words', () => {
    it('counts notes and pedals', () => {
        expect(selectorWords({ noteIDs: ['a'] })).toBe('1 note');
        expect(selectorWords({ noteIDs: ['a', 'b', 'c'] })).toBe('3 notes');
        expect(selectorWords({ pedalIDs: ['p1', 'p2'] })).toBe('2 pedals');
    });

    it('names a stretch by its ticks, and one tick as one', () => {
        expect(selectorWords({ from: 720, to: 1440 })).toBe('ticks 720–1440');
        expect(selectorWords({ from: 720, to: 720 })).toBe('tick 720');
    });

    it('says nothing of a selector that names nothing', () => {
        expect(selectorWords({})).toBeUndefined();
    });
});
