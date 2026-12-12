import { describe, expect, it } from 'vitest';
import {
    apart,
    barLinesOf,
    beatLinesOf,
    clockOf,
    describedOf,
    frameOf,
    HEAD,
    lastMs,
    loudness,
    msOf,
    notationOf,
    noteAt,
    PEDAL,
    pedalRowsOf,
    pedalY,
    placeNotes,
    rectOf,
    scaleOf,
    solid,
    STAFF_STEP,
    tall,
    TALLEST,
    TOP,
    xOf,
    type Drawing,
    type Frame,
} from './geometry';
import { octavesOf, reachOf, rowOf, yOf } from '../../pitch/rows';
import { accidentalBaseline, accidentalSize } from '../../pitch/smufl';
import type { RollNote, Sounded } from './types';

const LETTERS = ['c', 'd', 'e', 'f', 'g', 'a', 'b'];
const KEYS = [0, 2, 4, 5, 7, 9, 11];

/** A natural note by its staff position (see `stepOf`), sounding for half a second. */
const note = (id: string, hand: 'right' | 'left', step: number, over: Partial<RollNote> = {}): RollNote => {
    const sounded: Sounded = { ms: 1000, msEnd: 1500, velocity: 64 };
    return {
        id,
        part: hand === 'right' ? 1 : 2,
        pitch: (Math.floor(step / 7) + 1) * 12 + KEYS[step % 7],
        letter: LETTERS[step % 7],
        alter: 0,
        date: 0,
        duration: 720,
        played: sounded,
        rendered: sounded,
        ...over,
    };
};

/** Two hands that meet on middle C: C4 to A5 in the right, F2 to C4 in the left. */
const piece = [note('t-low', 'right', 28), note('t-high', 'right', 40), note('b-low', 'left', 17), note('b-high', 'left', 28)];

const frameFor = (notes: readonly RollNote[], height: number, spelled = true, pedalRows = 0): Frame =>
    frameOf({ height, pedalRows, spelled, reach: notationOf(notes, []).reach });

describe('notationOf', () => {
    it('places every note by its spelling, both hands on one system', () => {
        const { written } = notationOf(piece, []);
        expect(written.get('t-low')).toMatchObject({ step: 28, pitch: 60, letter: 'c', alter: 0 });
        expect(written.get('b-high')).toMatchObject({ step: 28, pitch: 60 });
    });

    it('reads the key signature off the notes, and spells a grace note as the score does', () => {
        const flat = (id: string): RollNote => ({ ...note(id, 'right', 34), alter: -1, pitch: 70 });
        // F major, and a C sharp grace note: by the key alone it would be a D flat, a row higher.
        const { signature, written } = notationOf([flat('a'), flat('b')], [{ id: 'g', pitch: 49, letter: 'c', alter: 1, ms: 0 }]);
        expect([...signature]).toEqual([['b', -1]]);
        expect(written.get('g')).toMatchObject({ letter: 'c', alter: 1, step: 21 });
    });

    it('spells in the key a note or a grace note the score does not spell, or spells as another key', () => {
        const flat = (id: string): RollNote => ({ ...note(id, 'right', 34), alter: -1, pitch: 70 });
        const unspelled: RollNote = { ...note('u', 'left', 20), letter: undefined, alter: undefined, pitch: 58 };
        const misspelled: RollNote = { ...note('m', 'left', 21), pitch: 61 };
        const { written } = notationOf([flat('a'), flat('b'), unspelled, misspelled], [{ id: 'g', pitch: 46, ms: 0 }]);
        expect(written.get('u')).toMatchObject({ letter: 'b', alter: -1, step: 27 });
        expect(written.get('m')).toMatchObject({ letter: 'd', alter: -1, step: 29 });
        expect(written.get('g')).toMatchObject({ letter: 'b', alter: -1, step: 20 });
    });

    it('reads the signature off what the score spells, and not off what the roll had to spell itself', () => {
        const sharp = (id: string): RollNote => ({ ...note(id, 'right', 31), alter: 1, pitch: 66 });
        const unspelled = (id: string, pitch: number): RollNote => ({ ...note(id, 'left', 20), letter: undefined, alter: undefined, pitch });
        const { signature } = notationOf([sharp('a'), sharp('b'), unspelled('u1', 58), unspelled('u2', 58), unspelled('u3', 58)], []);
        expect([...signature]).toEqual([['f', 1]]);
    });
});

describe('reachOf', () => {
    it('reaches from the lowest staff position written on to the highest', () => {
        const { reach } = notationOf(piece, []);
        expect(reach.steps).toEqual([17, 40]);
        expect(reach.keys).toEqual([41, 81]);
    });

    it('stands on middle C where nothing is written', () => {
        expect(reachOf([])).toEqual({ keys: [60, 60], steps: [28, 28] });
    });
});

describe('frameOf, by spelling', () => {
    it('never gives a staff position more than its 8.5 pixels', () => {
        for (const height of [200, 300, 500, 800, 1600]) {
            expect(frameFor(piece, height).rowHeight).toBeLessThanOrEqual(STAFF_STEP);
        }
        expect(frameFor(piece, 1600).rowHeight).toBe(STAFF_STEP);
    });

    it('makes the positions smaller where the height is short, and never smaller than three pixels', () => {
        const short = frameFor(piece, 200);
        expect(short.rowHeight).toBeLessThan(STAFF_STEP);
        expect(short.rowHeight).toBeGreaterThanOrEqual(3);
        expect(frameFor(piece, 60).rowHeight).toBe(3);
    });

    it('gives a row to every position from the lowest written to the highest, and nothing more', () => {
        const frame = frameFor(piece, 800);
        expect([frame.low, frame.high]).toEqual([17, 40]);
    });

    it('draws a key in one place, whichever hand plays it', () => {
        const frame = frameFor(piece, 800);
        const { written } = notationOf(piece, []);
        // Both are middle C.
        expect(rowOf(frame, written.get('t-low')!)).toBe(28);
        expect(rowOf(frame, written.get('b-high')!)).toBe(28);
    });

    it('keeps every step the same height, with no break between the staves', () => {
        const frame = frameFor(piece, 800);
        for (let row = frame.low; row < frame.high; row++) expect(yOf(frame, row) - yOf(frame, row + 1)).toBeCloseTo(frame.rowHeight, 10);
    });

    it('shares the height that is left above and below the rows', () => {
        const roomy = frameFor(piece, 700);
        expect(roomy.pad).toBeGreaterThan(0);
        const rows = roomy.high - roomy.low + 1;
        expect(rows * roomy.rowHeight + 2 * roomy.pad).toBeCloseTo(roomy.bottom - roomy.top - HEAD, 6);
        // And where the rows are as small as they go, nothing is left over to share.
        expect(frameFor(piece, 60).pad).toBe(0);
    });

    it('draws a note at the level a little taller than its row', () => {
        const frame = frameFor(piece, 800);
        expect(frame.unit).toBeCloseTo(frame.rowHeight * 1.15, 10);
    });

    it('puts the top row under the room for the remarks and the bottom row over the pedals', () => {
        const frame = frameFor(piece, 700, true, 2);
        expect(frame.top).toBe(TOP);
        expect(frame.bottom).toBe(700 - 8 - 2 * (PEDAL + 4));
        expect(yOf(frame, frame.high) - frame.rowHeight / 2).toBeCloseTo(frame.top + HEAD + frame.pad, 6);
        expect(yOf(frame, frame.low) + frame.rowHeight / 2).toBeCloseTo(frame.bottom - frame.pad, 6);
        expect(pedalY(frame, 0)).toBe(frame.bottom + 6);
        expect(pedalY(frame, 1) - pedalY(frame, 0)).toBe(PEDAL + 4);
    });

    it('runs a line under every C, and names it', () => {
        const frame = frameFor(piece, 800);
        expect(octavesOf(frame)).toEqual([
            { row: 21, name: 'C3' },
            { row: 28, name: 'C4' },
            { row: 35, name: 'C5' },
        ]);
    });
});

describe('frameOf, key by key', () => {
    it('gives every key from the lowest to the highest a row, and the rows the height', () => {
        const frame = frameFor(piece, 600, false);
        expect([frame.low, frame.high]).toEqual([41, 81]);
        expect(frame.rowHeight * (81 - 41 + 1)).toBeCloseTo(frame.bottom - frame.top - HEAD, 6);
        expect(frame.unit).toBe(frame.rowHeight);
    });

    it('draws a note in the row of its key, whichever hand plays it', () => {
        const frame = frameFor(piece, 600, false);
        const { written } = notationOf(piece, []);
        expect(rowOf(frame, written.get('t-low')!)).toBe(60);
        expect(rowOf(frame, written.get('b-high')!)).toBe(60);
        expect(yOf(frame, 61)).toBeLessThan(yOf(frame, 60));
    });

    it('runs a line under every C, and names it', () => {
        expect(octavesOf(frameFor(piece, 600, false))).toEqual([
            { row: 48, name: 'C3' },
            { row: 60, name: 'C4' },
            { row: 72, name: 'C5' },
        ]);
    });
});

describe('the loudness scale', () => {
    // A recording whose median velocity is 40 and whose loudest notes are at 80.
    const velocities = [...Array.from({ length: 49 }, (_, i) => 30 + (i % 11)), ...Array.from({ length: 49 }, (_, i) => 40 + (i % 11)), 80, 80, 80];
    const scale = scaleOf(velocities);
    const frame = frameFor(piece, 800);

    it('takes the median velocity of the notes as played for one unit', () => {
        expect(scale.level).toBe(40);
        expect(loudness(scale, 40)).toBe(0);
        expect(tall(frame, scale, 1, 40)).toBeCloseTo(frame.unit, 10);
    });

    it('puts the 98th percentile two units of loudness over the median', () => {
        expect(loudness(scale, 80)).toBeCloseTo(2, 10);
    });

    it('draws a note at velocity 127 the tallest, its height logarithmic in the velocity', () => {
        expect(tall(frame, scale, 1, 127)).toBeCloseTo(TALLEST * frame.unit, 10);
        const doubling = tall(frame, scale, 1, 80) - tall(frame, scale, 1, 40);
        expect(tall(frame, scale, 1, 120) - tall(frame, scale, 1, 60)).toBeCloseTo(doubling, 10);
    });

    it('draws a roll played within a narrow range, exaggerated, with no note too tall and the louder ever taller', () => {
        // Half the notes within a few of 37, the loudest at 50: the loudness scale rises steeply.
        const narrow = scaleOf(Array.from({ length: 100 }, (_, i) => (i < 98 ? 30 + i * 0.2 : 50)));
        expect(loudness(narrow, 127)).toBeGreaterThan(8);
        const heights = [37, 50, 63, 80, 100, 127].map((velocity) => tall(frame, narrow, 1, velocity));
        heights.forEach((height, k) => {
            expect(height).toBeLessThanOrEqual(TALLEST * frame.unit + 1e-9);
            if (k > 0) expect(height).toBeGreaterThan(heights[k - 1]);
        });
    });

    it('is logarithmic: every doubling of the velocity adds the same', () => {
        expect(loudness(scale, 80) - loudness(scale, 40)).toBeCloseTo(loudness(scale, 40) - loudness(scale, 20), 10);
        expect(loudness(scale, 20)).toBeCloseTo(-loudness(scale, 80), 10);
    });

    it('never lets a louder note be lower or paler than a softer one', () => {
        for (let velocity = 1; velocity < 127; velocity++) {
            expect(loudness(scale, velocity + 1)).toBeGreaterThan(loudness(scale, velocity));
            expect(tall(frame, scale, 1, velocity + 1)).toBeGreaterThanOrEqual(tall(frame, scale, 1, velocity));
            expect(solid(scale, velocity + 1)).toBeGreaterThanOrEqual(solid(scale, velocity));
        }
        expect(tall(frame, scale, 1, 60)).toBeGreaterThan(tall(frame, scale, 1, 45));
        expect(solid(scale, 60)).toBeGreaterThan(solid(scale, 45));
    });

    it('keeps a note between a sliver and the tallest, and between pale and solid', () => {
        expect(tall(frame, scale, 1, 0.001)).toBeCloseTo(0.3 * frame.unit, 10);
        expect(tall(frame, scale, 1, 1e6)).toBeCloseTo(TALLEST * frame.unit, 10);
        expect(solid(scale, 1)).toBe(0.3);
        expect(solid(scale, 127)).toBe(1);
        expect(solid(scale, 40)).toBeCloseTo(0.7, 10);
    });

    it('lets the gain say how much taller a louder note is, and leaves the level alone', () => {
        const over = (gain: number, velocity: number) => tall(frame, scale, gain, velocity) / frame.unit - 1;
        expect(over(0.5, 80)).toBeCloseTo(over(1, 80) / 2, 10);
        expect(over(2, 80)).toBeCloseTo(2 * over(1, 80), 10);
        expect(over(2, 127)).toBeCloseTo(2 * (TALLEST - 1), 10);
        expect(tall(frame, scale, 2, 40)).toBeCloseTo(frame.unit, 10);
        // The opacity does not follow the gain.
        expect(solid(scale, 80)).toBeCloseTo(1, 10);
    });

    it('still has a scale for a recording at one level, or with no notes at all', () => {
        const flat = scaleOf([50, 50, 50]);
        expect(loudness(flat, 50)).toBe(0);
        expect(Number.isFinite(loudness(flat, 100))).toBe(true);
        expect(loudness(scaleOf([]), 64)).toBe(0);
    });
});

describe('along the roll', () => {
    it('draws a second as many pixels wide as the zoom says', () => {
        expect(xOf(0, 20)).toBe(0);
        expect(xOf(1000, 20)).toBe(20);
        expect(xOf(2500, 40)).toBe(100);
    });

    it('reads a place back as the moment it shows', () => {
        for (const ms of [0, 1, 999, 123456]) expect(msOf(xOf(ms, 28), 28)).toBeCloseTo(ms, 6);
    });

    it('places a score date between the beats either side of it, and past the last as the last two run', () => {
        const clock = clockOf([
            { date: 0, ms: 1000 },
            { date: 720, ms: 2000 },
            { date: 1440, ms: 4000 },
        ]);
        expect(clock(0)).toBe(1000);
        expect(clock(360)).toBe(1500);
        expect(clock(1080)).toBe(3000);
        expect(clock(2160)).toBe(6000);
        expect(clock(-720)).toBe(0);
    });

    it('takes a date for its own time where there are no beats to place it', () => {
        expect(clockOf([])(500)).toBe(500);
        expect(clockOf([{ date: 0, ms: 300 }])(500)).toBe(300);
    });

    it('ends where the last sound or the last beat does', () => {
        const pedals = { played: [{ kind: 'sustain' as const, ms: 0, msEnd: 9000 }], rendered: [] };
        expect(lastMs(piece, [{ ms: 0 }, { ms: 4000 }], { played: [], rendered: [] })).toBe(4000);
        expect(lastMs([note('a', 'right', 30, { rendered: { ms: 0, msEnd: 7000, velocity: 1 } })], [], { played: [], rendered: [] })).toBe(7000);
        expect(lastMs(piece, [{ ms: 4000 }], pedals)).toBe(9000);
    });
});

describe('the bar and beat lines', () => {
    const bars = [
        { n: 1, from: 0, to: 2880 },
        { n: 2, from: 2880, to: 5760 },
        { n: 3, from: 5760, to: 8640 },
    ];
    const beats = Array.from({ length: 13 }, (_, i) => ({ date: i * 720, ms: i * 500 }));
    const xAt = (date: number) => date / 10;

    it('stands a bar line where its first beat falls, and marks it where the tempo is only assumed', () => {
        const lines = barLinesOf(bars, [{ from: 2880, to: 5760 }], xAt);
        expect(lines.map((line) => line.x)).toEqual([0, 288, 576]);
        expect(lines.map((line) => line.assumed)).toEqual([false, true, false]);
    });

    it('leaves out the number of a bar that would run into the one before', () => {
        expect(barLinesOf(bars, [], xAt).map((line) => line.numbered)).toEqual([true, true, true]);
        expect(barLinesOf(bars, [], (date) => date / 200).map((line) => line.numbered)).toEqual([true, false, true]);
    });

    it('leaves out the upbeat\'s 0 rather than the 1 it would crowd, and keeps it where there is room for both', () => {
        const upbeat = [{ n: 0, from: 0, to: 720 }, ...bars.map((bar) => ({ ...bar, from: bar.from + 720, to: bar.to + 720 }))];
        // A quarter of upbeat at 20 px: no room for a number on both lines.
        expect(barLinesOf(upbeat, [], (date) => date / 36).map((line) => line.numbered)).toEqual([false, true, true, true]);
        expect(barLinesOf(upbeat, [], xAt).map((line) => line.numbered)).toEqual([true, true, true, true]);
    });

    it('draws the beats inside the bars, not the ones the bar lines stand on', () => {
        expect(beatLinesOf(bars, beats, [], xAt)).toEqual([72, 144, 216, 360, 432, 504, 648, 720, 792]);
    });

    it('draws no beats where the tempo is assumed, nor where they would stand too close to tell', () => {
        expect(beatLinesOf(bars, beats, [{ from: 0, to: 2880 }], xAt)).toEqual([360, 432, 504, 648, 720, 792]);
        expect(beatLinesOf(bars, beats, [], (date) => date / 100)).toEqual([]);
    });

    it('takes for described whatever of the piece is not assumed', () => {
        expect(describedOf([], 8640)).toEqual([[0, 8640]]);
        expect(describedOf([{ from: 0, to: 8640 }], 8640)).toEqual([]);
        expect(
            describedOf(
                [
                    { from: 5760, to: 8640 },
                    { from: 0, to: 720 },
                ],
                8640,
            ),
        ).toEqual([[720, 5760]]);
        expect(describedOf([{ from: 720, to: 2880 }], 8640)).toEqual([
            [0, 720],
            [2880, 8640],
        ]);
    });
});

describe('the box of a note', () => {
    const frame = frameFor(piece, 800);
    const drawing: Drawing = { frame, scale: scaleOf([40, 40, 80]), gain: 1, pxPerSecond: 20 };

    it('is as long as the note sounded, as tall as it was loud, and centred on its row', () => {
        const rect = rectOf({ ms: 1000, msEnd: 3000, velocity: 40 }, 34, drawing);
        expect(rect.x).toBe(20);
        expect(rect.w).toBe(40);
        expect(rect.h).toBeCloseTo(frame.unit, 10);
        expect(rect.y + rect.h / 2).toBeCloseTo(yOf(frame, 34), 10);
        expect(rect.ink).toBeCloseTo(0.7, 10);
    });

    it('is never too short to see', () => {
        expect(rectOf({ ms: 1000, msEnd: 1001, velocity: 40 }, 34, drawing).w).toBe(2);
    });

    it('stays on its row however loud the note', () => {
        const soft = rectOf({ ms: 0, msEnd: 500, velocity: 20 }, 34, drawing);
        const loud = rectOf({ ms: 0, msEnd: 500, velocity: 100 }, 34, drawing);
        expect(loud.h).toBeGreaterThan(soft.h);
        expect(loud.y + loud.h / 2).toBeCloseTo(soft.y + soft.h / 2, 10);
    });
});

describe('apart', () => {
    const rect = { x: 100, y: 50, w: 40, h: 10 };

    it('takes a shadow for covered where it differs by less than can be seen', () => {
        expect(apart(rect, rect)).toBe(false);
        expect(apart(rect, { x: 101, y: 50, w: 40, h: 10.5 })).toBe(false);
    });

    it('tells a shadow that begins elsewhere, ends elsewhere, or is taller', () => {
        expect(apart(rect, { ...rect, x: 102, w: 38 })).toBe(true);
        expect(apart(rect, { ...rect, w: 43 })).toBe(true);
        expect(apart(rect, { ...rect, h: 11 })).toBe(true);
    });
});

describe('placeNotes', () => {
    const sharp: RollNote = { ...note('sharp', 'right', 31), alter: 1, pitch: 66 };
    const moved = note('moved', 'right', 34, { rendered: { ms: 1200, msEnd: 1700, velocity: 64 } });
    const louder = note('louder', 'left', 22, { rendered: { ms: 1000, msEnd: 1500, velocity: 40 } });
    const notes = [...piece, sharp, moved, louder];
    const notation = notationOf(notes, []);
    const place = (spelled: boolean) => {
        const frame = frameOf({ height: 800, pedalRows: 0, spelled, reach: notation.reach });
        const drawing: Drawing = { frame, scale: scaleOf(notes.map((n) => n.played.velocity)), gain: 1, pxPerSecond: 20 };
        return new Map(placeNotes(notes, notation, drawing).map((entry) => [entry.note.id, entry]));
    };

    it('gives a note a shadow only where it was played otherwise than it is rendered', () => {
        const placed = place(true);
        expect(placed.get('t-low')!.shadowed).toBe(false);
        expect(placed.get('moved')!.shadowed).toBe(true);
        expect(placed.get('moved')!.was.x).toBe(20);
        expect(placed.get('moved')!.now.x).toBe(24);
        expect(placed.get('louder')!.shadowed).toBe(true);
        expect(placed.get('louder')!.was.h).toBeGreaterThan(placed.get('louder')!.now.h);
    });

    it('keeps note and shadow on the one row', () => {
        const { now, was, y } = place(true).get('louder')!;
        expect(now.y + now.h / 2).toBeCloseTo(y, 10);
        expect(was.y + was.h / 2).toBeCloseTo(y, 10);
    });

    it('gives an accidental to the note that departs from the key signature, and to no other', () => {
        const placed = place(true);
        expect(placed.get('sharp')!.accidental).toBe(1);
        expect(placed.get('moved')!.accidental).toBeNull();
        // In a key with that sharp, the sharp is in the signature and a natural is the departure.
        const inKey = notationOf([sharp, { ...sharp, id: 'sharp2' }, note('nat', 'right', 38)], []);
        const frame = frameOf({ height: 800, pedalRows: 0, spelled: true, reach: inKey.reach });
        const drawn = placeNotes([sharp, note('nat', 'right', 38)], inKey, { frame, scale: scaleOf([64]), gain: 1, pxPerSecond: 20 });
        expect(drawn.map((entry) => entry.accidental)).toEqual([null, 0]);
    });

    it('has no accidentals key by key', () => {
        const placed = place(false);
        expect(placed.get('sharp')!.accidental).toBeNull();
        // And the same key is in the same row for both hands.
        expect(placed.get('t-low')!.y).toBe(placed.get('b-high')!.y);
    });
});

describe('noteAt', () => {
    const quiet = note('quiet', 'right', 34, {
        played: { ms: 1000, msEnd: 1500, velocity: 40 },
        rendered: { ms: 1000, msEnd: 1500, velocity: 40 },
    });
    const loud = note('loud', 'right', 34, {
        played: { ms: 500, msEnd: 2500, velocity: 100 },
        rendered: { ms: 500, msEnd: 2500, velocity: 100 },
    });
    const late = note('late', 'left', 22, { played: { ms: 3000, msEnd: 3500, velocity: 64 }, rendered: { ms: 4000, msEnd: 4500, velocity: 64 } });
    const notes = [quiet, loud, late];
    const notation = notationOf(notes, []);
    const frame = frameOf({ height: 800, pedalRows: 0, spelled: true, reach: notation.reach });
    const placed = placeNotes(notes, notation, { frame, scale: scaleOf([40, 64, 100]), gain: 1, pxPerSecond: 20 });
    const y = yOf(frame, 34);
    const low = yOf(frame, 22);

    it('finds the note under the pointer, with a little to spare around it', () => {
        expect(noteAt(placed, 85, low, true)?.note.id).toBe('late');
        expect(noteAt(placed, 79, low, true)?.note.id).toBe('late');
        expect(noteAt(placed, 76, low, true)).toBeNull();
    });

    it('takes the smaller of two notes that lie over one another', () => {
        expect(noteAt(placed, 25, y, true)?.note.id).toBe('quiet');
        expect(noteAt(placed, 45, y, true)?.note.id).toBe('loud');
    });

    it('finds a note by its shadow where the shadows are drawn, and not where they are not', () => {
        expect(noteAt(placed, 65, low, true)?.note.id).toBe('late');
        expect(noteAt(placed, 65, low, false)).toBeNull();
    });

    it('finds nothing on empty paper', () => {
        expect(noteAt(placed, 300, y, true)).toBeNull();
        expect(noteAt(placed, 25, y + 60, true)).toBeNull();
    });
});

describe('the pedal rows', () => {
    it('has a row for each pedal that was pressed or is moved, sustain first', () => {
        expect(pedalRowsOf({ played: [], rendered: [] })).toEqual([]);
        expect(
            pedalRowsOf({ played: [{ kind: 'soft', ms: 0, msEnd: 1 }], rendered: [{ kind: 'sustain', ms: 0, value: 127 }] }).map((row) => row.kind),
        ).toEqual(['sustain', 'soft']);
        expect(pedalRowsOf({ played: [{ kind: 'soft', ms: 0, msEnd: 1 }], rendered: [] })).toEqual([{ kind: 'soft', label: 'u.c.' }]);
    });
});

describe('the music font', () => {
    it('draws an accidental to go with the boxes, and never too small to read', () => {
        expect(accidentalSize(8.5)).toBeCloseTo(35.7, 10);
        expect(accidentalSize(3)).toBe(20);
        expect(accidentalSize(20)).toBe(36);
    });

    it('sets an accidental two staff spaces of its own size over the baseline', () => {
        expect(accidentalBaseline(100, 30)).toBe(112);
    });
});
