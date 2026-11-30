/**
 * The units a take is measured in: the score's ticks, the roll's seconds, and the sample rate the
 * voice is read at, which is VocalTractLab's.
 */
import { PULSES_PER_QUARTER } from '../ppq';

/** Score time, {@link QUARTER} per quarter note, as in the MSM and the MPM. */
export type Ticks = number;
/** Performed time in seconds. */
export type Seconds = number;
/** A MIDI pitch or velocity. */
export type Midi = number;

export const QUARTER: Ticks = PULSES_PER_QUARTER;

/** The rate a take is read at, and the rate VocalTractLab sings at. */
export const SAMPLE_RATE = 44100;
/** VocalTractLab's synthesis step: one tract state every 110 samples (2.5 ms). */
export const STATE_STEP = 110;
