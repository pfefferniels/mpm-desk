/**
 * A voice's sound read frame by frame: its level, pitch and periodicity, and the levels of three
 * frequency bands. The inversion reads both the recording and the model's copy this way.
 */
import { clip } from './math';
import { SAMPLE_RATE } from './units';
import { makeSpectrum } from './fft';
import { HOP } from './body';

export interface Sound {
    /** Frames, `HOP` samples apart; frame i is centred on sample i · HOP. */
    readonly count: number;
    /** Level in dB (RMS over 30 ms). */
    readonly level: Float32Array;
    /** Pitch in Hz, found whether or not the frame is voiced. */
    readonly f0: Float32Array;
    /** How periodic the frame is, 0 to 1. */
    readonly periodicity: Float32Array;
    /**
      * Band levels in dB: the low band carries a hum, the mid band grows as the lips open, the high
      * band as the vocal folds close.
      */
    readonly low: Float32Array;
    readonly mid: Float32Array;
    readonly high: Float32Array;
}

/** The bands' edges in Hz: each band lies between two consecutive edges. */
const BANDS = [70, 350, 2500, 5000] as const;
/** The pitch range searched, Hz. */
const PITCH_RANGE = { low: 65, high: 520 } as const;
const LEVEL_WINDOW = Math.round(0.03 * SAMPLE_RATE);
const FFT_SIZE = 2048;
/** Added to every power before its logarithm, so that silence has a finite level. */
const FLOOR = 1e-12;
const db = (power: number): number => 10 * Math.log10(power + FLOOR);

/** The band levels of every frame, from a Hann-windowed FFT centred on it. */
function bands(samples: Float32Array, count: number): Pick<Sound, 'low' | 'mid' | 'high'> {
    const window = Float64Array.from(
        { length: FFT_SIZE },
        (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE),
    );
    const edges = BANDS.map((hz) => Math.round((hz * FFT_SIZE) / SAMPLE_RATE));
    const spectrum = makeSpectrum(FFT_SIZE, window, edges[edges.length - 1]);
    // silence of half a window at either end, so that every frame's window is there in full
    const padded = new Float32Array(samples.length + FFT_SIZE);
    padded.set(samples, FFT_SIZE / 2);
    const out = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
    for (let f = 0; f < count; f++) {
        const { re, im } = spectrum(padded, f * HOP);
        for (let b = 0; b < out.length; b++) {
            let power = 0;
            for (let k = edges[b]; k < edges[b + 1]; k++) power += re[k] * re[k] + im[k] * im[k];
            out[b][f] = db(power / (FFT_SIZE * FFT_SIZE));
        }
    }
    return { low: out[0], mid: out[1], high: out[2] };
}

/** The level of every frame. */
function levels(samples: Float32Array, count: number): Float32Array {
    // running sums of squares: each frame's window is the difference of two
    const sums = new Float64Array(samples.length + 1);
    for (let i = 0; i < samples.length; i++) sums[i + 1] = sums[i] + samples[i] * samples[i];
    const out = new Float32Array(count);
    for (let f = 0; f < count; f++) {
        const a = Math.max(0, f * HOP - (LEVEL_WINDOW >> 1));
        const b = Math.min(samples.length, a + LEVEL_WINDOW);
        out[f] = db(b > a ? (sums[b] - sums[a]) / (b - a) : 0);
    }
    return out;
}

/** The factor the pitch search lowers the sample rate by. */
const DECIMATION = 4;

/** The sound at a quarter of the rate, low-passed by two running means first. */
function decimate(samples: Float32Array): Float32Array {
    const mean = (x: Float32Array): Float32Array => {
        const out = new Float32Array(x.length);
        let sum = 0;
        for (let i = 0; i < x.length; i++) {
            sum += x[i];
            if (i >= DECIMATION) sum -= x[i - DECIMATION];
            out[i] = sum / DECIMATION;
        }
        return out;
    };
    const smooth = mean(mean(samples));
    // the two means delay the sound by DECIMATION − 1 samples
    const delay = DECIMATION - 1;
    const out = new Float32Array(Math.floor(samples.length / DECIMATION));
    for (let i = 0; i < out.length; i++) out[i] = smooth[Math.min(smooth.length - 1, i * DECIMATION + delay)];
    return out;
}

/** YIN's threshold: a normalized difference under it is a period found. */
const YIN_THRESHOLD = 0.15;

/**
  * Pitch and periodicity of every frame, by de Cheveigné and Kawahara's YIN: the first dip of the
  * normalized difference under the threshold rather than the deepest, so that a period is not
  * taken for two.
  */
function pitches(samples: Float32Array, count: number): Pick<Sound, 'f0' | 'periodicity'> {
    const x = decimate(samples);
    const rate = SAMPLE_RATE / DECIMATION;
    const minLag = Math.floor(rate / PITCH_RANGE.high);
    const maxLag = Math.ceil(rate / PITCH_RANGE.low);
    const width = 2 * maxLag;
    const f0 = new Float32Array(count);
    const periodicity = new Float32Array(count);
    const d = new Float64Array(maxLag + 2);
    for (let f = 0; f < count; f++) {
        const start = Math.round((f * HOP) / DECIMATION) - (width >> 1) - (maxLag >> 1);
        if (start < 0 || start + width + maxLag + 1 >= x.length) continue;
        let running = 0;
        let best = -1;
        let bestValue = Infinity;
        d[0] = 1;
        for (let lag = 1; lag <= maxLag + 1; lag++) {
            let sum = 0;
            for (let j = 0; j < width; j++) {
                const diff = x[start + j] - x[start + j + lag];
                sum += diff * diff;
            }
            running += sum;
            d[lag] = running > 0 ? (sum * lag) / running : 1;
        }
        for (let lag = minLag; lag <= maxLag; lag++) {
            if (d[lag] < YIN_THRESHOLD) {
                while (lag + 1 <= maxLag && d[lag + 1] < d[lag]) lag++;
                best = lag;
                bestValue = d[lag];
                break;
            }
            if (d[lag] < bestValue) {
                best = lag;
                bestValue = d[lag];
            }
        }
        if (best < 0) continue;
        // the dip's bottom between lags, by a parabola through its three points
        const a = d[best - 1];
        const b = d[best];
        const c = d[best + 1];
        const curve = a - 2 * b + c;
        const shift = curve > 0 ? clip((0.5 * (a - c)) / curve, -0.5, 0.5) : 0;
        f0[f] = rate / (best + shift);
        periodicity[f] = clip(1 - bestValue, 0, 1);
    }
    return { f0, periodicity };
}

/**
  * A sound (at 44.1 kHz), read frame by frame. With `pitch` false the pitch search, most of the
  * work, is skipped (the model's copy is given its pitch).
  */
export function analyse(samples: Float32Array, pitch = true): Sound {
    const count = Math.floor(samples.length / HOP);
    const unpitched = { f0: new Float32Array(count), periodicity: new Float32Array(count) };
    return {
        count,
        level: levels(samples, count),
        ...(pitch ? pitches(samples, count) : unpitched),
        ...bands(samples, count),
    };
}

/** A voiced frame lies no further than this under the loudest frames, dB. */
const VOICED_RANGE = 45;
const MIN_PERIODICITY = 0.7;
/** A run of frames shorter than this inside the opposite is taken for its surroundings. */
const MIN_RUN = 4;

/** The frames in which the vocal folds vibrate: periodic and loud enough. */
export function voicedFrames(sound: Sound): Uint8Array {
    const sorted = Float32Array.from(sound.level).sort();
    const top = sorted[Math.floor(0.98 * (sorted.length - 1))];
    const raw = Uint8Array.from({ length: sound.count }, (_, i) =>
        sound.periodicity[i] >= MIN_PERIODICITY && sound.level[i] > top - VOICED_RANGE ? 1 : 0,
    );
    const out = raw.slice();
    let i = 0;
    while (i < raw.length) {
        let j = i;
        while (j < raw.length && raw[j] === raw[i]) j++;
        if (j - i < MIN_RUN && i > 0 && j < raw.length) out.fill(1 - raw[i], i, j);
        i = j;
    }
    return out;
}
