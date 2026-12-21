/** Shared types for the MLign port of `MLign/src/mlign/infer.py`. */

/** A score note. Onset and duration are in quarter notes. */
export interface ScoreNote {
    id: string;
    onset: number;
    duration: number;
    pitch: number;
    voice: number;
}

/** A performed note. Onset and duration are in seconds. */
export interface PerfNote {
    id: string;
    onset: number;
    duration: number;
    pitch: number;
    velocity: number;
}

/** `[onset_ticks, duration_ticks, pitch, voice % 5]`, PPQ 720. */
export type ScoreRow = [number, number, number, number];

/** `[onset_ms, duration_ms, pitch, velocity]`. */
export type PerfRow = [number, number, number, number];

// [knowledge] Keep these float64: NumPy divides back to seconds in float64, and float32 ticks
// perturb the onsets whose equality sets DTW cluster boundaries.
/** Both note tables in the model's units: score time in PPQ-720 ticks, performance time in ms. */
export interface MlignRow {
    score: ScoreRow[];
    perf: PerfRow[];
}

/** A model window over the two tables: score `[s0, s1)` against perf `[p0, p1)`. */
export type Window = readonly [s0: number, s1: number, p0: number, p1: number];

// [knowledge] Detect the kind from the graph's outputs (`attr_gate` means factored), never from
// the file name.
/**
 * How the attribution head's row is built. `"none"`: a raw `[attr | attr_none]` row, read by
 * softmax. `"factored"`: rebuilt from three factors (see `attribution.ts`) and already
 * normalized, so read by exponentiating.
 */
export type AttrConditioned = "none" | "factored";

// [knowledge] `attrGate` stays raw: the conditioning is nonlinear in a whole row and needs the
// match head's `sim` / `nullP`, so `attribution.ts` applies it once, after windows are averaged.
/**
 * The model's accumulated output for a whole piece.
 *
 * `sim` is row-major `(n, m)`; cells no window covered hold `UNCOVERED_SIM` and their `nullS` /
 * `nullP` entries `UNCOVERED_NULL`, which decodes those notes as deletions / insertions. `attr`,
 * present only when requested, is row-major `(m, n)` with its "not an ornament" column in
 * `attrNone`. `attrGate`, one logit per played note, marks a `"factored"` head.
 */
export interface SimBundle {
    n: number;
    m: number;
    sim: Float32Array;
    nullS: Float32Array;
    nullP: Float32Array;
    attr?: Float32Array;
    attrNone?: Float32Array;
    attrGate?: Float32Array;
}

/** An alignment triple over table indices, as `decode` emits them. */
export type IndexTriple =
    | { label: "match"; scoreIdx: number; perfIdx: number; confidence: number }
    | { label: "deletion"; scoreIdx: number; confidence: number }
    | { label: "insertion"; perfIdx: number; confidence: number };

/** Constants shared with the Python, checked against the golden manifests' `meta.constants`. */
export const PPQ = 720.0;
export const PERF_MS_PER_SEC = 1000.0;
export const MARKER_PITCH = 128;
export const MAX_SINGLE_TOKENS = 2000;
export const WIN_SCORE = 384;
/** The window stride, which the Python derives as `WIN_SCORE // 2`. */
export const WIN_STRIDE = WIN_SCORE >> 1;
export const MARGIN_SEC = 3.0;
export const UNCOVERED_SIM = -1e9;
export const UNCOVERED_NULL = 1e9;
// [knowledge] Part of the model contract: without it a certain match sends log P(insertion) to
// minus infinity and loses the row's ornament ranking.
/** Floor on a `"factored"` attribution row's match-head terms (`NoteAligner.LOG_FLOOR`). */
export const LOG_FLOOR = -12.0;
export const ANCHOR_CONF = 0.35;
export const TOL_SEC = 1.0;
export const SKIP_FACTOR = 0.6;
export const ASSIGN_INF = 1e18;
export const CONF_BONUS_FACTOR = 0.5;
export const RESCUE_SEC = 0.35;
export const DTW_GAP_DECODE = 0.6;
export const DTW_GAP_BASELINE = 0.75;
export const DTW_CONF_GAIN = 20.0;
export const SCORE_CLUSTER_EPS = 1e-9;
export const PERF_CLUSTER_EPS = 0.05;
