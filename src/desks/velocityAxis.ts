/** Ticks are this many steps apart, and the range starts and ends on one. */
export const VELOCITY_TICK = 5;

/**
 * How many steps, at least, the range reaches past the softest and loudest values; also how far
 * one drag can take the outermost dot on the corrections desk.
 */
const PADDING = 5;

/** The fewest steps a range spans, so a part struck at one velocity is not magnified. */
const MIN_SPAN = 30;

/** Pixels kept clear at the head and foot, so an edge dot and the outermost label are whole. */
const INSET = 8;

/** Where a plot of velocity puts what it draws. */
export interface VelocityAxis {
    /** The softest velocity shown, at the foot of the plot. */
    readonly min: number;
    /** The loudest velocity shown, at its head. */
    readonly max: number;
    /** How far apart two velocities one step apart are drawn, in the plot's units. */
    readonly perStep: number;
    /** Where `velocity` is drawn, measured down from the top of the plot. */
    readonly y: (velocity: number) => number;
    /** The velocity drawn at `y`; the inverse of {@link y}, for reading a pointer. */
    readonly velocityAt: (y: number) => number;
}

/**
 * The axis that shows every one of `velocities` (everything the plot draws) on a plot `height`
 * high, from and to multiples of {@link VELOCITY_TICK} within 0 to 127.
 *
 * Non-finite values are passed over; with none left the axis is the whole MIDI range.
 */
export const velocityAxis = (velocities: Iterable<number>, height: number): VelocityAxis => {
    let low = Infinity;
    let high = -Infinity;
    for (const velocity of velocities) {
        if (!Number.isFinite(velocity)) continue;
        low = Math.min(low, velocity);
        high = Math.max(high, velocity);
    }
    if (low > high) {
        low = 0;
        high = 127;
    }

    low -= PADDING;
    high += PADDING;
    const short = MIN_SPAN - (high - low);
    if (short > 0) {
        low -= short / 2;
        high += short / 2;
    }

    // No tick past 0 or 127, where no velocity can be.
    const min = Math.max(0, Math.floor(low / VELOCITY_TICK) * VELOCITY_TICK);
    const max = Math.min(127, Math.ceil(high / VELOCITY_TICK) * VELOCITY_TICK);
    const perStep = (height - 2 * INSET) / (max - min);

    return {
        min,
        max,
        perStep,
        y: (velocity) => INSET + (max - velocity) * perStep,
        velocityAt: (y) => max - (y - INSET) / perStep,
    };
};
