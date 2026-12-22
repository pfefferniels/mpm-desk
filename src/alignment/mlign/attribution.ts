/**
 * Which written note a played note ornaments, read out of the attribution head. Reference: MLign
 * `src/mlign/infer.py`, `Ornaments` and `ORNAMENT_MIN_PROB`.
 */

// [knowledge] Never feed an attribution back into the alignment: the head is its own map, and the
// match similarity is trained to send ornament notes to the null column.

import type { SimBundle } from "./types";
import { LOG_FLOOR, UNCOVERED_SIM } from "./types";

/**
 * What the head says about one played note, with the same meaning under every checkpoint.
 * Decide on `gate * share`, never on `confidence`, which lets the match head veto the answer.
 */
interface Attributed {
    /** Index into the score table of the note it most likely ornaments. */
    scoreIdx: number;
    /** The row's mass on that note, "not an ornament" included in the total. */
    confidence: number;
    /** That note's share of the mass on ornamenting anything at all. */
    share: number;
    /**
     * P(this elaborates a written note at all | it is an insertion): the half of the answer the
     * match head cannot veto. The graph's own gate under a `"factored"` head, else read off the
     * row with "not an ornament" set aside, as the Python does.
     */
    gate: number;
}

/**
 * Returns one played note's attribution row as a log-distribution over the `n` written notes and
 * "not an ornament" at index `n`, uncovered cells at `-Infinity`; `undefined` when there is no
 * head or no window covered the note. `out`, of length `n + 1`, is reused when given.
 */
export function attributionRow(
    bundle: SimBundle,
    j: number,
    out?: Float64Array
): Float64Array | undefined {
    const { n, attr, attrNone, attrGate } = bundle;
    if (!attr || !attrNone) return undefined;

    const covered = attrGate ? attrGate[j] : attrNone[j];
    if (covered <= UNCOVERED_SIM) return undefined;

    const row = out ?? new Float64Array(n + 1);
    if (row.length !== n + 1) {
        throw new Error(`MLign: attribution scratch buffer is ${row.length}, expected ${n + 1}`);
    }

    const attrOff = j * n;
    if (!attrGate) {
        // Unconditioned: the raw row, log-softmaxed.
        for (let i = 0; i < n; i++) {
            const logit = attr[attrOff + i];
            row[i] = logit <= UNCOVERED_SIM ? -Infinity : logit;
        }
        row[n] = attrNone[j];

        const lse = logSumExp(row);
        for (let i = 0; i <= n; i++) row[i] -= lse;
        return row;
    }

    // Factored: the match head's two terms, from the accumulated p->s row in `sim` / `nullP`.
    const { logIns, logMatched } = matchEvidence(bundle, j);

    // Then the ranking, normalized over the written notes alone.
    for (let i = 0; i < n; i++) {
        const logit = attr[attrOff + i];
        row[i] = logit <= UNCOVERED_SIM ? -Infinity : logit;
    }
    const rankLse = logSumExp(row, n);

    const gate = attrGate[j];
    // P(anchor = i) = P(insertion) x P(elaborates | insertion) x P(i | elaborates)
    const ornament = logIns + logSigmoid(gate);
    for (let i = 0; i < n; i++) {
        row[i] = row[i] === -Infinity ? -Infinity : ornament + (row[i] - rankLse);
    }
    // Not an ornament: matched after all, or an insertion that elaborates nothing written.
    row[n] = logAddExp(logIns + logSigmoid(-gate), logMatched);

    return row;
}

// [knowledge] Use the host's own windowed `sim` / `nullP`: the p->s softmax the model trained on
// runs over one window's score notes, so a whole-score recomputation is a different quantity.
/**
 * Returns the floored log mass the match head puts on "insertion" and on "matched" in played
 * note `j`'s p->s row.
 */
function matchEvidence(bundle: SimBundle, j: number): { logIns: number; logMatched: number } {
    const { n, m, sim, nullP } = bundle;

    const nullLogit = nullP[j];
    let mx = nullLogit;
    for (let i = 0; i < n; i++) {
        const v = sim[i * m + j] / SIM_DIRECTIONS;
        if (v > mx) mx = v;
    }

    let matched = 0;
    for (let i = 0; i < n; i++) matched += Math.exp(sim[i * m + j] / SIM_DIRECTIONS - mx);
    const total = matched + Math.exp(nullLogit - mx);
    const lse = mx + Math.log(total);

    return {
        logIns: Math.max(nullLogit - lse, LOG_FLOOR),
        logMatched: Math.max(mx + Math.log(matched) - lse, LOG_FLOOR),
    };
}

// [knowledge] Halve `sim` but not `nullP`: accumulated `sim` holds twice the raw similarity while
// the model trained on the undoubled `logits_p2s`, and `nullP` is never doubled. The sidecar's
// `head.attribution.conditioned.match_evidence` states this.
/** How many match-head directions each accumulated `sim` cell sums. */
const SIM_DIRECTIONS = 2;

/**
 * Reads the head for every played note, keyed by perf index, without filtering. A note no window
 * covered is absent.
 */
export function attributionsOf(bundle: SimBundle): Map<number, Attributed> {
    const { n, m, attr, attrNone, attrGate } = bundle;
    const found = new Map<number, Attributed>();
    if (!attr || !attrNone) return found;

    const scratch = new Float64Array(n + 1);
    for (let j = 0; j < m; j++) {
        const row = attributionRow(bundle, j, scratch);
        if (!row) continue;

        let best = -1;
        let bestLogp = -Infinity;
        for (let i = 0; i < n; i++) {
            if (row[i] > bestLogp) {
                bestLogp = row[i];
                best = i;
            }
        }
        if (best < 0 || bestLogp === -Infinity) continue;

        // `share` measures the same mass against the ornament half of the row only.
        const ornament = logSumExp(row, n);
        found.set(j, {
            scoreIdx: best,
            confidence: Math.exp(bestLogp),
            share: Math.exp(bestLogp - ornament),
            // [knowledge] Take the gate from the graph when there is one: the row's ornament
            // half has been through the match head and the gate has not.
            gate: attrGate
                ? sigmoid(attrGate[j])
                : Math.exp(ornament - logSumExp(row)),
        });
    }

    return found;
}

/**
 * Returns `log(sum(exp(row)))` over the first `len` entries without overflow; `-Infinity` for an
 * all-`-Infinity` range.
 */
function logSumExp(row: Float64Array, len = row.length): number {
    let mx = -Infinity;
    for (let i = 0; i < len; i++) if (row[i] > mx) mx = row[i];
    if (mx === -Infinity) return -Infinity;

    let sum = 0;
    for (let i = 0; i < len; i++) sum += Math.exp(row[i] - mx);
    return mx + Math.log(sum);
}

/** `log(exp(a) + exp(b))`, without ever forming either exponential. */
function logAddExp(a: number, b: number): number {
    if (a === -Infinity) return b;
    if (b === -Infinity) return a;
    const mx = a > b ? a : b;
    return mx + Math.log1p(Math.exp(-Math.abs(a - b)));
}

/** `log(sigmoid(x))`, taking the branch that keeps `exp` below 1 either way. */
function logSigmoid(x: number): number {
    return x >= 0 ? -Math.log1p(Math.exp(-x)) : x - Math.log1p(Math.exp(x));
}

/** `sigmoid(x)`, by the same two branches, so neither tail overflows. */
function sigmoid(x: number): number {
    if (x >= 0) return 1 / (1 + Math.exp(-x));
    const e = Math.exp(x);
    return e / (1 + e);
}
