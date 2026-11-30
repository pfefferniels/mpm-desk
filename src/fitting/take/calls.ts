/**
 * The calls a take is read as: plain calls of five desks, the tempo, the dynamics, the rubato,
 * the accentuation and the arpeggiation desk's. Apart from the reading, so that what reads a
 * document's takes need not load what reads a voice.
 */
import type { Call } from '../../model/Work';
import type { Ticks } from './units';

/** The transformers a take's calls are calls of. */
export const TAKE_TRANSFORMERS = [
    'InsertTempo',
    'InsertDynamics',
    'InsertTemporalSpread',
    'InsertRubato',
    'InsertMetricalAccentuation',
] as const;

/** A call a take makes: one of {@link TAKE_TRANSFORMERS}, with the range it acts on. */
export interface TakeCall extends Call {
    readonly name: (typeof TAKE_TRANSFORMERS)[number];
    readonly range: { readonly from: Ticks; readonly to: Ticks | null };
}
