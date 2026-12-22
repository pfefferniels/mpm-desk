/**
 * The match head, and its accumulation over windows. The graph stops at the encoder; the head
 * follows the sidecar's `head` block and `MLign/src/mlign/infer.py::accumulate_logits`.
 */
// [knowledge] Import only types from `session.ts`, so this module pulls in no onnxruntime code.

import { featurizeWindow } from "./featurize";
import type { MlignRow, SimBundle, Window } from "./types";
import { UNCOVERED_NULL, UNCOVERED_SIM } from "./types";
import type { EncoderOutput, MlignSession } from "./session";

/** Returns `sim`, `null_col` and `null_row` for one window, read out of one forward pass. */
function windowHead(out: EncoderOutput): {
    sim: Float32Array;
    nullCol: Float32Array;
    nullRow: Float32Array;
} {
    const { n, m, T, s, p, matchS, matchP, scale } = out;
    const d = s.length / T;

    // [knowledge] Round `sim` to float32, as the reference's torch tensor is.
    const sim = new Float32Array(n * m);
    for (let i = 0; i < n; i++) {
        const sOff = (1 + i) * d;
        const rowOff = i * m;
        for (let j = 0; j < m; j++) {
            const pOff = (2 + n + j) * d;
            let dot = 0;
            for (let k = 0; k < d; k++) dot += s[sOff + k] * p[pOff + k];
            sim[rowOff + j] = Math.fround(dot * scale);
        }
    }

    // [knowledge] Read the null logits out of `match_s` / `match_p`: they precede the `out_s` /
    // `out_p` projections, so `s` and `p` cannot reproduce them.
    const nullCol = new Float32Array(n);
    for (let i = 0; i < n; i++) nullCol[i] = matchS[1 + i];

    const nullRow = new Float32Array(m);
    for (let j = 0; j < m; j++) nullRow[j] = matchP[2 + n + j];

    return { sim, nullCol, nullRow };
}

/**
 * Returns the raw attribution head for one window, row-major `(m, n)`: a distribution over score
 * notes for each played note, with its "not an ornament" logit and, from a `"factored"` graph,
 * its gate. `undefined` when the graph has no attribution head.
 */
function windowAttribution(
    out: EncoderOutput
): { attr: Float32Array; none: Float32Array; gate?: Float32Array } | undefined {
    const { n, m, T, attrS, attrP, attrNone, attrScale, attrGate } = out;
    if (!attrS || !attrP || !attrNone || attrScale === undefined) return undefined;

    const d = attrS.length / T;

    const attr = new Float32Array(m * n);
    const none = new Float32Array(m);

    for (let j = 0; j < m; j++) {
        const pOff = (2 + n + j) * d;
        const rowOff = j * n;
        for (let i = 0; i < n; i++) {
            const sOff = (1 + i) * d;
            let dot = 0;
            for (let k = 0; k < d; k++) dot += attrP[pOff + k] * attrS[sOff + k];
            attr[rowOff + i] = Math.fround(dot * attrScale);
        }

        let dot = 0;
        for (let k = 0; k < d; k++) dot += attrP[pOff + k] * attrNone[k];
        none[j] = Math.fround(dot * attrScale);
    }

    if (!attrGate) return { attr, none };

    const gate = new Float32Array(m);
    for (let j = 0; j < m; j++) gate[j] = attrGate[2 + n + j];

    return { attr, none, gate };
}

/**
 * Runs every window through the model and averages the head into one `(n, m)` similarity matrix
 * plus the two null vectors, and the attribution head when asked for and present. Cells and
 * notes no window covered keep their sentinels.
 */
export async function accumulateLogits(
    session: MlignSession,
    row: MlignRow,
    windows: readonly Window[],
    onWindow?: (done: number, total: number) => void,
    options: { attribution?: boolean } = {}
): Promise<SimBundle> {
    const n = row.score.length;
    const m = row.perf.length;
    const wantAttribution = !!options.attribution && session.hasAttribution;

    const sim = new Float32Array(n * m).fill(UNCOVERED_SIM);
    const cnt = new Float32Array(n * m);
    const nullS = new Float32Array(n);
    const nullSCnt = new Float32Array(n);
    const nullP = new Float32Array(m);
    const nullPCnt = new Float32Array(m);

    // Row-major (m, n). Averaged by `cnt` and `nullPCnt`: a window covers the same cells for both
    // heads.
    const attr = wantAttribution ? new Float32Array(m * n) : undefined;
    const attrNone = wantAttribution ? new Float32Array(m) : undefined;
    // [knowledge] Allocate only for a factored graph: its presence tells `attribution.ts` the mode.
    const attrGate =
        wantAttribution && session.attrConditioned === "factored"
            ? new Float32Array(m)
            : undefined;

    for (let w = 0; w < windows.length; w++) {
        const win = windows[w];
        const [s0, s1, p0, p1] = win;
        const ns = s1 - s0;
        const mp = p1 - p0;

        const out = await session.run(featurizeWindow(row, win), {
            attribution: wantAttribution,
        });
        if (out.n !== ns || out.m !== mp) {
            throw new Error(
                `MLign: window [${s0},${s1})x[${p0},${p1}) featurized as ` +
                    `${out.n}x${out.m}, expected ${ns}x${mp}`
            );
        }
        const { sim: block, nullCol, nullRow } = windowHead(out);

        for (let i = 0; i < ns; i++) {
            const blockOff = i * mp;
            const simOff = (s0 + i) * m + p0;
            for (let j = 0; j < mp; j++) {
                const k = simOff + j;
                // [knowledge] Add the raw similarity twice, as the reference sums `logits_s2p` and
                // its transpose: softmax is not scale-invariant.
                if (cnt[k] === 0) sim[k] = 0;
                const raw = block[blockOff + j];
                sim[k] += raw + raw;
                cnt[k] += 1;
            }
        }

        for (let i = 0; i < ns; i++) {
            nullS[s0 + i] += nullCol[i];
            nullSCnt[s0 + i] += 1;
        }
        for (let j = 0; j < mp; j++) {
            nullP[p0 + j] += nullRow[j];
            nullPCnt[p0 + j] += 1;
        }

        const attribution = attr && attrNone ? windowAttribution(out) : undefined;
        if (attribution && attr && attrNone) {
            // [knowledge] No doubling: unlike the match head, attribution has one direction.
            for (let j = 0; j < mp; j++) {
                const blockOff = j * ns;
                const attrOff = (p0 + j) * n + s0;
                for (let i = 0; i < ns; i++) {
                    attr[attrOff + i] += attribution.attr[blockOff + i];
                }
                attrNone[p0 + j] += attribution.none[j];
                if (attrGate && attribution.gate) attrGate[p0 + j] += attribution.gate[j];
            }
        }

        onWindow?.(w + 1, windows.length);
    }

    for (let k = 0; k < sim.length; k++) {
        if (cnt[k] !== 0) sim[k] /= cnt[k];
    }
    for (let i = 0; i < n; i++) {
        nullS[i] = nullSCnt[i] === 0 ? UNCOVERED_NULL : nullS[i] / nullSCnt[i];
    }
    for (let j = 0; j < m; j++) {
        nullP[j] = nullPCnt[j] === 0 ? UNCOVERED_NULL : nullP[j] / nullPCnt[j];
    }

    if (attr && attrNone) {
        for (let j = 0; j < m; j++) {
            const attrOff = j * n;
            for (let i = 0; i < n; i++) {
                const times = cnt[i * m + j];
                // An uncovered cell stays the sentinel, which drops the note from attribution.
                attr[attrOff + i] = times === 0 ? UNCOVERED_SIM : attr[attrOff + i] / times;
            }
            attrNone[j] = nullPCnt[j] === 0 ? UNCOVERED_SIM : attrNone[j] / nullPCnt[j];
            if (attrGate) {
                attrGate[j] = nullPCnt[j] === 0 ? UNCOVERED_SIM : attrGate[j] / nullPCnt[j];
            }
        }
    }

    return { n, m, sim, nullS, nullP, attr, attrNone, attrGate };
}
