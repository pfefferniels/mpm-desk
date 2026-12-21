/**
 * How a piece is cut into model windows, and the classical baseline that places the cuts.
 * Mirrors `MLign/src/mlign/infer.py` (`accumulate_logits`, `coarse_windows`) and
 * `baseline.py:align_baseline`.
 */

// [knowledge] The baseline must match the Python exactly: one anchor moved by a note can shift a
// window boundary and change what the model sees.

import { clusterPitchSets, clusterStarts, dtwPath, jaccardMatrix } from "./dtw";
import {
    DTW_GAP_BASELINE,
    MARGIN_SEC,
    MAX_SINGLE_TOKENS,
    PERF_CLUSTER_EPS,
    PERF_MS_PER_SEC,
    PPQ,
    SCORE_CLUSTER_EPS,
    WIN_SCORE,
    type MlignRow,
    type Window,
} from "./types";

// [knowledge] No stride option: the Python derives the stride as `WIN_SCORE // 2`.
/** Overrides of the Python's module-level window constants, as a manifest's `meta.overrides`. */
export interface WindowOptions {
    /** Score notes per window. Default `WIN_SCORE`. */
    winScore?: number;
    /** At or below this many tokens the piece goes through whole. Default `MAX_SINGLE_TOKENS`. */
    maxSingleTokens?: number;
    /** Slack at each end of a window's perf range, in seconds. Default `MARGIN_SEC`. */
    marginSec?: number;
}

// [knowledge] The golden manifests' `windows` arrays are the contract for this function.
/** Returns the windows the piece is run in: one whole window if it fits `maxSingleTokens`. */
export function planWindows(row: MlignRow, options: WindowOptions = {}): Window[] {
    const n = row.score.length;
    const m = row.perf.length;
    if (2 + n + m <= (options.maxSingleTokens ?? MAX_SINGLE_TOKENS)) return [[0, n, 0, m]];
    return coarseWindows(row, options);
}

/**
 * Returns the score windows and the perf range each is paired with. Windows step by half a
 * window and stop at the first that reaches the end, so the last need not be stride-aligned.
 * Throws a `RangeError` unless `winScore` is an integer of at least 2.
 *
 * Every score note is covered, but performed notes further than `marginSec` outside a window's
 * anchors are covered by none; they reach the decode with the uncovered sentinels.
 */
export function coarseWindows(row: MlignRow, options: WindowOptions = {}): Window[] {
    const n = row.score.length;
    const m = row.perf.length;
    // [knowledge] Reject rather than repair, as the Python does: a fractional size emits
    // fractional indices, and a size below 2 never advances.
    const winScore = options.winScore ?? WIN_SCORE;
    if (!Number.isInteger(winScore) || winScore < 2) {
        throw new RangeError(
            `MLign: winScore must be an integer >= 2, got ${winScore}` +
                " (the stride is winScore >> 1 and must not be zero)"
        );
    }
    // [knowledge] `>> 1` equals Python's flooring `//` for every size the check admits; a test
    // pins `WIN_STRIDE` to this.
    const stride = winScore >> 1;
    const marginSec = options.marginSec ?? MARGIN_SEC;

    const sOnset = new Float64Array(n);
    const sPitch = new Int32Array(n);
    for (let i = 0; i < n; i++) {
        sOnset[i] = row.score[i][0] / PPQ;
        sPitch[i] = row.score[i][2];
    }
    const pOnset = new Float64Array(m);
    const pPitch = new Int32Array(m);
    for (let j = 0; j < m; j++) {
        pOnset[j] = row.perf[j][0] / PERF_MS_PER_SEC;
        pPitch[j] = row.perf[j][2];
    }

    const pairs = baselinePairs(sOnset, sPitch, pOnset, pPitch);
    if (pairs.length === 0) return [[0, n, 0, m]];

    // Fewer than two anchors fall back to the whole performance, not a neighbour's range.
    const wholeLo = pOnset[0];
    const wholeHi = pOnset[m - 1];

    const out: Window[] = [];
    for (let s0 = 0; s0 < n; s0 += stride) {
        const s1 = Math.min(n, s0 + winScore);

        let count = 0;
        let lo = Infinity;
        let hi = -Infinity;
        for (let k = 0; k < pairs.length; k += 2) {
            const si = pairs[k];
            if (si < s0 || si >= s1) continue;
            count++;
            const t = pOnset[pairs[k + 1]];
            if (t < lo) lo = t;
            if (t > hi) hi = t;
        }

        let tLo: number;
        let tHi: number;
        if (count < 2) {
            tLo = wholeLo;
            tHi = wholeHi;
        } else {
            tLo = lo - marginSec;
            tHi = hi + marginSec;
        }

        // Inclusive at both ends: the first note at or after `tLo`, one past the last at or
        // before `tHi`.
        let p0 = searchSortedLeft(pOnset, tLo);
        let p1 = searchSortedRight(pOnset, tHi);
        p0 = Math.max(0, p0);
        p1 = Math.min(m, Math.max(p1, p0 + 1));

        out.push([s0, s1, p0, p1]);
        if (s1 >= n) break;
    }
    return out;
}

/**
 * Returns the baseline aligner's matched pairs, flattened as `[s0, p0, s1, p1, ...]` in
 * increasing score order: equal pitches paired inside the cluster pairs of an onset-cluster DTW
 * with Jaccard-distance costs.
 */
export function baselinePairs(
    sOnset: ArrayLike<number>,
    sPitch: ArrayLike<number>,
    pOnset: ArrayLike<number>,
    pPitch: ArrayLike<number>
): Int32Array {
    const n = sOnset.length;
    const m = pOnset.length;

    // The score eps separates distinct onsets only; the perf eps groups a struck chord.
    const sStarts = clusterStarts(sOnset, SCORE_CLUSTER_EPS);
    const pStarts = clusterStarts(pOnset, PERF_CLUSTER_EPS);
    const ns = sStarts.length;
    const mp = pStarts.length;

    const overlap = jaccardMatrix(
        clusterPitchSets(sPitch, sStarts, n),
        clusterPitchSets(pPitch, pStarts, m)
    );
    const cost = new Float32Array(ns * mp);
    for (let k = 0; k < cost.length; k++) cost[k] = 1.0 - overlap[k];

    const path = dtwPath(cost, ns, mp, DTW_GAP_BASELINE);

    // [knowledge] Keep these shared across cluster pairs, as in the Python, though they cannot
    // fire: the iteration order must stay the Python's.
    const matchedS = new Uint8Array(n);
    const matchedP = new Uint8Array(m);
    const out: number[] = [];

    for (let k = 0; k < path.length; k += 2) {
        const ci = path[k];
        const cj = path[k + 1];
        const sLo = sStarts[ci];
        const sHi = ci + 1 < ns ? sStarts[ci + 1] : n;
        const pLo = pStarts[cj];
        const pHi = cj + 1 < mp ? pStarts[cj + 1] : m;

        // [knowledge] Take each pitch queue's front, as `cand.pop(0)` does, so a repeated pitch
        // pairs in table order.
        const byPitch = new Map<number, number[]>();
        for (let j = pLo; j < pHi; j++) {
            if (matchedP[j]) continue;
            const queue = byPitch.get(pPitch[j]);
            if (queue) queue.push(j);
            else byPitch.set(pPitch[j], [j]);
        }

        for (let i = sLo; i < sHi; i++) {
            if (matchedS[i]) continue;
            const cand = byPitch.get(sPitch[i]);
            if (!cand || cand.length === 0) continue;
            const pk = cand.shift() as number;
            out.push(i, pk);
            matchedS[i] = 1;
            matchedP[pk] = 1;
        }
    }

    return Int32Array.from(out);
}

/** First index whose value is `>= v`; `np.searchsorted(a, v, "left")`. */
function searchSortedLeft(a: ArrayLike<number>, v: number): number {
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (a[mid] < v) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

/** First index whose value is `> v`; `np.searchsorted(a, v, "right")`. */
function searchSortedRight(a: ArrayLike<number>, v: number): number {
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (a[mid] <= v) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}
