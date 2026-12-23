// [knowledge] Structural, so `MakeChoice` and `Modify` need not know of each other or the desks.
/** A stretch of the tick grid, as the desks that mark one out by clicking its ends spell it. */
export interface DateRange {
    from: number;
    to: number;
}

/** The stretch covering the dates given (at least one); `from` is never after `to`. */
export const rangeCovering = (date: number, ...more: number[]): DateRange => ({
    from: Math.min(date, ...more),
    to: Math.max(date, ...more),
});

/**
 * The stretch a shift-click at `date` leaves behind: the end nearer the click moves to it and the
 * far one holds, so the same gesture reaches further out or pulls back in.
 */
export const reachedTo = (range: DateRange, date: number): DateRange =>
    rangeCovering(
        date,
        Math.abs(date - range.from) > Math.abs(date - range.to) ? range.from : range.to,
    );
