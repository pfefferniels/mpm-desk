import { describe, expect, it } from 'vitest';
import { groundOf, notesOf, spellingOf } from './adapter';
import type { AlignedGrace } from '../../fitting/alignment';
import type { Roll, RollNote as Laid } from '../../fitting/description/client';

/** A note of a run: sounding from 1000 to 1900 ms at `velocity`. */
const laid = (id: string, velocity: number): Laid => {
    const sounds = { ms: 1000, msEnd: 1900, velocity };
    return { id, part: 1, pitch: 60, date: 0, duration: 720, ...sounds, mpm: sounds, late: 0, longMs: 0, loud: 0 };
};

describe('how a note is written', () => {
    it('is the score\'s spelling, where the score has the note', () => {
        const spelling = spellingOf({ allNotes: [{ 'xml:id': 'a', pitchname: 'c', accidentals: 1 }] as never });
        const [spelled, unspelled] = notesOf({ notes: [{ ...laid('a', 40), pitch: 61 }, laid('b', 40)] }, spelling, null);
        expect(spelled).toMatchObject({ letter: 'c', alter: 1 });
        // A note the score does not spell is left for the roll to spell in the key, not taken for a C.
        expect(unspelled.letter).toBeUndefined();
        expect(unspelled.alter).toBeUndefined();
    });

    it('is the score\'s spelling for a grace note too: the key would write a C sharp in F major as a D flat', () => {
        const grace = { 'xml:id': 'g', pitchname: 'c', accidentals: 1 } as AlignedGrace;
        const roll = {
            graces: [{ id: 'g', group: 'gg', principal: 'p', pitch: 49, ms: 900, velocity: 40 }],
            pedals: { played: [], mpm: [] },
            beats: [],
            assumed: { tempo: [], level: null, levelDates: [] },
            timeSignatures: [],
            end: 0,
        } as unknown as Roll;
        expect(groundOf(roll, { graces: [grace] }).graces).toEqual([{ id: 'g', pitch: 49, letter: 'c', alter: 1, ms: 900 }]);
        expect(groundOf(roll, { graces: [] }).graces).toEqual([{ id: 'g', pitch: 49, ms: 900 }]);
    });
});
