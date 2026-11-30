/**
 * A take read against the roll, as calls of the Desk. The voice's movements set where each tempo
 * and dynamics instruction begins and ends and the dynamics between the notes; the taps place the
 * beat where no note sounds and within spread chords; the rest is fitted to the roll, and what the
 * fits leave is read as rubato and accents.
 */
import {
    computeMillisecondsAt,
    getTempoAt,
    innerControlPointsXPositions,
    transitionValueAt,
} from 'espressivo';
import type { Call } from '../../model/Work';
import { approximateDynamics } from '../transformers/dynamics/Approximation';
import { clip, median, nearest } from './math';
import { QUARTER, type Seconds, type Ticks } from './units';
import { FRAME_RATE, frameOf } from './body';
import type { Movements } from './movements';
import { SPREAD, timeAt, type Chord, type Roll, type Section } from './roll';

/** What is recorded beside a take's sound. */
export interface TakeTiming {
    readonly section: Section;
    /** The roll's time (seconds from its first note) at the take's first sample. */
    readonly start: Seconds;
    /** The taps, in seconds from the take's first sample. */
    readonly taps: readonly Seconds[];
    /** The tapped pulse (720: quarters). */
    readonly pulse: Ticks;
}

/** A beat of the tapped pulse. */
export interface Beat {
    readonly date: Ticks;
    /** When the roll is there: the middle of its chord, or interpolated between chords. */
    readonly expected: Seconds;
    readonly chord: Chord | null;
    /** The nearest tap in the roll's time, the tapper's lead taken off; null if none is near. */
    readonly tap: Seconds | null;
}

/** Where a spread chord's beat falls, as `InsertTemporalSpread` places it. */
export type Placement = 'on-beat' | 'before-beat' | 'estimate';

export interface Spread {
    readonly date: Ticks;
    readonly first: Seconds;
    readonly last: Seconds;
    /** Where between the first note (0) and the last (1) the beat was tapped; null if not tapped. */
    readonly position: number | null;
    readonly placement: Placement;
    /** When the beat falls by its placement: what the tempo is fitted to. */
    readonly beat: Seconds;
}

/** The dynamics at a date where no note sounds. */
export interface Between {
    readonly date: Ticks;
    /** On the roll's velocity scale. */
    readonly velocity: number;
    /** A straight line between the neighbouring chords' velocities. */
    readonly line: number;
    /** Whether the voice sounded here and at both neighbouring chords. */
    readonly voiced: boolean;
}

/** A fitted curve over one gesture, sampled in the roll's time (value: bpm or velocity). */
export interface Fitted {
    readonly from: Ticks;
    readonly to: Ticks;
    readonly points: readonly { readonly time: Seconds; readonly value: number }[];
}

/** A tempo instruction as the MPM holds it. */
export interface TempoInstruction {
    readonly date: Ticks;
    readonly endDate: Ticks;
    readonly bpm: number;
    readonly transitionTo?: number;
    readonly meanTempoAt?: number;
    readonly beatLength: number;
}

/** A dynamics instruction as the chain fits one (`approximateDynamics`). */
export interface FittedDynamics {
    readonly date: Ticks;
    readonly endDate: Ticks;
    readonly volume: number;
    readonly transitionTo?: number;
    readonly curvature?: number;
    readonly protraction?: number;
}

/**
  * A rubato over one beat: a note written at fraction x of the beat sounds where the tempo curve is
  * at x to the power `intensity` (under 1 later than written, over 1 sooner).
  */
export interface Rubato {
    readonly date: Ticks;
    readonly length: Ticks;
    readonly intensity: number;
}

/**
  * The accents of one gesture: each chord's velocity off the dynamics curve, as a fraction (-1 to 1)
  * of the largest deviation, `scale` velocity steps.
  */
export interface Accents {
    readonly from: Ticks;
    readonly to: Ticks;
    readonly scale: number;
    readonly values: readonly { readonly date: Ticks; readonly value: number }[];
}

/** Where one gesture ends and the next begins. */
export interface Boundary {
    readonly date: Ticks;
    /** When the voice turned or breathed, in the roll's time. */
    readonly at: Seconds;
    readonly kind: 'start' | 'breath' | 'peak' | 'trough' | 'end';
}

/** A stretch of the score over which the effort goes one way. */
export interface Gesture {
    readonly from: Ticks;
    readonly to: Ticks;
    readonly kind: 'grow' | 'shrink' | 'hold';
}

/** The transformers a take's calls are calls of. */
export const TAKE_TRANSFORMERS = [
    'InsertTempo',
    'InsertDynamics',
    'InsertTemporalSpread',
    'InsertRubato',
    'InsertMetricalAccentuation',
] as const;

/** A call a take makes: one of {@link TAKE_TRANSFORMERS}, with the range it acts on. */
export interface TakeCall extends Call {
    readonly name: (typeof TAKE_TRANSFORMERS)[number];
    readonly range: { readonly from: Ticks; readonly to: Ticks | null };
}

export interface Reading {
    /** The median offset of the sung notes from the roll's, s (negative: ahead). */
    readonly lag: Seconds;
    readonly beats: readonly Beat[];
    /**
      * How early (negative) or late the taps fall against chords struck at once, and their scatter.
      * A take with too few such taps uses an earlier take's lead (`ReadingOptions.tapLead`), or none.
      */
    readonly tapLead: Seconds;
    readonly tapLeadFrom: 'take' | 'earlier' | 'none';
    readonly tapScatter: Seconds;
    /** Beats tapped where no note sounds. */
    readonly silentOnsets: readonly { readonly date: Ticks; readonly onset: Seconds }[];
    readonly spreads: readonly Spread[];
    readonly boundaries: readonly Boundary[];
    readonly gestures: readonly Gesture[];
    /**
      * The effort against the roll's velocities at the chords: how many velocity steps a decibel
      * counts as (the ratio of their spreads), and their correlation.
      */
    readonly velocity: { readonly scale: number; readonly r: number };
    /** The dynamics the voice gives where no note sounds: the guides of the dynamics calls. */
    readonly betweens: readonly Between[];
    /** The roll's beat times within the section, which the tempo is fitted to. */
    readonly clock: readonly { readonly date: Ticks; readonly time: Seconds }[];
    /** The curves the calls come to, for drawing. */
    readonly fitted: { readonly tempo: readonly Fitted[]; readonly dynamics: readonly Fitted[] };
    /** The instructions as the take's MPM holds them (mpm.ts). */
    readonly instructions: {
        readonly tempo: readonly TempoInstruction[];
        readonly dynamics: readonly FittedDynamics[];
    };
    readonly rubatos: readonly Rubato[];
    readonly accents: readonly Accents[];
    readonly calls: readonly TakeCall[];
}

export interface ReadingOptions {
    /**
      * How much the voice counts between the notes: 1 counts a decibel of effort as `velocity.scale`
      * velocity steps, 2 twice that, 0 not at all.
      */
    readonly between?: number;
    /** The tapper's lead as an earlier take found it, for a take that cannot tell. */
    readonly tapLead?: Seconds;
    /** Names a call; by default a random UUID. */
    readonly id?: () => string;
}

/** How far from a chord the voice may begin or end and still count as the voice at that chord. */
const REACH: Seconds = 0.3;
/** The range of velocity steps a decibel of effort may count as. */
const SCALE = { least: 0.3, most: 3 } as const;
/** The fewest points a lag, a tapper's lead or the effort's scale is taken from. */
const MIN_POINTS = 3;
/** A sung note further than this from every note of the roll is left out of the lag. */
const MAX_LAG: Seconds = 0.2;
/** Scales a median absolute deviation to a standard deviation. */
const MAD_TO_SD = 1.4826;
/** A tap in a spread chord under this fraction places the beat on its first note, over the other on its last. */
const PLACEMENT = { onBeat: 0.35, beforeBeat: 0.65 } as const;
/** Which of two boundaries closer than a pulse is kept. */
const PRECEDENCE = { breath: 3, trough: 2, peak: 1 } as const;
/** The least departure from 1 for which a rubato is written. */
const MIN_RUBATO = 0.03;
/** The least deviation (velocity steps) for which accents are written. */
const MIN_ACCENT = 0.5;
const RUBATO_RANGE = { least: 0.2, most: 5 } as const;
/** How many points a fitted curve is sampled at. */
const SAMPLES = 24;

/**
  * The exponent p for which y ≈ x^p, fitted by least squares on the logarithms through the origin;
  * NaN for no points. `x` and `y` are fractions in (0, 1).
  */
export function powerOf(points: readonly (readonly [number, number])[]): number {
    let xy = 0;
    let xx = 0;
    for (const [x, y] of points) {
        xy += Math.log(x) * Math.log(y);
        xx += Math.log(x) * Math.log(x);
    }
    return xy / xx;
}

/** The score date the tapped pulse counts from: the first full bar. */
const pulseOrigin = (roll: Roll): Ticks => roll.bars.find((b) => b.number === 1)?.date ?? 0;

/**
  * A tempo instruction fitted to (date, time) points from `from` to `to`. It takes exactly as long
  * as the roll from the first point to the last; only its shape is fitted (the ratio of its end to
  * its start, and where its mean tempo falls), so that one gesture's misfit is not carried into the
  * next.
  */
export function fitTempo(
    points: readonly { readonly date: Ticks; readonly time: Seconds }[],
    from: Ticks,
    to: Ticks,
    beatLength: number,
): { bpm: number; transitionTo?: number; meanTempoAt?: number } | null {
    const inside = points.filter((p) => p.date >= from && p.date <= to).sort((a, b) => a.date - b.date);
    if (inside.length < 2) return null;
    const first = inside[0];
    const last = inside[inside.length - 1];
    const length = last.time - first.time;
    if (length <= 0) return null;
    const beat = beatLength * 4 * QUARTER;
    const mean = ((last.date - first.date) / beat / length) * 60;
    if (inside.length < 3) return { bpm: mean };

    /** The instruction's clock, s, as espressivo renders it from `from` to `to`. */
    const clockAt = (date: Ticks, bpm: number, transitionTo: number, meanTempoAt: number): number =>
        computeMillisecondsAt(
            date,
            { date: from, endDate: to, bpm, beatLength, transitionTo, meanTempoAt },
            QUARTER,
        ) / 1000;
    /** The tempos of a shape scaled to take the roll's time from the first point to the last. */
    const scaled = (ratio: number, meanTempoAt: number): { bpm: number; transitionTo: number } => {
        const took =
            clockAt(last.date, mean, mean * ratio, meanTempoAt) -
            clockAt(first.date, mean, mean * ratio, meanTempoAt);
        const bpm = (mean * took) / length;
        return { bpm, transitionTo: bpm * ratio };
    };
    const error = (ratio: number, meanTempoAt: number): number => {
        const { bpm, transitionTo } = scaled(ratio, meanTempoAt);
        const origin = clockAt(first.date, bpm, transitionTo, meanTempoAt);
        let sum = 0;
        for (const p of inside) {
            const d = clockAt(p.date, bpm, transitionTo, meanTempoAt) - origin - (p.time - first.time);
            sum += d * d;
        }
        return sum;
    };
    // a grid of shapes, then the best refined; three points cannot place the mean tempo
    const shapes = inside.length > 3 ? [0.15, 0.25, 0.35, 0.5, 0.65, 0.75, 0.85] : [0.5];
    let best = { ratio: 1, meanTempoAt: 0.5, error: error(1, 0.5) };
    for (const meanTempoAt of shapes)
        for (let k = -12; k <= 12; k++) {
            const ratio = 2 ** (k / 8);
            const e = error(ratio, meanTempoAt);
            if (e < best.error) best = { ratio, meanTempoAt, error: e };
        }
    let [stepRatio, stepMean] = [2 ** (1 / 16), 0.05];
    for (let round = 0; round < 24; round++) {
        for (const [ratio, meanTempoAt] of [
            [best.ratio * stepRatio, best.meanTempoAt],
            [best.ratio / stepRatio, best.meanTempoAt],
            [best.ratio, best.meanTempoAt + stepMean],
            [best.ratio, best.meanTempoAt - stepMean],
        ]) {
            if (meanTempoAt < 0.05 || meanTempoAt > 0.95 || (inside.length <= 3 && meanTempoAt !== 0.5)) continue;
            const e = error(ratio, meanTempoAt);
            if (e < best.error) best = { ratio, meanTempoAt, error: e };
        }
        stepRatio = Math.sqrt(stepRatio);
        stepMean /= 2;
    }
    // a change of tempo under 1 % is none
    if (Math.abs(best.ratio - 1) < 0.01) return { bpm: mean };
    return { ...scaled(best.ratio, best.meanTempoAt), meanTempoAt: best.meanTempoAt };
}

/**
 * The dynamics instruction through a gesture's points (its chords and the values between them), as
 * the chain's `InsertDynamics` fits it (`approximateDynamics`): from the first point to the last,
 * constant for one point, linear for two, and for more bent until at most five velocity steps are
 * left unexplained.
 */
export function fitDynamics(
    points: readonly { readonly date: Ticks; readonly velocity: number }[],
): FittedDynamics | null {
    if (points.length === 0) return null;
    const fitted = approximateDynamics(points.map(({ date, velocity }) => ({ date, velocity })));
    if (!fitted) return null;
    const { date, endDate, volume, transitionTo, curvature, protraction } = fitted;
    return {
        date,
        endDate,
        volume: Number(volume),
        ...(transitionTo !== undefined && { transitionTo: Number(transitionTo) }),
        ...(curvature !== undefined && { curvature }),
        ...(protraction !== undefined && { protraction }),
    };
}

/** The median offset of the sung notes from the nearest note of the roll, or 0 for too few. */
function voiceLag(roll: Roll, start: Seconds, movements: Movements): Seconds {
    const onsets = roll.notes.map((n) => n.onset);
    const offsets = movements.notes
        .map((note) => note.from + start - nearest(onsets, note.from + start))
        .filter((d) => Math.abs(d) < MAX_LAG);
    return offsets.length >= MIN_POINTS ? median(offsets) : 0;
}

/** The beats of the pulse over the section. */
function pulseBeats(roll: Roll, timing: TakeTiming): Omit<Beat, 'tap'>[] {
    const origin = pulseOrigin(roll);
    const { from, to } = timing.section;
    const out: Omit<Beat, 'tap'>[] = [];
    const first = origin + Math.ceil((from - origin) / timing.pulse) * timing.pulse;
    for (let date = first; date < to; date += timing.pulse) {
        const chord = roll.chords.find((c) => c.date === date) ?? null;
        out.push({ date, expected: chord ? (chord.first + chord.last) / 2 : timeAt(roll, date), chord });
    }
    return out;
}

/** The taps matched to the beats, and the tapper's lead read from the chords struck at once. */
function readTaps(
    roll: Roll,
    timing: TakeTiming,
    earlierLead: Seconds | undefined,
): Pick<Reading, 'beats' | 'tapLead' | 'tapLeadFrom' | 'tapScatter' | 'silentOnsets'> {
    const grid = pulseBeats(roll, timing);
    const taps = timing.taps.map((t) => t + timing.start);
    // each beat's nearest tap, if within half the way to a neighbouring beat
    const nearestTap = grid.map((beat, i) => {
        const reach = Math.min(
            i > 0 ? beat.expected - grid[i - 1].expected : Infinity,
            i + 1 < grid.length ? grid[i + 1].expected - beat.expected : Infinity,
        );
        const tap = nearest(taps, beat.expected);
        return Math.abs(tap - beat.expected) < reach / 2 ? tap : null;
    });
    const sure = grid.flatMap((beat, i) => {
        const tap = nearestTap[i];
        return beat.chord && beat.chord.last - beat.chord.first < SPREAD && tap !== null
            ? [tap - beat.chord.first]
            : [];
    });
    const fromTake = sure.length >= MIN_POINTS;
    const tapLeadFrom = fromTake ? 'take' : earlierLead !== undefined ? 'earlier' : 'none';
    const tapLead = fromTake ? median(sure) : (earlierLead ?? 0);
    const tapScatter = fromTake ? MAD_TO_SD * median(sure.map((d) => Math.abs(d - tapLead))) : NaN;
    const beats = grid.map((beat, i): Beat => {
        const tap = nearestTap[i];
        return { ...beat, tap: tap === null ? null : tap - tapLead };
    });
    const silentOnsets = beats.flatMap((b) =>
        b.chord === null && b.tap !== null ? [{ date: b.date, onset: b.tap }] : [],
    );
    return { beats, tapLead, tapLeadFrom, tapScatter, silentOnsets };
}

/** The spread chords, each placed by where in it its beat was tapped. */
function spreadsOf(chords: readonly Chord[], beats: readonly Beat[]): Spread[] {
    return chords
        .filter((c) => c.last - c.first >= SPREAD)
        .map((c): Spread => {
            const tap = beats.find((b) => b.date === c.date)?.tap ?? null;
            const position = tap === null ? null : (tap - c.first) / (c.last - c.first);
            const placement: Placement =
                position === null
                    ? 'estimate'
                    : position < PLACEMENT.onBeat
                        ? 'on-beat'
                        : position > PLACEMENT.beforeBeat
                            ? 'before-beat'
                            : 'estimate';
            const beat =
                placement === 'on-beat'
                    ? c.first
                    : placement === 'before-beat'
                        ? c.last
                        : tap !== null && tap >= c.first && tap <= c.last
                            ? tap
                            : (c.first + c.last) / 2;
            return { date: c.date, first: c.first, last: c.last, position, placement, beat };
        });
}

/** The dates in the section where an instruction can begin: the chords and every half pulse. */
function sitesOf(chords: readonly Chord[], section: Section, pulse: Ticks): Ticks[] {
    const half = pulse / 2;
    return [
        ...new Set([
            ...chords.map((c) => c.date),
            ...Array.from(
                { length: Math.ceil((section.to - section.from) / half) + 1 },
                (_, k) => section.from + k * half,
            ),
        ]),
    ]
        .filter((d) => d >= section.from && d <= section.to)
        .sort((a, b) => a - b);
}

/**
  * The gestures' boundaries: the breaths and turns, each at the nearest site, at least a pulse apart
  * and from the section's ends.
  */
function boundariesOf(
    roll: Roll,
    timing: TakeTiming,
    movements: Movements,
    sites: readonly Ticks[],
    toRoll: (t: Seconds) => Seconds,
): Boundary[] {
    const { section, pulse } = timing;
    const siteTimes = sites.map((d) => timeAt(roll, d));
    const snap = (time: Seconds): Ticks => {
        let best = 0;
        for (let i = 1; i < sites.length; i++)
            if (Math.abs(siteTimes[i] - time) < Math.abs(siteTimes[best] - time)) best = i;
        return sites[best];
    };
    type Mark = Boundary & { readonly kind: keyof typeof PRECEDENCE };
    const marks: Mark[] = [
        ...movements.phrases
            .slice(1)
            .map((p): Mark => ({ date: snap(toRoll(p.from)), at: toRoll(p.from), kind: 'breath' })),
        ...movements.turns.map((t): Mark => ({ date: snap(toRoll(t.at)), at: toRoll(t.at), kind: t.kind })),
    ];
    const inner: Mark[] = [];
    for (const mark of marks
        .filter((m) => m.date >= section.from + pulse && m.date <= section.to - pulse)
        .sort((a, b) => a.date - b.date || a.at - b.at)) {
        const before = inner.at(-1);
        if (!before || mark.date - before.date >= pulse) inner.push(mark);
        else if (PRECEDENCE[mark.kind] > PRECEDENCE[before.kind]) inner[inner.length - 1] = mark;
    }
    return [
        { date: section.from, at: timeAt(roll, section.from), kind: 'start' },
        ...inner,
        { date: section.to, at: timeAt(roll, section.to), kind: 'end' },
    ];
}

/** Each stretch between boundaries, with the way the effort goes at its middle. */
function gesturesOf(
    roll: Roll,
    boundaries: readonly Boundary[],
    movements: Movements,
    toTake: (time: Seconds) => Seconds,
): Gesture[] {
    return boundaries.slice(0, -1).map((b, i): Gesture => {
        const next = boundaries[i + 1];
        const middle = toTake((timeAt(roll, b.date) + timeAt(roll, next.date)) / 2);
        const swell = movements.swells.find((s) => s.from <= middle && middle < s.to);
        return { from: b.date, to: next.date, kind: swell?.kind ?? 'hold' };
    });
}

/** The effort against the velocity at the chords where the voice sounds. */
function velocityOf(chords: readonly Chord[], effortAt: (time: Seconds) => number): Reading['velocity'] {
    const pairs = chords
        .map((c) => [effortAt(c.first), c.velocity] as const)
        .filter(([e, v]) => Number.isFinite(e) && Number.isFinite(v));
    if (pairs.length < MIN_POINTS) return { scale: 1, r: 0 };
    const meanE = pairs.reduce((s, p) => s + p[0], 0) / pairs.length;
    const meanV = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
    const see = pairs.reduce((s, p) => s + (p[0] - meanE) ** 2, 0);
    const svv = pairs.reduce((s, p) => s + (p[1] - meanV) ** 2, 0);
    const sev = pairs.reduce((s, p) => s + (p[0] - meanE) * (p[1] - meanV), 0);
    if (see <= 0 || svv <= 0) return { scale: 1, r: 0 };
    return { scale: clip(Math.sqrt(svv / see), SCALE.least, SCALE.most), r: sev / Math.sqrt(see * svv) };
}

/** The roll's clock: each chord's beat (a spread chord's as placed) and each beat tapped where no note sounds. */
function clockOf(
    roll: Roll,
    beatTime: (c: Chord) => Seconds,
    silentOnsets: Reading['silentOnsets'],
): { readonly date: Ticks; readonly time: Seconds }[] {
    return [
        ...roll.chords.map((c) => ({ date: c.date, time: beatTime(c) })),
        ...silentOnsets.map((s) => ({ date: s.date, time: s.onset })),
    ].sort((a, b) => a.date - b.date);
}

/**
  * The rubato over each beat: where the notes inside it fall against the tempo curve, fitted as a
  * power of their written positions.
  */
function rubatosOf(
    beats: readonly Beat[],
    chords: readonly Chord[],
    tempos: readonly TempoInstruction[],
    pulse: Ticks,
    clockTime: (date: Ticks) => Seconds,
    beatTime: (c: Chord) => Seconds,
): Rubato[] {
    const rubatos: Rubato[] = [];
    for (const beat of beats) {
        const end = beat.date + pulse;
        const tempo = tempos.find((t) => t.date <= beat.date && end <= t.endDate);
        const inner = chords.filter((c) => c.date > beat.date && c.date < end);
        if (!tempo || inner.length === 0) continue;
        const curve = (date: Ticks): Seconds => computeMillisecondsAt(date, tempo, QUARTER) / 1000;
        const [t0, t1] = [clockTime(beat.date), clockTime(end)];
        if (t1 <= t0) continue;
        // the roll's proportions within the beat, on the curve's own time for it
        const stretch = (curve(end) - curve(beat.date)) / (t1 - t0);
        const points = inner.map((c): [number, number] => {
            const target = curve(beat.date) + (beatTime(c) - t0) * stretch;
            // the date at which the curve reaches that time, by bisection
            let [lo, hi] = [beat.date, end];
            for (let k = 0; k < 30; k++) {
                const middle = (lo + hi) / 2;
                if (curve(middle) < target) lo = middle;
                else hi = middle;
            }
            return [(c.date - beat.date) / pulse, clip(((lo + hi) / 2 - beat.date) / pulse, 1e-3, 1 - 1e-3)];
        });
        const intensity = clip(powerOf(points), RUBATO_RANGE.least, RUBATO_RANGE.most);
        if (Math.abs(intensity - 1) >= MIN_RUBATO) rubatos.push({ date: beat.date, length: pulse, intensity });
    }
    return rubatos;
}

/** A fitted curve sampled at `SAMPLES` + 1 points in the roll's time. */
function sampled(
    from: Ticks,
    to: Ticks,
    clockTime: (date: Ticks) => Seconds,
    value: (date: Ticks) => number,
): Fitted {
    return {
        from,
        to,
        points: Array.from({ length: SAMPLES + 1 }, (_, k) => {
            const date = from + (k / SAMPLES) * (to - from);
            return { time: clockTime(date), value: value(date) };
        }),
    };
}

/** The take read against the roll; `movements` are in the take's time. */
export function read(
    roll: Roll,
    timing: TakeTiming,
    movements: Movements,
    options: ReadingOptions = {},
): Reading {
    const { between: voiceWeight = 1, id = () => crypto.randomUUID() } = options;
    const { section, start, pulse } = timing;
    const chords = roll.chords.filter((c) => c.date >= section.from && c.date < section.to);
    const lag = voiceLag(roll, start, movements);
    /** A moment of the take in the roll's time, the voice's lag taken off, and back. */
    const toRoll = (t: Seconds): Seconds => t + start - lag;
    const toTake = (time: Seconds): Seconds => time - start + lag;

    const taps = readTaps(roll, timing, options.tapLead);
    const spreads = spreadsOf(chords, taps.beats);
    const sites = sitesOf(chords, section, pulse);
    const boundaries = boundariesOf(roll, timing, movements, sites, toRoll);
    const gestures = gesturesOf(roll, boundaries, movements, toTake);

    /** The fine effort at a moment of the roll's time; NaN where the voice is silent. */
    const effortAt = (time: Seconds): number => {
        const frame = frameOf(toTake(time));
        return frame >= 0 && frame < movements.fine.length ? movements.fine[frame] : NaN;
    };
    /** The effort at `time`, or the nearest within `REACH` on the way towards `towards`. */
    const effortNear = (time: Seconds, towards: Seconds): number => {
        const step = Math.sign(towards - time) / FRAME_RATE;
        const limit = Math.min(REACH, Math.abs(towards - time));
        for (let t = time; Math.abs(t - time) <= limit; t += step) {
            const e = effortAt(t);
            if (Number.isFinite(e) || step === 0) return e;
        }
        return NaN;
    };
    const velocity = velocityOf(chords, effortAt);
    /**
      * The dynamics where no note sounds: the line between the neighbouring chords, plus how far the
      * voice departs there from its own line between them (a swell through a held note, a sinking
      * away). Where the voice is silent there or at either chord, the line alone.
      */
    const between = (date: Ticks): Between | null => {
        const before = roll.chords.findLast((c) => c.date < date);
        const after = roll.chords.find((c) => c.date > date);
        if (!before || !after) return null;
        const part = (date - before.date) / (after.date - before.date);
        const line = before.velocity + part * (after.velocity - before.velocity);
        const at = timeAt(roll, date);
        // the voice at each chord, or where it begins just after the first or ends just before the second
        const [e0, e1, e] = [effortNear(before.first, at), effortNear(after.first, at), effortAt(at)];
        const voiced = Number.isFinite(e0) && Number.isFinite(e1) && Number.isFinite(e);
        const beyond = voiced ? voiceWeight * velocity.scale * (e - (e0 + part * (e1 - e0))) : 0;
        return { date, velocity: Math.max(1, Math.round(line + beyond)), line, voiced };
    };
    // at every site and boundary without a chord; a boundary needs a value even where the voice is silent
    const betweens = [...new Set([...sites, ...boundaries.map((b) => b.date)])]
        .filter((date) => !roll.chords.some((c) => c.date === date))
        .sort((a, b) => a - b)
        .flatMap((date) => {
            const value = between(date);
            return value && (value.voiced || boundaries.some((b) => b.date === date)) ? [value] : [];
        });

    const beatLength = pulse / (4 * QUARTER);
    const beatTime = (c: Chord): Seconds => spreads.find((x) => x.date === c.date)?.beat ?? c.first;
    const origin = pulseOrigin(roll);
    const onPulse = (date: Ticks): boolean => (date - origin) % pulse === 0;
    const clock = clockOf(roll, beatTime, taps.silentOnsets);
    /** When the clock is at a score position, linearly interpolated. */
    const clockTime = (date: Ticks): Seconds => {
        let i = 0;
        while (i + 2 < clock.length && clock[i + 1].date <= date) i++;
        const [a, b] = [clock[i], clock[i + 1]];
        return a.time + ((date - a.date) / (b.date - a.date)) * (b.time - a.time);
    };

    const calls: TakeCall[] = [];
    const tempos: TempoInstruction[] = [];
    const fittedTempo: Fitted[] = [];
    for (const g of gestures) {
        // the tempo follows the beats (the rubato takes what happens within them) and the gesture's ends
        const beatwise = clock.filter((p) => onPulse(p.date) || p.date === g.from || p.date === g.to);
        const tempo = fitTempo(beatwise, g.from, g.to, beatLength);
        if (!tempo) continue;
        const instruction: TempoInstruction = { date: g.from, endDate: g.to, beatLength, ...tempo };
        tempos.push(instruction);
        fittedTempo.push(sampled(g.from, g.to, clockTime, (date) => getTempoAt(date, instruction)));
        calls.push({
            id: id(),
            name: 'InsertTempo',
            options: { from: g.from, to: g.to, ...tempo, beatLength, scope: 'global' },
            range: { from: g.from, to: g.to },
        });
    }

    const dynamics: FittedDynamics[] = [];
    const fittedDynamics: Fitted[] = [];
    const accents: Accents[] = [];
    for (const g of gestures) {
        const guides = betweens
            .filter((v) => v.date >= g.from && v.date <= g.to)
            .map((v): [Ticks, number] => [v.date, v.velocity]);
        const fit = fitDynamics(
            [
                ...roll.chords
                    .filter((c) => c.date >= g.from && c.date <= g.to)
                    .map((c) => ({ date: c.date, velocity: c.velocity })),
                ...guides.map(([date, value]) => ({ date, velocity: value })),
            ].sort((a, b) => a.date - b.date),
        );
        if (fit) dynamics.push(fit);
        if (fit && fit.endDate > fit.date) {
            const [x1, x2] = innerControlPointsXPositions(fit.curvature ?? 0.5, fit.protraction ?? 0);
            const target = fit.transitionTo ?? fit.volume;
            const curve = (date: Ticks): number =>
                transitionValueAt(x1, x2, fit.date, fit.endDate, fit.volume, target, date);
            fittedDynamics.push(sampled(fit.date, fit.endDate, clockTime, curve));
            const off = chords
                .filter((c) => c.date >= g.from && c.date < g.to && c.date >= fit.date && c.date <= fit.endDate)
                .map((c) => ({ date: c.date, value: c.velocity - curve(c.date) }));
            const largest = Math.max(0, ...off.map((v) => Math.abs(v.value)));
            if (largest >= MIN_ACCENT)
                accents.push({
                    from: g.from,
                    to: g.to,
                    scale: largest,
                    values: off.map((v) => ({ date: v.date, value: v.value / largest })),
                });
        }
        calls.push({
            id: id(),
            name: 'InsertDynamics',
            options: { from: g.from, to: g.to, guides: new Map(guides), scope: 'global' },
            range: { from: g.from, to: g.to },
        });
    }

    const rubatos = rubatosOf(taps.beats, chords, tempos, pulse, clockTime, beatTime);
    for (const r of rubatos)
        calls.push({
            id: id(),
            name: 'InsertRubato',
            options: { scope: 'global', date: r.date, length: r.length },
            range: { from: r.date, to: r.date + r.length },
        });
    for (const a of accents)
        calls.push({
            id: id(),
            name: 'InsertMetricalAccentuation',
            options: {
                from: a.from,
                to: a.to,
                beatLength: beatLength / 2,
                name: `pattern-${a.from}`,
                scaleTolerance: 1.5,
                neutralEnd: true,
                scope: 'global',
            },
            range: { from: a.from, to: a.to },
        });
    for (const s of spreads)
        calls.push({
            id: id(),
            name: 'InsertTemporalSpread',
            options: { scope: 'global', placement: s.placement, noteOffShiftTolerance: 2, date: s.date },
            range: { from: s.date, to: null },
        });

    return {
        lag,
        ...taps,
        spreads,
        boundaries,
        gestures,
        velocity,
        betweens,
        clock: clock.filter((p) => p.date >= section.from && p.date <= section.to),
        fitted: { tempo: fittedTempo, dynamics: fittedDynamics },
        instructions: { tempo: tempos, dynamics },
        rubatos,
        accents,
        calls,
    };
}
