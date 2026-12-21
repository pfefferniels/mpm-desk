/** The MLign encoder under onnxruntime-web; `accumulate.ts` computes the heads from its outputs. */

// [knowledge] The `.onnx.json` sidecar beside each model file is the contract for these shapes.
// [knowledge] Keep this module DOM-free, so it can move behind a Web Worker.

import { defaultModelUrl } from "./models";
import type { AttrConditioned } from "./types";
import * as ort from "onnxruntime-web/wasm";
// [knowledge] Import the binary from this root-level subpath: `dist/` is not exported (a build
// error under Vite 8). `?url` emits a hashed asset under the configured `base`.
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";


// [knowledge] Keep the integer inputs `BigInt64Array`: the graph declares int64 and ORT throws
// at run time on an `Int32Array`.
/** One window's model inputs, as `featurize.ts` produces them; `T === 2 + n + m`. */
export interface ModelFeeds {
    /** Score notes in this window. */
    n: number;
    /** Performed notes in this window. */
    m: number;
    /** MIDI pitch per token, `MARKER_PITCH` at the two markers. Length `T`. */
    pitch: BigInt64Array;
    /** Continuous features, row-major `(T, 6)`. */
    cont: Float32Array;
    /** 0 for the score half (marker included), 1 for the perf half. Length `T`. */
    segment: BigInt64Array;
    /** Index within the segment, restarting at the perf marker. Length `T`. */
    position: BigInt64Array;
}

/**
 * The raw graph outputs for one window, indexed by token: `s` row `1 + i` is score note `i` and
 * `p` row `2 + n + j` is performed note `j`.
 */
export interface EncoderOutput {
    n: number;
    m: number;
    /** `2 + n + m`. */
    T: number;
    /** `out_s(encoder output)`, row-major `(T, D_MODEL)`. */
    s: Float32Array;
    /** `out_p(encoder output)`, row-major `(T, D_MODEL)`. */
    p: Float32Array;
    /** Deletion logit per token, length `T`, taken before the projection. */
    matchS: Float32Array;
    /** Insertion logit per token, length `T`. */
    matchP: Float32Array;
    /** The learned logit scale. A graph constant, but read it rather than hardcode it. */
    scale: number;
    /** The attribution head's score side, row-major `(T, D_MODEL)`, when asked for. */
    attrS?: Float32Array;
    /** Its performance side, row-major `(T, D_MODEL)`. */
    attrP?: Float32Array;
    /** The learned "not an ornament" vector, length `D_MODEL`. */
    attrNone?: Float32Array;
    /** The attribution head's own logit scale, which is not `scale`. */
    attrScale?: number;
    /**
     * Per-token logit that an insertion elaborates a written note, length `T`; only a
     * `"factored"` graph emits it.
     */
    attrGate?: Float32Array;
}

/** What one forward pass should return. */
export interface RunOptions {
    /** Also return the attribution head's vectors, which double what a window carries back. */
    attribution?: boolean;
}

/** A loaded model, ready to run windows through. */
export interface MlignSession {
    /** Forward one window. Rejects rather than hanging if the window is too big. */
    run(feeds: ModelFeeds, options?: RunOptions): Promise<EncoderOutput>;
    /** Whether this graph carries the ornament-attribution head; alignment works either way. */
    readonly hasAttribution: boolean;
    /**
     * How this graph's attribution row is built, read off its output names; `"none"` for a graph
     * with no attribution head.
     */
    readonly attrConditioned: AttrConditioned;
    /** Free the WASM-side session. */
    release(): Promise<void>;
}


let ortConfigured = false;

/**
 * Point ORT at the bundled WASM binary and pin it to one thread. Idempotent;
 * ORT reads these only when the first session is created.
 */
function configureOrt(): void {
    if (ortConfigured) return;
    ortConfigured = true;

    ort.env.wasm.wasmPaths = { wasm: wasmUrl };

    // [knowledge] One thread: GitHub Pages cannot send COOP/COEP, so threads never start, and
    // pinning keeps timings equal everywhere. A feature detect must test `crossOriginIsolated`,
    // not `SharedArrayBuffer`, which Chrome exposes even when the page is not isolated.
    ort.env.wasm.numThreads = 1;
}

interface CreateSessionOptions {
    /** Overrides `defaultModelUrl()`. Ignored when `modelBytes` is given. */
    modelUrl?: string;
    /** Pre-fetched weights, e.g. when the caller wants its own progress bar. */
    modelBytes?: Uint8Array;
}

/**
 * Fetches the weights and creates the session. Create one and keep it: each call downloads the
 * model and builds the graph.
 */
export async function createMlignSession(
    options: CreateSessionOptions = {}
): Promise<MlignSession> {
    configureOrt();

    let bytes = options.modelBytes;
    if (!bytes) {
        const url = options.modelUrl ?? defaultModelUrl();
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`MLign: could not fetch ${url} (HTTP ${response.status})`);
        }
        bytes = new Uint8Array(await response.arrayBuffer());
    }

    const session = await ort.InferenceSession.create(bytes, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
    });

    const hasAttribution = session.outputNames.includes("attr_s");
    const attrConditioned: AttrConditioned =
        hasAttribution && session.outputNames.includes("attr_gate") ? "factored" : "none";

    const ALIGNMENT_OUTPUTS = ["s", "p", "match_s", "match_p", "scale"];
    const ATTRIBUTION_OUTPUTS = [
        ...ALIGNMENT_OUTPUTS,
        "attr_s",
        "attr_p",
        "attr_none",
        "attr_scale",
        ...(attrConditioned === "factored" ? ["attr_gate"] : []),
    ];

    return {
        hasAttribution,
        attrConditioned,

        async run(feeds: ModelFeeds, options: RunOptions = {}): Promise<EncoderOutput> {
            const { n, m } = feeds;
            const T = 2 + n + m;
            const wantAttribution = !!options.attribution && hasAttribution;

            let results: ort.InferenceSession.OnnxValueMapType;
            try {
                // Name the outputs: the attribution vectors are as large as `s` and `p` together.
                results = await session.run(
                    {
                        pitch: new ort.Tensor("int64", feeds.pitch, [1, T]),
                        cont: new ort.Tensor("float32", feeds.cont, [1, T, 6]),
                        segment: new ort.Tensor("int64", feeds.segment, [1, T]),
                        position: new ort.Tensor("int64", feeds.position, [1, T]),
                    },
                    wantAttribution ? ATTRIBUTION_OUTPUTS : ALIGNMENT_OUTPUTS
                );
            } catch (cause) {
                // [knowledge] A long window exhausts ORT's 32-bit WASM heap (the dense (1, H, T, T)
                // position bias) as a `std::bad_alloc`; the session survives, so report the size.
                throw new Error(
                    `MLign: inference failed at ${T} tokens (${n} score, ${m} performed notes)`,
                    { cause }
                );
            }

            return {
                n,
                m,
                T,
                s: results.s.data as Float32Array,
                p: results.p.data as Float32Array,
                matchS: results.match_s.data as Float32Array,
                matchP: results.match_p.data as Float32Array,
                scale: (results.scale.data as Float32Array)[0],
                ...(wantAttribution
                    ? {
                          attrS: results.attr_s.data as Float32Array,
                          attrP: results.attr_p.data as Float32Array,
                          attrNone: results.attr_none.data as Float32Array,
                          attrScale: (results.attr_scale.data as Float32Array)[0],
                          ...(attrConditioned === "factored"
                              ? { attrGate: results.attr_gate.data as Float32Array }
                              : {}),
                      }
                    : {}),
            };
        },

        async release(): Promise<void> {
            await session.release();
        },
    };
}
