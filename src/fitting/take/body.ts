/**
 * The body a hum is read back into: VocalTractLab's speaker, driven frame by frame by lung pressure,
 * vocal-fold adduction, pitch and lip opening, and the sound those tracks make.
 */
import { clip } from './math';
import { SAMPLE_RATE, STATE_STEP, type Seconds } from './units';
import type { StatePair, VtlEngine } from './vtl/engine';

/** Samples per track frame: two tract states, 5 ms. */
export const HOP = 2 * STATE_STEP;
/** Track frames per second. */
export const FRAME_RATE = SAMPLE_RATE / HOP;
export const frameOf = (t: Seconds): number => Math.round(t * FRAME_RATE);
export const timeOf = (frame: number): Seconds => frame / FRAME_RATE;

/** The body's movements, frame by frame. */
export interface Tracks {
    readonly count: number;
    /** Pitch in Hz, carried through the silences. */
    readonly f0: Float32Array;
    /** Lung pressure in dPa (a speaking voice has about 8000); 0 pushes no air. */
    readonly pressure: Float32Array;
    /** Vocal-fold adduction: 0 breathy, 1 modal. */
    readonly adduction: Float32Array;
    /** Lip opening: 0 a hum, 1 an open "a". */
    readonly opening: Float32Array;
}

/** The pitch of tracks before one is known, Hz. */
const RESTING_F0 = 120;

export const emptyTracks = (count: number): Tracks => ({
    count,
    f0: new Float32Array(count).fill(RESTING_F0),
    pressure: new Float32Array(count),
    adduction: new Float32Array(count),
    opening: new Float32Array(count),
});

/** The speaker's shapes the body moves between. */
export interface Body {
    /** The tract humming: lips closed, velum lowered. */
    readonly closed: Float64Array;
    /** The tract on an "a": lips open, nose closed. */
    readonly open: Float64Array;
    /** Glottis shapes from breathy to modal in equal steps, each its control parameters. */
    readonly glottis: readonly Float64Array[];
}

export class BodyError extends Error {
    override name = 'BodyError';
}

/** The humming tract: the middle of three hums fitted to a recorded one. */
const CLOSED_SHAPE = 'c3_3';
const OPEN_SHAPE = 'ah';
/** The glottis shapes g00 to g20. */
const GLOTTIS_STEPS = 21;
/** Indices of the pitch and the lung pressure among a glottis shape's control parameters. */
const F0_PARAM = 0;
const PRESSURE_PARAM = 1;
/** The pitch range the folds are driven over, Hz. */
const F0_RANGE = { low: 40, high: 600 } as const;
export const MAX_PRESSURE = 15000;
/** Tract states per synthesized block. */
const BLOCK_STATES = 40;

function shape(xml: string, name: string, param: 'param' | 'control_param'): Float64Array {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const block = new RegExp(`<shape name="${escaped}">([\\s\\S]*?)</shape>`).exec(xml);
    const values = [
        ...(block?.[1] ?? '').matchAll(new RegExp(`<${param} name="\\w+"\\s+value="([^"]+)"`, 'g')),
    ];
    if (values.length === 0) throw new BodyError(`the speaker has no shape ${name}`);
    return Float64Array.from(values, (m) => Number(m[1]));
}

/** The body's shapes, read from the speaker file (data/hummer.speaker.xml). */
export function readBody(speakerXml: string): Body {
    return {
        closed: shape(speakerXml, CLOSED_SHAPE, 'param'),
        open: shape(speakerXml, OPEN_SHAPE, 'param'),
        glottis: Array.from({ length: GLOTTIS_STEPS }, (_, i) =>
            shape(speakerXml, 'g' + String(i).padStart(2, '0'), 'control_param'),
        ),
    };
}

/**
  * The tracks as VocalTractLab's states (two a frame) and the lip opening per millisecond, which
  * weights the engine's blend of the closed and the open tract.
  */
function statesOf(body: Body, tracks: Tracks): { readonly states: StatePair; readonly weight: Float32Array } {
    const count = tracks.count * 2;
    const tractParams = body.closed.length;
    const glottisParams = body.glottis[0].length;
    const closed = new Float64Array(count * tractParams);
    const open = new Float64Array(count * tractParams);
    const glottis = new Float64Array(count * glottisParams);
    const msPerState = (STATE_STEP / SAMPLE_RATE) * 1000;
    const weight = new Float32Array(Math.ceil(count * msPerState) + 1);
    /** A track at fractional frame `x`, linearly interpolated. */
    const at = (track: Float32Array, x: number): number => {
        const i = Math.min(tracks.count - 1, Math.floor(x));
        const j = Math.min(tracks.count - 1, i + 1);
        return track[i] + (x - Math.floor(x)) * (track[j] - track[i]);
    };
    for (let s = 0; s < count; s++) {
        closed.set(body.closed, s * tractParams);
        open.set(body.open, s * tractParams);
        const x = s / 2;
        const a = clip(at(tracks.adduction, x), 0, 1) * (GLOTTIS_STEPS - 1);
        const lo = Math.min(GLOTTIS_STEPS - 2, Math.floor(a));
        const f = a - lo;
        const g = s * glottisParams;
        for (let k = 0; k < glottisParams; k++)
            glottis[g + k] = body.glottis[lo][k] + f * (body.glottis[lo + 1][k] - body.glottis[lo][k]);
        glottis[g + F0_PARAM] = clip(at(tracks.f0, x), F0_RANGE.low, F0_RANGE.high);
        glottis[g + PRESSURE_PARAM] = clip(at(tracks.pressure, x), 0, MAX_PRESSURE);
    }
    for (let ms = 0; ms < weight.length; ms++) weight[ms] = clip(at(tracks.opening, ms / msPerState / 2), 0, 1);
    return { states: { closed: { count, tract: closed, glottis }, open: { count, tract: open } }, weight };
}

/** The sound of the tracks, `HOP` samples a frame. */
export function soundOf(engine: VtlEngine, body: Body, tracks: Tracks): Float32Array {
    const { states, weight } = statesOf(body, tracks);
    const out = new Float32Array(tracks.count * HOP);
    let filled = 0;
    for (const block of engine.synthesize(states, weight, 0, states.closed.count, {
        blockStates: BLOCK_STATES,
    })) {
        out.set(block.samples.subarray(0, Math.min(block.samples.length, out.length - filled)), filled);
        filled += block.samples.length;
    }
    return out;
}
