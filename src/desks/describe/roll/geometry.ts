import { clamp, notationOf as notationOfPitched, rowsOf, writtenOf, yOf, type Notation, type Reach, type Rows } from '../../pitch/rows';
import { accidentalOf } from '../../pitch/staff';
import type { PedalKind, RollGrace, RollNote, RollPedals, Sounded } from './types';

/**
 * Where everything on the roll goes: pure, and in the roll's own pixels.
 *
 * Across, the roll is the recording's clock at the Desk's physical zoom, pixels per second, with
 * second zero at x = 0: that is what every other physical scroller of the Desk assumes, and what
 * `ScrollSyncProvider` multiplies by. Down, it is a ruler, then room for what is written over the
 * notes, then the notes on their rows, then the pedals.
 *
 * The rows are the Desk's (`../../pitch/rows.ts`): a row is one staff position, the notes being
 * drawn by their spelling.
 */

/** The ruler along the top: bar numbers, and the line under what has a described tempo. */
export const RULER = 18;
/** Where the roll proper begins under the ruler. */
export const TOP = RULER + 6;
/** Room above the top row, for the words of the remarks. */
export const HEAD = 62;
/** Pixels per staff position at most. */
export const STAFF_STEP = 8.5;
/** How tall a pedal row is, and what parts it from the next. */
export const PEDAL = 9;
const PEDAL_GAP = 4;

// ---------------------------------------------------------------------------------------------
// What is written
// ---------------------------------------------------------------------------------------------

/**
 * The notes and grace notes as they are written, and what follows from all of them together:
 * the key signature is read off both, and the rows reach the lowest and the highest of either.
 */
export const notationOf = (notes: readonly RollNote[], graces: readonly RollGrace[]): Notation => notationOfPitched([...notes, ...graces]);

// ---------------------------------------------------------------------------------------------
// Down the roll
// ---------------------------------------------------------------------------------------------

/** The vertical mapping: the rows, and what stands above and below them. */
export interface Frame extends Rows {
    /** Where the roll begins under the ruler, and where the notes' share of it ends over the pedals. */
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

/**
 * Lays the rows out in the height there is, under the room for the remarks' words.
 *
 * A row to each staff position, never more than `STAFF_STEP` tall; what height that leaves is
 * shared above and below.
 */
export const frameOf = ({ height, pedalRows, reach }: FrameOptions): Frame => {
    const top = TOP;
    const bottom = height - 8 - pedalRows * (PEDAL + PEDAL_GAP);
    const rows = rowsOf({ top: top + HEAD, room: bottom - top - HEAD, reach, most: STAFF_STEP });
    return {
        ...rows,
        top,
        bottom,
        // A note at the level is a little taller than its row, so that a soft one stays in sight
        // and a box on one position is still told from one on the next.
        unit: rows.rowHeight * 1.15,
    };
};

/** The pedals the roll has a row for, in the order they are stacked, with what each is called in the gutter. */
export const pedalRowsOf = ({ played, rendered }: RollPedals): { kind: PedalKind; label: string }[] =>
    (
        [
            { kind: 'sustain', label: 'Ped' },
            { kind: 'soft', label: 'u.c.' },
        ] as const
    ).filter(({ kind }) => played.some((press) => press.kind === kind) || rendered.some((move) => move.kind === kind));

/**
 * The staff position at a height of the roll, as a fraction where it falls between two rows: the
 * inverse of `yOf`, and like it reaching past the rows above and below.
 */
export const stepAt = (frame: Frame, y: number): number => frame.high + 0.5 - (y - frame.first) / frame.rowHeight;

/** The top of a pedal row, counted from the first under the notes. */
export const pedalY = (frame: Frame, row: number): number => frame.bottom + 6 + row * (PEDAL + PEDAL_GAP);

// ---------------------------------------------------------------------------------------------
// Loudness
// ---------------------------------------------------------------------------------------------

/**
 * The loudness scale of one recording: its median velocity, and how many units of loudness a
 * doubling of the velocity is, set so that its 98th percentile lies two over the median.
 * Logarithmic, since loudness is heard in ratios. It says how solid a note is drawn; how tall,
 * `tall` says.
 */
export interface LoudnessScale {
    level: number;
    perOctave: number;
}

/** @param velocities of the notes as they were played */
export const scaleOf = (velocities: readonly number[]): LoudnessScale => {
    if (velocities.length === 0) return { level: 64, perOctave: 2 };
    const sorted = [...velocities].sort((a, b) => a - b);
    const level = Math.max(1, sorted[sorted.length >> 1]);
    const loudest = sorted[Math.floor(sorted.length * 0.98)];
    return { level, perOctave: 2 / Math.max(0.15, Math.log2(Math.max(loudest, level + 1) / level)) };
};

/** Units a velocity stands above the recording's level (below, if negative): what a note's opacity follows. */
export const loudness = (scale: LoudnessScale, velocity: number): number =>
    scale.perOctave * Math.log2(Math.max(velocity, 1) / scale.level);

/** The loudest velocity there can be. */
const LOUDEST = 127;
/** How tall a note is drawn at the loudest velocity, at a gain of 1, in units of a note at the level. */
export const TALLEST = 2.5;

/**
 * How tall a note of this velocity is drawn: logarithmic in its velocity, from one unit at the
 * recording's level to `TALLEST` at the loudest velocity there can be, and at least a little.
 *
 * It does not follow the recording's spread, as its loudness does. A roll is played within a
 * narrow range (a median of 37 and a 98th percentile of 50, say), which makes that scale so steep
 * that velocity 127 lies nine units up: once the MPM exaggerates the dynamics, as an idea brought
 * out does, its loud notes were drawn many rows tall, and as tall as one another where the height
 * was cut off. Bounded by what a velocity can be, no note is taller than `TALLEST` however far the
 * dynamics are exaggerated, and above the softest a louder note is always the taller.
 *
 * `gain` stretches the rise: at 2 a note at the loudest is twice as many units above the level.
 */
export const tall = (frame: Frame, scale: LoudnessScale, gain: number, velocity: number): number =>
    frame.unit * tallness(scale, gain, velocity);

/**
 * How tall a note of this velocity is drawn, in units of a note at the recording's level — see
 * {@link tall}. Apart from the frame, for a roll that lays out its rows otherwise, as Base Text's.
 */
export const tallness = ({ level }: LoudnessScale, gain: number, velocity: number): number => {
    const rise = Math.log2(Math.max(velocity, 1) / level) / Math.log2(Math.max(LOUDEST / level, 1.01));
    return clamp(1 + gain * (TALLEST - 1) * rise, 0.3, 1 + gain * (TALLEST - 1));
};

/** Opacity of a note: the louder, the more solid. */
export const solid = (scale: LoudnessScale, velocity: number): number => clamp(0.7 + 0.15 * loudness(scale, velocity), 0.3, 1);

// ---------------------------------------------------------------------------------------------
// Along the roll
// ---------------------------------------------------------------------------------------------

/** Where a moment of the recording is drawn. */
export const xOf = (ms: number, pxPerSecond: number): number => (ms / 1000) * pxPerSecond;

/** The inverse: the moment a place on the roll names. */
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

/** Where a moment of the recording falls in the score, as the beats place it: the inverse of `clockOf`. */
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
 * A number that would run into the one before it is left out. The upbeat's `0` is the exception,
 * and gives way to the bar after it: bar 1 is the one a reader looks for first.
 *
 * @param xAt where a score date is drawn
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

/** The beats inside the bars, where the tempo is described and they stand far enough apart to be told. */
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

// ---------------------------------------------------------------------------------------------
// The notes
// ---------------------------------------------------------------------------------------------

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

/** All a sounding needs to be drawn. */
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
    /** Whether the shadow differs visibly from the note, and so is drawn. */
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

/**
 * The note at a point: the rendered one, else the one whose shadow is there. Of several the
 * smallest, so that a soft note over a loud one can still be reached.
 */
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
