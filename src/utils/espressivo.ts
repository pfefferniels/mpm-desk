/** The espressivo facade: MSM + MPM ⇒ expressive MIDI, rendered synchronously in the browser. */
import { read, type MidiFile } from 'midifile-ts';
import { addAbsoluteTime, type AbsoluteEvent } from 'react-pianosound';
import { renderExpressiveMidi, exaggerateMpm, weightedFactors } from 'espressivo';
import { indexNoteIds } from './anchor';

export interface RenderRequest {
    /** The score as MSM XML. */
    msm: string;
    /** The performance to render, as MPM XML. */
    mpm: string;
    /** Overall exaggeration; 1 is neutral. Multiplied with `sketchiness`. */
    exaggerate?: number;
    /** How loose the rendering is; 1 is neutral. Multiplied with `exaggerate`. */
    sketchiness?: number;
}

/** The ceiling on the expression scalar. */
// [knowledge] Keep this at or below 1.9: just past it, widened ornament spreads land on notes that
// tempo then stretches, and the rendering jumps.
export const EXPRESSION_MAX = 1.9;

/** The exaggeration slider's own range. `1` is neutral. */
export const EXAGGERATION_MAX = 2.0;

/**
 * Slider and zoom, combined into the one scalar `exaggerateMpm` takes.
 *
 * Zoom sets the floor and the slider spends the headroom up to {@link EXPRESSION_MAX}, so the
 * result is monotone in both and never clamped.
 */
export const effectiveScalar = (exaggerate = 1, sketchiness = 1): number => {
    const floor = Math.min(sketchiness, EXPRESSION_MAX);
    const t = Math.min(1, Math.max(0, (exaggerate - 1) / (EXAGGERATION_MAX - 1)));
    return floor + t * (EXPRESSION_MAX - floor);
};

/**
 * MSM + MPM ⇒ expressive MIDI, one tick per millisecond, with a text meta event holding each
 * note-on's `xml:id`.
 */
const renderAtScalar = (msm: string, performanceMpm: string, scalar: number): Uint8Array => {
    let mpm = performanceMpm;

    // [knowledge] One `exaggerateMpm` call: each scales around a centre computed from its
    // input, so a second call compounds the first.
    if (scalar !== 1) {
        mpm = exaggerateMpm(mpm, { factors: weightedFactors(scalar, {}) }).mpm;
    }

    return renderExpressiveMidi({ msm, mpm });
};

export const renderPerformance = (request: RenderRequest): Uint8Array => {
    const { msm, mpm, exaggerate, sketchiness } = request;
    return renderAtScalar(msm, mpm, effectiveScalar(exaggerate, sketchiness));
};

/** A rendering, and everything playback needs to install or splice it. */
export interface Rendered {
    file: MidiFile;
    /** Flattened and absolute-timed, in the very time base `react-pianosound` schedules from. */
    events: AbsoluteEvent[];
    /** Note `xml:id` ⇒ absolute ms, for anchoring this rendering against another. */
    noteIds: Map<string, number>;
    /** The scalar this was actually rendered at, after quantization. */
    scalar: number;
}

/**
 * How many renderings are cached, keyed by scalar to the hundredth: rendering is deterministic,
 * and an unrounded scalar from the continuous zoom would never hit.
 */
const CACHE_LIMIT = 16;
const renderCache = new Map<string, Rendered>();

/** The documents every cached rendering was made from; any other pair clears the cache. */
let cacheSource: { msm: string; mpm: string } | null = null;

const quantize = (scalar: number) => Math.round(scalar * 100) / 100;

export const renderCached = (request: RenderRequest): Rendered => {
    const { msm, mpm, exaggerate, sketchiness } = request;

    if (msm !== cacheSource?.msm || mpm !== cacheSource.mpm) {
        renderCache.clear();
        cacheSource = { msm, mpm };
    }

    const scalar = quantize(effectiveScalar(exaggerate, sketchiness));
    const key = String(scalar);

    const hit = renderCache.get(key);
    if (hit) {
        // Map iterates in insertion order, so re-inserting is the whole of the LRU.
        renderCache.delete(key);
        renderCache.set(key, hit);
        return hit;
    }

    const file = read(renderAtScalar(msm, mpm, scalar));
    const events = addAbsoluteTime(file);
    const rendered: Rendered = { file, events, noteIds: indexNoteIds(events), scalar };

    renderCache.set(key, rendered);
    if (renderCache.size > CACHE_LIMIT) {
        renderCache.delete(renderCache.keys().next().value!);
    }
    return rendered;
};
