/**
 * The body's tracks read as movements: phrases and the breaths between them, the swells and turns
 * of the effort, the sung notes, and where the lips open. These are what reading.ts sets against
 * the roll.
 */
import { median, percentile } from './math';
import type { Seconds } from './units';
import { FRAME_RATE, frameOf, timeOf, type Tracks } from './body';

/** A stretch the voice sounds through on one breath. */
export interface Phrase {
    readonly from: Seconds;
    readonly to: Seconds;
}

/** The silence between two phrases. */
export interface Breath {
    readonly from: Seconds;
    readonly to: Seconds;
}

/** A stretch over which the effort grows, shrinks, or holds. */
export interface Swell {
    readonly kind: 'grow' | 'shrink' | 'hold';
    readonly from: Seconds;
    readonly to: Seconds;
    /** The effort at either end, dB. */
    readonly fromDb: number;
    readonly toDb: number;
    /** Where between `from` (0) and `to` (1) half of the change is made. */
    readonly halfAt: number;
}

/** A local extreme of the effort. */
export interface Turn {
    readonly at: Seconds;
    readonly kind: 'peak' | 'trough';
    readonly db: number;
}

/** A stretch sung on one pitch. */
export interface VoiceNote {
    readonly from: Seconds;
    readonly to: Seconds;
    /** The median pitch, in semitones above 1 Hz. */
    readonly semitones: number;
    /** How it began: after a breath, by a pitch slide, or after a stop within the phrase. */
    readonly onset: 'breath' | 'slide' | 'pulse';
}

/** A stretch with the lips open. */
export interface Opening {
    readonly from: Seconds;
    readonly to: Seconds;
    readonly peak: number;
}

export interface Movements {
    readonly phrases: readonly Phrase[];
    readonly breaths: readonly Breath[];
    readonly swells: readonly Swell[];
    readonly turns: readonly Turn[];
    readonly notes: readonly VoiceNote[];
    readonly openings: readonly Opening[];
    /**
      * The effort per frame: lung pressure in dB against its 90th percentile, its dips filled and
      * smoothed by `MovementOptions.smoothing`; NaN outside the phrases.
      */
    readonly effort: Float32Array;
    /** The same, smoothed only lightly: what the dynamics between the roll's notes are read from. */
    readonly fine: Float32Array;
}

export interface MovementOptions {
    /** How long the effort is smoothed over before its turns are found, s. */
    readonly smoothing?: Seconds;
    /** How far (dB) the effort must move on both sides of a turn. */
    readonly prominence?: number;
}

const DEFAULTS: Required<MovementOptions> = { smoothing: 0.6, prominence: 2 };
/** A silence at least this long is a breath; a shorter one is a stop within the phrase. */
const BREATH_GAP: Seconds = 0.18;
/** A phrase shorter than this is a click or a catch of air, not voice. */
const MIN_PHRASE: Seconds = 0.12;
/** A pressure dip shorter than this begins a note rather than changing the effort. */
const DIP: Seconds = 0.3;
/** How long the `fine` effort is smoothed over. */
const FINE_SMOOTHING: Seconds = 0.15;
/** Frames at either end of a phrase left out of its effort, at most: the voice comes and goes. */
const PHRASE_EDGE = 6;
/** The fewest frames an effort curve is read from. */
const MIN_CURVE = 3;
/** The pitch has moved to a new note when it is this far (semitones) from the note's own. */
const PITCH_STEP = 1.2;
/** How long a new pitch must hold to be a note. */
const SETTLE: Seconds = 0.06;
/** The frames a note's pitch is taken from: its first 200 ms. */
const NOTE_REFERENCE = 40;
/** The lips count as open from this opening on, for at least `MIN_OPENING_LENGTH`. */
const MIN_OPENING = 0.08;
const MIN_OPENING_LENGTH: Seconds = 0.15;
/** The percentile of the pressure the effort is measured against. */
const EFFORT_REFERENCE = 0.9;

/** The curve with its dips filled: the maximum over `width` frames, then the minimum of those. */
function overDips(values: Float32Array, width: number): Float32Array {
    const half = width >> 1;
    const extreme = (x: Float32Array, pick: (a: number, b: number) => number): Float32Array =>
        x.map((_, i) => {
            let best = x[i];
            for (let k = Math.max(0, i - half); k <= Math.min(x.length - 1, i + half); k++) best = pick(best, x[k]);
            return best;
        });
    return extreme(extreme(values, Math.max), Math.min);
}

/** A running mean over `width` frames, applied twice (a triangular window). */
function smoothed(values: Float32Array, width: number): Float32Array {
    const once = (x: Float32Array): Float32Array =>
        x.map((_, i) => {
            const lo = Math.max(0, i - (width >> 1));
            const hi = Math.min(x.length - 1, i + (width >> 1));
            let sum = 0;
            for (let k = lo; k <= hi; k++) sum += x[k];
            return sum / (hi - lo + 1);
        });
    return once(once(values));
}

/**
  * The frames of a curve's local extremes that stand out by `prominence` on both sides, peaks and
  * troughs alternating.
  */
export function turnsOf(curve: Float32Array, prominence: number): { at: number; kind: 'peak' | 'trough' }[] {
    const out: { at: number; kind: 'peak' | 'trough' }[] = [];
    // the highest and lowest frames since the last turn, and the value on the other side of each
    // when it was reached: before the first turn an extreme must have been approached by `prominence`
    let high = 0;
    let low = 0;
    let belowHigh = curve[0];
    let aboveLow = curve[0];
    let looking: 'peak' | 'trough' | null = null;
    for (let i = 1; i < curve.length; i++) {
        if (looking !== 'trough' && curve[i] > curve[high]) {
            high = i;
            belowHigh = curve[low];
        }
        if (looking !== 'peak' && curve[i] < curve[low]) {
            low = i;
            aboveLow = curve[high];
        }
        if (looking !== 'trough' && curve[high] - curve[i] >= prominence) {
            if (looking === 'peak' || curve[high] - belowHigh >= prominence) out.push({ at: high, kind: 'peak' });
            looking = 'trough';
            low = i;
        } else if (looking !== 'peak' && curve[i] - curve[low] >= prominence) {
            if (looking === 'trough' || aboveLow - curve[low] >= prominence) out.push({ at: low, kind: 'trough' });
            looking = 'peak';
            high = i;
        }
    }
    return out;
}

/** Where a monotone stretch [a, b] of the curve has made half of its change, 0 to 1. */
function halfway(curve: Float32Array, a: number, b: number): number {
    const half = (curve[a] + curve[b]) / 2;
    const rising = curve[b] > curve[a];
    for (let i = a; i < b; i++) {
        const here = curve[i];
        const next = curve[i + 1];
        if (rising ? here <= half && next >= half : here >= half && next <= half) {
            const f = next === here ? 0 : (half - here) / (next - here);
            return (i + f - a) / (b - a);
        }
    }
    return 0.5;
}

/** The phrases as frame ranges [from, to): voiced runs joined over gaps shorter than a breath. */
function phraseRuns(voiced: Uint8Array): [number, number][] {
    const gap = frameOf(BREATH_GAP);
    const runs: [number, number][] = [];
    for (let i = 0; i < voiced.length; i++) {
        if (!voiced[i]) continue;
        let j = i;
        while (j < voiced.length && voiced[j]) j++;
        const last = runs.at(-1);
        if (last && i - last[1] < gap) last[1] = j;
        else runs.push([i, j]);
        i = j;
    }
    const shortest = frameOf(MIN_PHRASE);
    return runs.filter(([a, b]) => b - a >= shortest);
}

/** The effort over the phrases, and its swells and turns. */
function effortOf(
    pressure: Float32Array,
    voiced: Uint8Array,
    runs: readonly (readonly [number, number])[],
    options: Required<MovementOptions>,
): Pick<Movements, 'effort' | 'fine' | 'swells' | 'turns'> {
    const pushed = pressure.filter((p, i) => voiced[i] && p > 0);
    const reference = pushed.length > 0 ? percentile(pushed, EFFORT_REFERENCE) : 1;
    const raw = pressure.map((p) => 20 * Math.log10(Math.max(p, 1) / reference));
    const effort = new Float32Array(pressure.length).fill(NaN);
    const fine = new Float32Array(pressure.length).fill(NaN);
    const width = Math.max(1, Math.round((options.smoothing * FRAME_RATE) / 2));
    const fineWidth = Math.max(1, Math.round((FINE_SMOOTHING * FRAME_RATE) / 2));
    const dip = Math.max(1, frameOf(DIP));
    const swells: Swell[] = [];
    const turns: Turn[] = [];
    for (const [a, b] of runs) {
        const edge = Math.min(PHRASE_EDGE, (b - a) >> 2);
        const from = a + edge;
        const to = b - edge;
        if (to - from < MIN_CURVE) continue;
        // a stop within the phrase leaves no pressure: the effort is carried across it
        const filled = raw.slice(from, to);
        for (let i = 1; i < filled.length; i++) if (!voiced[from + i]) filled[i] = filled[i - 1];
        const whole = overDips(filled, dip);
        const curve = smoothed(whole, width);
        effort.set(curve, from);
        fine.set(smoothed(whole, fineWidth), from);
        const inner = turnsOf(curve, options.prominence);
        for (const t of inner) turns.push({ at: timeOf(from + t.at), kind: t.kind, db: curve[t.at] });
        const marks = [0, ...inner.map((t) => t.at), curve.length - 1];
        for (let k = 0; k + 1 < marks.length; k++) {
            const [p, q] = [marks[k], marks[k + 1]];
            if (q <= p) continue;
            const change = curve[q] - curve[p];
            swells.push({
                kind: Math.abs(change) < options.prominence ? 'hold' : change > 0 ? 'grow' : 'shrink',
                from: timeOf(from + p),
                to: timeOf(from + q),
                fromDb: curve[p],
                toDb: curve[q],
                halfAt: halfway(curve, p, q),
            });
        }
    }
    return { effort, fine, swells, turns };
}

/** The sung notes: a new one begins where the pitch leaves the note's own by a step and stays away. */
function notesOf(
    f0: Float32Array,
    voiced: Uint8Array,
    runs: readonly (readonly [number, number])[],
): VoiceNote[] {
    const notes: VoiceNote[] = [];
    const st = f0.map((hz) => 12 * Math.log2(Math.max(hz, 1)));
    const settle = frameOf(SETTLE);
    for (const [a, b] of runs) {
        let start = a;
        let onset: VoiceNote['onset'] = 'breath';
        const close = (end: number): void => {
            if (end - start < settle) return;
            const pitches: number[] = [];
            for (let i = start; i < end; i++) if (voiced[i]) pitches.push(st[i]);
            if (pitches.length === 0) return;
            notes.push({ from: timeOf(start), to: timeOf(end), semitones: median(pitches), onset });
        };
        let reference: number[] = [];
        for (let i = a; i < b; i++) {
            if (!voiced[i]) {
                if (i > a && voiced[i - 1]) close(i);
                if (i + 1 < b && voiced[i + 1]) {
                    start = i + 1;
                    onset = 'pulse';
                    reference = [];
                }
                continue;
            }
            reference.push(st[i]);
            const centre = median(reference.slice(0, NOTE_REFERENCE));
            const away = (k: number): boolean => Math.abs(st[k] - centre) >= PITCH_STEP;
            if (reference.length > settle && away(i)) {
                let stays = true;
                for (let k = i; k < Math.min(b, i + settle); k++) if (voiced[k] && !away(k)) stays = false;
                if (stays) {
                    close(i);
                    start = i;
                    onset = 'slide';
                    reference = [st[i]];
                }
            }
        }
        close(b);
    }
    return notes;
}

/** Where the lips stand open within the phrases. */
function openingsOf(
    opening: Float32Array,
    voiced: Uint8Array,
    runs: readonly (readonly [number, number])[],
): Opening[] {
    const inPhrase = new Uint8Array(opening.length);
    for (const [a, b] of runs) inPhrase.fill(1, a, b);
    const open = (i: number): boolean => inPhrase[i] === 1 && voiced[i] === 1 && opening[i] >= MIN_OPENING;
    const shortest = frameOf(MIN_OPENING_LENGTH);
    const openings: Opening[] = [];
    for (let i = 0; i < opening.length; i++) {
        if (!open(i)) continue;
        let j = i;
        let peak = i;
        while (j < opening.length && open(j)) {
            if (opening[j] > opening[peak]) peak = j;
            j++;
        }
        if (j - i >= shortest) openings.push({ from: timeOf(i), to: timeOf(j), peak: opening[peak] });
        i = j;
    }
    return openings;
}

/** The movements of the tracks; `voiced` marks the frames in which the voice sounds. */
export function movementsOf(tracks: Tracks, voiced: Uint8Array, options: MovementOptions = {}): Movements {
    const runs = phraseRuns(voiced);
    return {
        phrases: runs.map(([a, b]) => ({ from: timeOf(a), to: timeOf(b) })),
        breaths: runs.slice(1).map(([a], k) => ({ from: timeOf(runs[k][1]), to: timeOf(a) })),
        ...effortOf(tracks.pressure, voiced, runs, { ...DEFAULTS, ...options }),
        notes: notesOf(tracks.f0, voiced, runs),
        openings: openingsOf(tracks.opening, voiced, runs),
    };
}
