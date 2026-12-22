/** Note tables to the four tensors the model is fed. */

// [knowledge] Mirrors `MLign/src/mlign/dataset.py:featurize` (B = 1, unpadded); the `featurize`
// block of `models/mlign-v2.onnx.json` is authoritative for the layout.
// [knowledge] Compute in float64 and round to float32 only on the store into `cont`, as NumPy's
// final `.astype(np.float32)` does: earlier rounding exceeds the golden fixtures' 1e-6.

import {
    MARKER_PITCH,
    PERF_MS_PER_SEC,
    PPQ,
    type MlignRow,
    type PerfNote,
    type ScoreNote,
    type Window,
} from "./types";

/** Continuous channels per token. `cont` is `(T, N_CONT)` row-major. */
export const N_CONT = 6;

/** Score `extra` is `(voice % 5) / VOICE_SCALE`; the row already holds `voice % 5`. */
const VOICE_SCALE = 4.0;

/** Perf `extra` is `velocity / VELOCITY_SCALE - 1`. */
const VELOCITY_SCALE = 64.0;

/** Both halves share `pitch / PITCH_SCALE - 1` for the absolute-pitch channel. */
const PITCH_SCALE = 64.0;

/** The model's input for one window, ready to hand to the ONNX session. */
interface Featurized {
    /** Score notes in the window. */
    n: number;
    /** Performed notes in the window. */
    m: number;
    /** `2 + n + m`. */
    T: number;
    /** MIDI pitch per token, `MARKER_PITCH` at the two markers. */
    pitch: BigInt64Array;
    /** `(T, N_CONT)` row-major; both marker rows are all zeros. */
    cont: Float32Array;
    /** 0 across the score half (its marker included), 1 across the perf half. */
    segment: BigInt64Array;
    /** Index within the segment; restarts at 0 at the perf marker. */
    position: BigInt64Array;
}

// [knowledge] Keep the round trip through ticks and ms: the windowing divides back as the
// Python does, and skipping it diverges for onsets not from a float32.
/** Both note tables in the units the model was trained on. */
export function tablesToRow(score: readonly ScoreNote[], perf: readonly PerfNote[]): MlignRow {
    return {
        score: score.map((note) => [
            note.onset * PPQ,
            note.duration * PPQ,
            Math.trunc(note.pitch),
            // [knowledge] Python's `%` is non-negative for a negative operand; JavaScript's is not.
            ((Math.trunc(note.voice) % 5) + 5) % 5,
        ]),
        perf: perf.map((note) => [
            note.onset * PERF_MS_PER_SEC,
            note.duration * PERF_MS_PER_SEC,
            Math.trunc(note.pitch),
            Math.trunc(note.velocity),
        ]),
    };
}

/** Featurizes score `[s0, s1)` against perf `[p0, p1)`. */
export function featurizeWindow(row: MlignRow, window: Window): Featurized {
    const [s0, s1, p0, p1] = window;
    const n = s1 - s0;
    const m = p1 - p0;
    const T = 2 + n + m;

    const pitch = new BigInt64Array(T);
    const cont = new Float32Array(T * N_CONT);
    const segment = new BigInt64Array(T);
    const position = new BigInt64Array(T);

    const marker = BigInt(MARKER_PITCH);
    pitch[0] = marker;
    pitch[1 + n] = marker;

    let prev = 0.0;
    for (let i = 0; i < n; i++) {
        const note = row.score[s0 + i];
        const onset = note[0] / PPQ;
        // The first delta is exactly 0, as `np.diff(onset, prepend=onset[0])` gives, not a gap
        // from before the window.
        const delta = i === 0 ? 0.0 : onset - prev;
        prev = onset;
        writeCont(cont, 1 + i, delta, note[1] / PPQ, note[2], note[3] / VOICE_SCALE, 0.0);
        // Truncate as `.astype(np.int64)` does; `BigInt` throws on a non-integer.
        pitch[1 + i] = BigInt(Math.trunc(note[2]));
    }

    prev = 0.0;
    for (let j = 0; j < m; j++) {
        const note = row.perf[p0 + j];
        const onset = note[0] / PERF_MS_PER_SEC;
        const delta = j === 0 ? 0.0 : onset - prev;
        prev = onset;
        const extra = note[3] / VELOCITY_SCALE - 1.0;
        writeCont(cont, 2 + n + j, delta, note[1] / PERF_MS_PER_SEC, note[2], extra, 1.0);
        pitch[2 + n + j] = BigInt(Math.trunc(note[2]));
    }

    for (let t = 0; t <= n; t++) position[t] = BigInt(t);
    for (let t = 0; t <= m; t++) {
        segment[1 + n + t] = 1n;
        position[1 + n + t] = BigInt(t);
    }

    return { n, m, T, pitch, cont, segment, position };
}

/**
 * Writes one token's six continuous channels. `delta` and `duration` are clamped at zero, so an
 * unsorted table or a negative duration gives 0 rather than NaN.
 */
function writeCont(
    cont: Float32Array,
    token: number,
    delta: number,
    duration: number,
    pitch: number,
    extra: number,
    segFlag: number
): void {
    const o = token * N_CONT;
    cont[o] = Math.log1p(Math.max(delta, 0.0) * 2.0);
    cont[o + 1] = Math.log1p(Math.max(duration, 0.0) * 2.0);
    cont[o + 2] = pitch / PITCH_SCALE - 1.0;
    cont[o + 3] = ((pitch % 12) / 11.0) * 2.0 - 1.0;
    cont[o + 4] = extra;
    cont[o + 5] = segFlag;
}
