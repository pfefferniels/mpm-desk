/**
 * What a passage of a version is: which notes, how they are handed to the piano, and which bars a
 * selection is played in.
 */
import { describe, expect, it } from 'vitest';
import { addAbsoluteTime } from 'react-pianosound';
import type { AlignedNote, AlignedPedal } from '../../fitting/alignment';
import { fileOf, heardOf, passageAround, passageWords, stretchOf, type HeardNote } from './versions';

const aligned = (id: string, date: number, ms: number, length: number, velocity: number, pitch = 60) =>
    ({
        'xml:id': id,
        date,
        'midi.pitch': pitch,
        velocity,
        'milliseconds.date': ms,
        'milliseconds.date.end': ms + length,
    }) as AlignedNote;

const heard = (id: string, date: number, onsetMs: number, pitch = 60): HeardNote => ({
    id,
    date,
    pitch,
    onsetMs,
    offsetMs: onsetMs + 400,
    velocity: 64,
});

/** 4/4 at 720 to the quarter: a bar of 2880 ticks. */
const common = [{ date: 0, numerator: 4, denominator: 4 }];

describe('a version as the piano is handed it', () => {
    it('leaves out a note the recording never sounded, and keeps velocities strikable', () => {
        const { notes } = heardOf(
            [aligned('a', 0, 0, 300, 0), aligned('b', 720, NaN, NaN, 50), aligned('c', 1440, 1000, 300, 140)],
            [],
        );
        expect(notes.map(({ id, velocity }) => `${id} ${String(velocity)}`)).toEqual(['a 1', 'c 127']);
    });

    it('cuts a note short where its key is struck again before it is released', () => {
        const { notes } = heardOf([aligned('a', 0, 0, 1000, 60), aligned('b', 720, 500, 300, 60)], []);
        expect(notes.map((note) => note.offsetMs)).toEqual([500, 800]);
    });

    it('keeps the line a press drew', () => {
        const travel = [
            { ms: 0, position: 1 },
            { ms: 400, position: 0 },
        ];
        const press = {
            'xml:id': 'p',
            type: 'sustain',
            'milliseconds.date': 100,
            'milliseconds.date.end': 500,
            travel,
        } as AlignedPedal;
        expect(heardOf([], [press]).pedals).toEqual([{ type: 'sustain', onsetMs: 100, durationMs: 400, travel }]);
    });
});

describe('the bars a selection is played in', () => {
    it('runs from the bar of the earliest date to the downbeat after the bar of the latest', () => {
        expect(passageAround([3600, 4320], common)).toEqual({ from: 2880, to: 5760, bars: { first: 2, last: 2 } });
        expect(passageAround([4320, 1440], common)).toEqual({ from: 0, to: 5760, bars: { first: 1, last: 2 } });
        expect(passageWords(passageAround([3600], common))).toBe('bar 2');
        expect(passageWords(passageAround([0, 3600], common))).toBe('bars 1–2');
    });

    it('counts an upbeat as bar 0', () => {
        const upbeat = [
            { date: 0, numerator: 1, denominator: 4 },
            { date: 720, numerator: 4, denominator: 4 },
        ];
        expect(passageAround([360], upbeat)).toEqual({ from: 0, to: 720, bars: { first: 0, last: 0 } });
    });

    it('plays the dates selected where the score states no metre, and the whole piece for none', () => {
        expect(passageAround([720, 1440], [])).toEqual({ from: 720, to: 1440 });
        expect(passageWords({ from: 720, to: 1440 })).toBe('ticks 720–1440');
        expect(passageAround([], common)).toBeNull();
        expect(passageWords(null)).toBe('the whole piece');
    });
});

describe('what a version plays of a passage', () => {
    const notes = [heard('a', 0, 1000), heard('b', 2880, 3000), heard('c', 5760, 5000)];

    it('is its notes at the dates of the passage, from a little before the first', () => {
        const stretch = stretchOf({ notes }, { from: 2880, to: 5760 });
        expect(stretch?.notes.map((note) => note.id)).toEqual(['b', 'c']);
        expect(stretch).toMatchObject({ fromMs: 2940, lastOnsetMs: 5000, endMs: 5400 });
        expect(stretchOf({ notes }, { from: 100, to: 200 })).toBeNull();
        expect(stretchOf({ notes }, null)?.notes).toHaveLength(3);
    });

    it('is handed over from its own start, and leaves out a note of another bar struck meanwhile', () => {
        // Stitched from two readings: a note of the first bar struck between those of the second.
        const stitched = [...notes, heard('x', 0, 4000, 72)];
        const stretch = stretchOf({ notes: stitched }, { from: 2880, to: 5760 });
        if (!stretch) throw new Error('no stretch');
        const struck = addAbsoluteTime(fileOf({ pedals: [] }, stretch)).flatMap((event) =>
            event.type === 'channel' && event.subtype === 'noteOn' ? [`${String(event.abs)} ${String(event.noteNumber)}`] : [],
        );
        expect(struck).toEqual(['60 60', '2060 60']);
    });
});
