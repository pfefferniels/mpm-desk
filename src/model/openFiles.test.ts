import { describe, expect, it } from 'vitest';
import { planOpen } from './openFiles';

const files = (...names: string[]) => names.map((name) => ({ name }));

describe('opening picked files', () => {
    it('opens a score and its work JSON together, with the recordings of it', () => {
        expect(planOpen(files('take 1.MID', 'work.json', 'transcription.mei'), false)).toEqual({
            mei: { name: 'transcription.mei' },
            work: { name: 'work.json' },
            recordings: [{ name: 'take 1.MID' }],
        });
    });

    it('opens a work JSON alone against the score already open', () => {
        expect(planOpen(files('work.json'), true)).toEqual({
            mei: undefined,
            work: { name: 'work.json' },
            recordings: [],
        });
    });

    it('refuses a work JSON, or a recording, with no score to go with it', () => {
        expect(planOpen(files('work.json'), false)).toEqual({
            problem: 'work.json needs its score: pick the .mei along with it.',
        });
        expect(planOpen(files('take.mid'), false)).toEqual({
            problem: 'take.mid needs its score: pick the .mei along with it.',
        });
    });

    it('opens a zip alone, and only alone', () => {
        expect(planOpen(files('project.zip'), false)).toEqual({
            zip: { name: 'project.zip' },
            recordings: [],
        });
        expect(planOpen(files('project.zip', 'work.json'), true)).toEqual({
            problem: 'project.zip is a whole project: open it on its own.',
        });
    });

    it('takes one score and one work at a time', () => {
        expect(planOpen(files('a.mei', 'b.xml'), false)).toEqual({
            problem: 'Open one score at a time.',
        });
        expect(planOpen(files('a.mei', 'a.json', 'b.json'), false)).toEqual({
            problem: 'Open one work JSON at a time.',
        });
    });

    it('names what it cannot open', () => {
        expect(planOpen(files('a.mei', 'notes.txt'), false)).toEqual({
            problem: 'Cannot open notes.txt — expected a .zip, .mei, .xml, .json or .mid.',
        });
    });
});
