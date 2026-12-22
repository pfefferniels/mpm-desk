/** Onset-cluster DTW primitives shared by the decode and the coarse windowing. */

// [knowledge] Reproduce NumPy exactly, float32 where the Python is: the backtrack decides steps
// by exact float equality, so a different rounding breaks a tie the other way.

// [knowledge] Must match `np.split(np.arange(len), np.flatnonzero(np.diff(onsets) > eps) + 1)`.
/**
 * Returns the start index of each onset cluster, one beginning wherever the onset gap exceeds
 * `eps`. An empty table yields one empty cluster.
 */
export function clusterStarts(onsets: ArrayLike<number>, eps: number): Int32Array {
    const starts: number[] = [0];
    for (let i = 1; i < onsets.length; i++) {
        if (onsets[i] - onsets[i - 1] > eps) starts.push(i);
    }
    return Int32Array.from(starts);
}

/** The pitch set of every cluster, in cluster order. */
export function clusterPitchSets(
    pitch: ArrayLike<number>,
    starts: Int32Array,
    total: number
): Set<number>[] {
    const sets: Set<number>[] = [];
    for (let k = 0; k < starts.length; k++) {
        const lo = starts[k];
        const hi = k + 1 < starts.length ? starts[k + 1] : total;
        const s = new Set<number>();
        for (let i = lo; i < hi; i++) s.add(pitch[i]);
        sets.push(s);
    }
    return sets;
}

// [knowledge] Stays float64: each caller makes its own cost and rounds to float32 only at the end.
/**
 * Returns the Jaccard overlap of every score cluster with every perf cluster, row-major
 * `(sSets.length, pSets.length)`. Two empty sets score 0.
 */
export function jaccardMatrix(sSets: Set<number>[], pSets: Set<number>[]): Float64Array {
    const ns = sSets.length;
    const mp = pSets.length;
    const out = new Float64Array(ns * mp);
    for (let i = 0; i < ns; i++) {
        const ss = sSets[i];
        for (let j = 0; j < mp; j++) {
            const ps = pSets[j];
            const [small, large] = ss.size <= ps.size ? [ss, ps] : [ps, ss];
            let inter = 0;
            for (const p of small) if (large.has(p)) inter++;
            const union = ss.size + ps.size - inter;
            out[i * mp + j] = union ? inter / union : 0.0;
        }
    }
    return out;
}

/**
 * Returns the matched cluster pairs of a monotone path through `cost` (row-major `(ns, mp)`)
 * with a flat `gap` per skip, flattened as `[i0, j0, i1, j1, ...]` in increasing order.
 */
export function dtwPath(cost: Float32Array, ns: number, mp: number, gap: number): Int32Array {
    const w = mp + 1;
    const acc = new Float32Array((ns + 1) * w).fill(Infinity);
    acc[0] = 0.0;

    // [knowledge] Seed with a float64 running sum, rounded only by the store, as `np.cumsum`
    // does; at gap 0.6 it differs from the float32 steps below.
    let run = 0.0;
    for (let j = 1; j <= mp; j++) {
        run += gap;
        acc[j] = run;
    }
    run = 0.0;
    for (let i = 1; i <= ns; i++) {
        run += gap;
        acc[i * w] = run;
    }

    // Steps: float32 gap, float32 sums.
    const g = Math.fround(gap);
    for (let i = 1; i <= ns; i++) {
        const rowOff = (i - 1) * mp;
        const prevOff = (i - 1) * w;
        const curOff = i * w;
        for (let j = 1; j <= mp; j++) {
            const d = Math.fround(acc[prevOff + j - 1] + cost[rowOff + j - 1]);
            const v = Math.fround(acc[prevOff + j] + g);
            const h = Math.fround(acc[curOff + j - 1] + g);
            acc[curOff + j] = d < v ? (d < h ? d : h) : v < h ? v : h;
        }
    }

    // [knowledge] Break ties by exact equality, diagonal before vertical before horizontal, as
    // the Python does: ties occur and change the anchor map.
    const rev: number[] = [];
    let i = ns;
    let j = mp;
    while (i > 0 && j > 0) {
        const d = Math.fround(acc[(i - 1) * w + (j - 1)] + cost[(i - 1) * mp + (j - 1)]);
        const v = Math.fround(acc[(i - 1) * w + j] + g);
        const h = Math.fround(acc[i * w + (j - 1)] + g);
        const best = d < v ? (d < h ? d : h) : v < h ? v : h;
        if (best === d) {
            rev.push(i - 1, j - 1);
            i -= 1;
            j -= 1;
        } else if (best === v) {
            i -= 1;
        } else {
            j -= 1;
        }
    }

    const out = new Int32Array(rev.length);
    for (let k = 0; k < rev.length; k += 2) {
        out[rev.length - 2 - k] = rev[k];
        out[rev.length - 1 - k] = rev[k + 1];
    }
    return out;
}
