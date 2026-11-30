/**
 * A recorded voice inverted into the body's tracks (body.ts). The pitch is read off the recording;
 * lung pressure, adduction and lip opening are found by analysis by synthesis: the model sings,
 * and each round corrects each track by the error it alone explains (level, high band, mid band).
 */
import { clip, median, percentile } from './math';
import type { VtlEngine } from './vtl/engine';
import { analyse, voicedFrames, type Sound } from './acoustics';
import { emptyTracks, MAX_PRESSURE, soundOf, type Body, type Tracks } from './body';

export interface InversionOptions {
    /** Rounds of synthesis and correction. */
    readonly passes?: number;
    /**
      * The lung pressure (dPa) of the voice's loud frames (its 90th percentile of level). A recording
      * does not tell absolute loudness, so the pressure is known only relative to this.
      */
    readonly anchor?: number;
    /**
      * Whether the recording's median band balance is taken as the model's resting one (folds half
      * closed, lips shut), so that a real voice and microphone's colouring is not read as movement.
      * Off for sound the model made.
      */
    readonly equalize?: boolean;
    /** Called after each round with how far the copy still is from the recording. */
    readonly onPass?: (pass: number, misfit: Misfit) => void;
}

/** How far the copy is from the recording over the voiced frames: median absolute dB. */
export interface Misfit {
    readonly level: number;
    readonly mid: number;
    readonly high: number;
}

export interface Inversion {
    readonly tracks: Tracks;
    /** The frames in which the recorded voice sounds. */
    readonly voiced: Uint8Array;
    /** The model's copy of the recording. */
    readonly copy: Float32Array;
    /** The misfit before each round's correction, and after the last. */
    readonly misfits: readonly Misfit[];
}

/** The model's level gain per tenfold lung pressure, dB. */
const DB_PER_DECADE = 22;
/** What adduction from 0 to 1 adds to the high band against the low one, dB. */
const HIGH_PER_ADDUCTION = 10;
/** What lip opening from 0 to 1 adds to the mid band against the low one, dB. */
const MID_PER_OPENING = 16;
/** The share of a round's correction applied. */
const GAIN = { pressure: 0.9, adduction: 0.6, opening: 0.6 } as const;
/**
  * Frames each correction is smoothed over: 40 ms for the pressure, which shapes every note; half a
  * second for adduction, which changes slowly and whose band a differently shaped tract colours
  * most; 100 ms for the lips.
  */
const SMOOTH = { pressure: 8, adduction: 100, opening: 20 } as const;
/** The largest error a round corrects, dB. */
const ERROR_LIMIT = { level: 12, high: 15, mid: 20 } as const;
/** The furthest a round moves adduction and opening. */
const STEP = { adduction: 0.15, opening: 0.3 } as const;
/** Frames at either end of a voiced stretch whose bands are ignored: the voice comes and goes there. */
const EDGE = 6;
/** The lowest pressure at which the model's folds vibrate. */
const MIN_PRESSURE = 300;
/** The percentile of level taken as the voice's loud frames. */
const LOUD = 0.9;
/** Frames of silence needed to measure the noise floor. */
const MIN_SILENCE = 20;
/** How far above the noise floor a band must be to count, dB. */
const NOISE_MARGIN = 6;
/** Frames the pressure fades in and out over at the edges of the voice: 25 ms. */
const GATE = 5;
const START_ADDUCTION = 0.5;

/** The values of `track` at the frames where `mask` is set. */
const where = (track: ArrayLike<number>, mask: Uint8Array): Float32Array => {
    const out: number[] = [];
    for (let i = 0; i < mask.length; i++) if (mask[i]) out.push(track[i]);
    return Float32Array.from(out);
};

/** A running mean over `width` frames, shortened at the ends. */
function smooth(values: Float32Array, width: number): Float32Array {
    const out = new Float32Array(values.length);
    const half = width >> 1;
    let sum = 0;
    for (let i = -half; i < values.length; i++) {
        const enter = i + half;
        const leave = i - half - 1;
        if (enter < values.length) sum += values[enter];
        if (leave >= 0) sum -= values[leave];
        if (i >= 0) out[i] = sum / (Math.min(values.length - 1, enter) - Math.max(0, leave + 1) + 1);
    }
    return out;
}

/** `values` where `mask` is set, linearly interpolated between such frames and held beyond them. */
function bridged(values: ArrayLike<number>, mask: Uint8Array): Float32Array {
    const out = new Float32Array(mask.length);
    let last = -1;
    for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        out[i] = values[i];
        if (last < 0) out.fill(values[i], 0, i);
        else
            for (let k = last + 1; k < i; k++)
                out[k] = out[last] + ((k - last) / (i - last)) * (values[i] - out[last]);
        last = i;
    }
    if (last >= 0) out.fill(out[last], last + 1);
    return out;
}

/** A round's correction from an error: limited, bridged over the frames outside `mask`, smoothed. */
const correction = (error: Float32Array, mask: Uint8Array, limit: number, width: number): Float32Array =>
    smooth(
        bridged(
            error.map((e) => clip(e, -limit, limit)),
            mask,
        ),
        width,
    );

/** The recording's pitch as a track: a median over 25 ms of voiced frames, bridged over silences. */
function pitchTrack(target: Sound, voiced: Uint8Array): Float32Array {
    const log = Float32Array.from(target.f0, (hz) => Math.log2(Math.max(hz, 1)));
    const steady = new Float32Array(log.length);
    const window: number[] = [];
    for (let i = 0; i < log.length; i++) {
        window.length = 0;
        for (let k = Math.max(0, i - 2); k <= Math.min(log.length - 1, i + 2); k++)
            if (voiced[k]) window.push(log[k]);
        window.sort((a, b) => a - b);
        steady[i] = window.length > 0 ? window[window.length >> 1] : log[i];
    }
    return bridged(steady, voiced).map((l) => 2 ** l);
}

/** The tracks under which the model sounds as `samples` (mono, 44.1 kHz) do. */
export function invert(
    engine: VtlEngine,
    body: Body,
    samples: Float32Array,
    options: InversionOptions = {},
): Inversion {
    const { passes = 4, anchor = 7000, equalize = true, onPass } = options;
    const target = analyse(samples);
    const voiced = voicedFrames(target);
    const n = target.count;
    const tracks = emptyTracks(n);
    const misfits: Misfit[] = [];
    if (!voiced.includes(1)) return { tracks, voiced, copy: new Float32Array(samples.length), misfits };

    tracks.f0.set(pitchTrack(target, voiced));
    const gate = smooth(Float32Array.from(voiced), GATE);
    const loud = percentile(where(target.level, voiced), LOUD);
    for (let i = 0; i < n; i++) {
        const p = anchor * 10 ** ((target.level[i] - loud) / DB_PER_DECADE);
        tracks.pressure[i] = voiced[i] ? clip(p, MIN_PRESSURE, MAX_PRESSURE) : 0;
    }
    tracks.adduction.fill(START_ADDUCTION);

    // a band is compared only where it stands above the recording's noise, away from voice edges
    const silent = Uint8Array.from(voiced, (v) => 1 - v);
    const enoughSilence = where(target.level, silent).length >= MIN_SILENCE;
    const noise = (band: Float32Array): number => (enoughSilence ? median(where(band, silent)) : -Infinity);
    const steady = Uint8Array.from(voiced, (v, i) => {
        if (!v) return 0;
        for (let k = Math.max(0, i - EDGE); k <= Math.min(n - 1, i + EDGE); k++) if (!voiced[k]) return 0;
        return 1;
    });
    const heard = (band: Float32Array): Uint8Array => {
        const floor = noise(band) + NOISE_MARGIN;
        return Uint8Array.from(steady, (v, i) => (v && band[i] > floor ? 1 : 0));
    };
    const midHeard = heard(target.mid);
    const highHeard = heard(target.high);
    const balance = (sound: Sound, band: Float32Array, i: number): number => band[i] - sound.low[i];

    let offsetMid = 0;
    let offsetHigh = 0;
    let copy: Float32Array = new Float32Array(0);
    for (let pass = 0; pass <= passes; pass++) {
        const gated = { ...tracks, pressure: tracks.pressure.map((p, i) => p * gate[i]) };
        copy = soundOf(engine, body, gated);
        const model = analyse(copy, false);
        const modelLoud = percentile(where(model.level, voiced), LOUD);
        const errLevel = new Float32Array(n);
        const errMid = new Float32Array(n);
        const errHigh = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            errLevel[i] = target.level[i] - loud - (model.level[i] - modelLoud);
            errMid[i] = balance(target, target.mid, i) - balance(model, model.mid, i);
            errHigh[i] = balance(target, target.high, i) - balance(model, model.high, i);
        }
        if (pass === 0 && equalize) {
            offsetMid = median(where(errMid, midHeard));
            offsetHigh = median(where(errHigh, highHeard));
        }
        for (let i = 0; i < n; i++) {
            errMid[i] -= offsetMid;
            errHigh[i] -= offsetHigh;
        }
        const misfit: Misfit = {
            level: median(where(errLevel, voiced).map(Math.abs)),
            mid: median(where(errMid, midHeard).map(Math.abs)),
            high: median(where(errHigh, highHeard).map(Math.abs)),
        };
        misfits.push(misfit);
        onPass?.(pass, misfit);
        if (pass === passes) break;

        const dLevel = correction(errLevel, voiced, ERROR_LIMIT.level, SMOOTH.pressure);
        const dHigh = highHeard.includes(1)
            ? correction(errHigh, highHeard, ERROR_LIMIT.high, SMOOTH.adduction)
            : null;
        const dMid = midHeard.includes(1) ? correction(errMid, midHeard, ERROR_LIMIT.mid, SMOOTH.opening) : null;
        for (let i = 0; i < n; i++) {
            if (!voiced[i]) continue;
            tracks.pressure[i] = clip(
                tracks.pressure[i] * 10 ** ((GAIN.pressure * dLevel[i]) / DB_PER_DECADE),
                MIN_PRESSURE,
                MAX_PRESSURE,
            );
        }
        for (let i = 0; i < n; i++) {
            if (dHigh) {
                const step = clip((GAIN.adduction * dHigh[i]) / HIGH_PER_ADDUCTION, -STEP.adduction, STEP.adduction);
                tracks.adduction[i] = clip(tracks.adduction[i] + step, 0, 1);
            }
            if (dMid) {
                const step = clip((GAIN.opening * dMid[i]) / MID_PER_OPENING, -STEP.opening, STEP.opening);
                tracks.opening[i] = clip(tracks.opening[i] + step, 0, 1);
            }
        }
    }
    for (let i = 0; i < n; i++) tracks.pressure[i] *= gate[i];
    return { tracks, voiced, copy, misfits };
}
