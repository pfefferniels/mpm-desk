/**
 * The tick resolution this application writes (720 ppq), and the units derived from it.
 */
// [knowledge] Supporting a second resolution: the importers of this module are the exhaustive
// list of what has to take `ppq` as a parameter instead.
import {
    DEFAULT_PULSES_PER_QUARTER,
    beatLengthInTicks as beatLengthInTicksAt,
    pulsesPerWhole,
} from 'espressivo';

/** Ticks per quarter note, in every document this application writes. */
export const PULSES_PER_QUARTER = DEFAULT_PULSES_PER_QUARTER;

/** Ticks per whole note, the unit `@beatLength` is a fraction of. */
export const PULSES_PER_WHOLE = pulsesPerWhole(PULSES_PER_QUARTER);

/** The tick length of one beat of the given `@beatLength` (a fraction of a whole note). */
export const beatLengthInTicks = (beatLength: number): number =>
    beatLengthInTicksAt(beatLength, PULSES_PER_QUARTER);
