/**
 * The published reconstruction as the describe desk draws it: every note and grace note written
 * as the score spells it, against the key signature the score has, and the accidentals that are
 * drawn the score's own. What the roll would draw wrong here, a reader of Träumerei would see.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { describe as runDescription, type DescriptionRun } from '../../../fitting/description/index';
import { loadPublished, type Published } from '../../../../tests/fitting/description/published';
import { groundOf, notesOf, scaleOf, spellingOf } from '../adapter';
import { notationOf } from './geometry';
import { accidentalOf, writes } from './staff';
import type { RollGrace, RollNote } from './types';

let published: Published;
let run: DescriptionRun;
let notes: RollNote[];
let graces: readonly RollGrace[];

beforeAll(() => {
    published = loadPublished();
    run = runDescription(published.alignment, published.work.provenance);
    notes = notesOf(run.roll, spellingOf(published.alignment), scaleOf(published.work.provenance), null);
    graces = groundOf(run.roll, published.alignment).graces;
});

describe('the published reconstruction on the describe roll', () => {
    it('has a spelling from the score for every note and grace note it draws, and each sounds its key', () => {
        expect(notes.length).toBeGreaterThan(400);
        expect(graces.length).toBeGreaterThan(0);
        for (const note of [...notes, ...graces]) {
            expect(note.letter, `${note.id} is not spelled by the score`).toBeDefined();
            expect(writes({ letter: note.letter ?? '', alter: note.alter ?? NaN, pitch: note.pitch }), `${note.id} is spelled as another key`).toBe(true);
        }
    });

    it('is in F major', () => {
        expect([...notationOf(notes, graces).signature]).toEqual([['b', -1]]);
    });

    it('writes the C sharp grace note before bar 6 as a C sharp, with its sharp', () => {
        const { written, signature } = notationOf(notes, graces);
        const sharp = graces.filter((grace) => grace.pitch === 49);
        expect(sharp.length).toBeGreaterThan(0);
        for (const grace of sharp) {
            expect(written.get(grace.id)).toMatchObject({ letter: 'c', alter: 1, step: 21 });
            expect(accidentalOf(written.get(grace.id)!, signature)).toBe(1);
        }
    });

    it('marks exactly the notes the score writes off the key: the B naturals, the E and A flats, the C and F sharps', () => {
        const { written, signature } = notationOf(notes, graces);
        const marked = new Map<string, number>();
        for (const note of notes) {
            const accidental = accidentalOf(written.get(note.id)!, signature);
            if (accidental === null) continue;
            const name = `${note.letter ?? ''}${['♭', '♮', '♯'][accidental + 1]}`;
            marked.set(name, (marked.get(name) ?? 0) + 1);
        }
        expect([...marked.keys()].sort()).toEqual(['a♭', 'b♮', 'c♯', 'e♭', 'f♯']);
    });
});
