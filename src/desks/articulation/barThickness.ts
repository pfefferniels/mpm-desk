import { STEP } from './rows';

/** The thickest a bar is drawn: two staff positions. */
const THICKEST = 2 * STEP;

/**
 * How thick the articulation desk draws a note's bar, in pixels: a pixel per MIDI step its
 * recorded velocity is off the rendered one, either way, up to {@link THICKEST}, and never
 * thinner than a note right on it. `undefined` is drawn as right on it.
 */
export const barThickness = (velocityResidual: number | undefined): number =>
    Math.min(THICKEST, Math.max(Math.abs(velocityResidual ?? 0), 1) + 2);
