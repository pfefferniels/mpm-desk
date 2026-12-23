import { clamp, notationOf as notationOfPitched, rowsOf, writtenOf, yOf, type Notation, type Reach, type Rows } from '../../pitch/rows';
import { accidentalOf } from '../../pitch/staff';
import type { PedalKind, RollGrace, RollNote, RollPedals, Sounded } from './types';

/** The roll's layout, in its own pixels; x is the recording's clock at the Desk's physical zoom. */

/** Height of the ruler: bar numbers, and the line under described tempo. */
export const RULER = 18;
export const TOP = RULER + 6;
/** Room above the top row, for the words of the remarks. */
export const HEAD = 62;
/** Pixels per staff position at most. */
export const STAFF_STEP = 8.5;
export const PEDAL = 9;
const PEDAL_GAP = 4;

/** The notation of the notes and grace notes together: signature and row reach cover both. */
export const notationOf = (notes: readonly RollNote[], graces: readonly RollGrace[]): Notation => notationOfPitched([...notes, ...graces]);

/** The vertical mapping: the rows, and what stands above and below them. */
export interface Frame extends Rows {
    /** Where the roll begins under the ruler, and where the notes' part ends above the pedals. */
    top: number;
    bottom: number;
    /** How tall a note at the level is. */
    unit: number;
}

interface FrameOptions {
    /** How tall the roll is, ruler and pedals included. */
    height: number;
    pedalRows: number;
    reach: Reach;
}

/** Lays out a row per staff position, at most `STAFF_STEP` tall, centred in the height left. */
export const frameOf = ({ height, pedalRows, reach }: FrameOptions): Frame => {
    const top = TOP;
    const bottom = height - 8 - pedalRows * (PEDAL + PEDAL_GAP);
    const rows = rowsOf({ top: top + HEAD, room: bottom - top - HEAD, reach, most: STAFF_STEP });
    return {
        ...rows,
        top,
        bottom,
        // Slightly taller than a row, so soft notes stay visible and adjacent positions distinct.
        unit: rows.rowHeight * 1.15,
    };
};

/** The pedals used in either hearing, in stacking order, with their gutter labels. */
export const pedalRowsOf = ({ played, rendered }: RollPedals): { kind: PedalKind; label: string }[] =>
    (
        [
            { kind: 'sustain', label: 'Ped' },
            { kind: 'soft', label: 'u.c.' },
        ] as const
    ).filter(({ kind }) => played.some((press) => press.kind === kind) || rendered.some((move) => move.kind === kind));

/** The fractional staff position at height `y`: the inverse of `yOf`, also past the rows. */
export const stepAt = (frame: Frame, y: number): number => frame.high + 0.5 - (y - frame.first) / frame.rowHeight;

/** The top of a pedal row, counted from the first under the notes. */
export const pedalY = (frame: Frame, row: number): number => frame.bottom + 6 + row * (PEDAL + PEDAL_GAP);

/** A loudness scale: median velocity, and units per doubling putting the 98th percentile at 2. */
export interface LoudnessScale {
    level: number;
    perOctave: number;
}

export const scaleOf = (velocities: readonly number[]): LoudnessScale => {
    if (velocities.length === 0) return { level: 64, perOctave: 2 };
    const sorted = [...velocities].sort((a, b) => a - b);
    const level = Math.max(1, sorted[sorted.length >> 1]);
    const loudest = sorted[Math.floor(sorted.length * 0.98)];
    return { level, perOctave: 2 / Math.max(0.15, Math.log2(Math.max(loudest, level + 1) / level)) };
};

/** The units a velocity stands above the recording's level (negative if below). */
export const loudness = (scale: LoudnessScale, velocity: number): number =>
    scale.perOctave * Math.log2(Math.max(velocity, 1) / scale.level);

const LOUDEST = 127;
/** A note's height at the loudest velocity and a gain of 1, in units of a note at the level. */
export const TALLEST = 2.5;

/**
 * The drawn height of a note: logarithmic in velocity, from one unit at the recording's level to
 * `TALLEST` at the loudest, never below 0.3 units. `gain` multiplies the rise.
 */
export const tall = (frame: Frame, scale: LoudnessScale, gain: number, velocity: number): number =>
    frame.unit * tallness(scale, gain, velocity);

/** {@link tall} in units of a note at the level, for rolls with their own row layout. */
export const tallness = ({ level }: LoudnessScale, gain: number, velocity: number): number => {
    // [knowledge] Scale by the velocity range, not the recording's spread: a narrow spread draws
    // loud notes many rows tall once the MPM exaggerates dynamics.
    const rise = Math.log2(Math.max(velocity, 1) / level) / Math.log2(Math.max(LOUDEST / level, 1.01));
    return clamp(1 + gain * (TALLEST - 1) * rise, 0.3, 1 + gain * (TALLEST - 1));
};

/** Opacity of a note: the louder, the more solid. */
export const solid = (scale: LoudnessScale, velocity: number): number => clamp(0.7 + 0.15 * loudness(scale, velocity), 0.3, 1);

/** Where a moment of the recording is drawn. */
export const xOf = (ms: number, pxPerSecond: number): number => (ms / 1000) * pxPerSecond;

export const msOf = (x: number, pxPerSecond: number): number => (x / pxPerSecond) * 1000;

/** Linear interpolation through (xs, ys), extrapolated past both ends. */
const along = (xs: readonly number[], ys: readonly number[], x: number): number => {
    const last = xs.length - 1;
    if (last < 0) return x;
    if (last === 0) return ys[0];
    let lo = 0;
    let hi = last;
    if (x <= xs[0]) hi = 1;
    else if (x >= xs[last]) lo = last - 1;
    else {
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (xs[mid] <= x) lo = mid;
            else hi = mid;
        }
    }
    return ys[lo] + ((x - xs[lo]) / (xs[hi] - xs[lo])) * (ys[hi] - ys[lo]);
};

/** When a score date falls on the recording's clock, as the beats place it. */
export const clockOf = (beats: readonly { date: number; ms: number }[]): ((date: number) => number) => {
    const dates = beats.map((beat) => beat.date);
    const ms = beats.map((beat) => beat.ms);
    return (date) => along(dates, ms, date);
};

/** Maps a moment of the recording to a score date: the inverse of `clockOf`. */
export const datingOf = (beats: readonly { date: number; ms: number }[]): ((ms: number) => number) => {
    const dates = beats.map((beat) => beat.date);
    const ms = beats.map((beat) => beat.ms);
    return (moment) => along(ms, dates, moment);
};

/** The last moment anything on the roll reaches. */
export const lastMs = (notes: readonly RollNote[], beats: readonly { ms: number }[], pedals: RollPedals): number => {
    let last = beats.length ? beats[beats.length - 1].ms : 0;
    for (const note of notes) last = Math.max(last, note.played.msEnd, note.rendered.msEnd);
    for (const press of pedals.played) last = Math.max(last, press.msEnd);
    return last;
};

/** A bar line: where it stands, and whether the tempo that puts it there is only assumed. */
export interface BarLine {
    n: number;
    x: number;
    assumed: boolean;
    /** Whether there is room for its number on the ruler. */
    numbered: boolean;
}

type Stretch = Readonly<{ from: number; to: number }>;

const within = (stretches: readonly Stretch[], date: number) => stretches.some((stretch) => date >= stretch.from && date < stretch.to);

/** How far apart two numbers on the ruler have to stand to be told apart, in px. */
const NUMBER_ROOM = 26;

/**
 * Places the bar lines, numbering only those with room after the previous number; an upbeat's `0`
 * gives way to bar 1 instead.
 */
export const barLinesOf = (
    bars: readonly ({ n: number } & Stretch)[],
    assumed: readonly Stretch[],
    xAt: (date: number) => number,
): BarLine[] => {
    let numbered = -Infinity;
    return bars.map((bar, index) => {
        const x = xAt(bar.from);
        const next = bars.at(index + 1);
        const crowdsTheFirstBar = index === 0 && bar.n === 0 && next !== undefined && xAt(next.from) - x < NUMBER_ROOM;
        const room = !crowdsTheFirstBar && x - numbered >= NUMBER_ROOM;
        if (room) numbered = x;
        return { n: bar.n, x, assumed: within(assumed, bar.from), numbered: room };
    });
};

/** The x of each beat inside a bar of described tempo, where the beats stand far enough apart. */
export const beatLinesOf = (
    bars: readonly Stretch[],
    beats: readonly { date: number }[],
    assumed: readonly Stretch[],
    xAt: (date: number) => number,
): number[] => {
    const lines: number[] = [];
    let next = 0;
    for (const bar of bars) {
        while (next < beats.length && beats[next].date <= bar.from) next++;
        const inside: number[] = [];
        while (next < beats.length && beats[next].date < bar.to - 1) inside.push(beats[next++].date);
        if (within(assumed, bar.from) || inside.length === 0) continue;
        if ((xAt(bar.to) - xAt(bar.from)) / (inside.length + 1) > 9) lines.push(...inside.map(xAt));
    }
    return lines;
};

/** The stretches whose tempo is described, not assumed: what `assumed` leaves of the piece. */
export const describedOf = (assumed: readonly Stretch[], end: number): [number, number][] => {
    const described: [number, number][] = [];
    let cursor = 0;
    for (const gap of [...assumed].sort((a, b) => a.from - b.from)) {
        if (gap.from > cursor) described.push([cursor, gap.from]);
        cursor = Math.max(cursor, gap.to);
    }
    if (cursor < end) described.push([cursor, end]);
    return described;
};

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** A note's box, and how solid it is drawn. */
export interface NoteRect extends Rect {
    ink: number;
}

export interface Drawing {
    frame: Frame;
    scale: LoudnessScale;
    /** How much taller a louder note is drawn. */
    gain: number;
    pxPerSecond: number;
}

/** The box of one sounding of a note on `row`: as long as it sounded, as tall as it was loud. */
export const rectOf = (sounded: Sounded, row: number, { frame, scale, gain, pxPerSecond }: Drawing): NoteRect => {
    const h = tall(frame, scale, gain, sounded.velocity);
    return {
        x: xOf(sounded.ms, pxPerSecond),
        y: yOf(frame, row) - h / 2,
        w: Math.max(2, xOf(sounded.msEnd - sounded.ms, pxPerSecond)),
        h,
        ink: solid(scale, sounded.velocity),
    };
};

/** Whether a shadow can be told from its note: it begins or ends elsewhere, or is taller or lower. */
export const apart = (a: Rect, b: Rect): boolean =>
    Math.abs(a.x - b.x) >= 1.5 || Math.abs(a.h - b.h) >= 1 || Math.abs(a.x + a.w - b.x - b.w) >= 2.5;

export interface PlacedNote {
    note: RollNote;
    /** The middle of the row it is on. */
    y: number;
    /** As the MPM so far renders it. */
    now: NoteRect;
    /** As the base text has it: its shadow. */
    was: NoteRect;
    shadowed: boolean;
    /** The accidental it carries, where it departs from the key signature. */
    accidental: number | null;
}

export const placeNotes = (notes: readonly RollNote[], notation: Notation, drawing: Drawing): PlacedNote[] => {
    const { frame } = drawing;
    const { signature } = notation;
    return notes.map((note) => {
        const place = writtenOf(notation, note);
        const row = place.step;
        const now = rectOf(note.rendered, row, drawing);
        const was = rectOf(note.played, row, drawing);
        return {
            note,
            y: yOf(frame, row),
            now,
            was,
            shadowed: apart(was, now),
            accidental: accidentalOf(place, signature),
        };
    });
};

/** The note at a point by rendered box, else drawn shadow; of several the smallest; else null. */
export const noteAt = (placed: readonly PlacedNote[], x: number, y: number): PlacedNote | null => {
    const reach = 2;
    const holds = (rect: Rect) => x >= rect.x - reach && x <= rect.x + rect.w + reach && y >= rect.y - reach && y <= rect.y + rect.h + reach;
    const smallest = (rectOfNote: (entry: PlacedNote) => Rect | null): PlacedNote | null => {
        let best: PlacedNote | null = null;
        let area = Infinity;
        for (const entry of placed) {
            const rect = rectOfNote(entry);
            if (!rect || !holds(rect) || rect.w * rect.h >= area) continue;
            best = entry;
            area = rect.w * rect.h;
        }
        return best;
    };
    return smallest((entry) => entry.now) ?? smallest((entry) => (entry.shadowed ? entry.was : null));
};
