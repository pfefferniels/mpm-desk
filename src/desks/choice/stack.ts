// The stack drawn wherever readings differ, shared by a note on the roll and a press in the lanes.

/** What parts the bar of one reading from the next. */
export const READING_GAP = 2

/** How far the brace that holds the readings together reaches out to its left. */
export const BRACE = 9

/** Between the brace and the earliest of the bars it holds, or the bracket before it. */
export const BRACE_GAP = 4

/**
 * How far the line at either end of a reading's bar reaches above and below it, into the gap to
 * the next bar.
 */
export const ENDS = 3

/** Around the bars of a stack, cleared of what they stand over. */
export const HALO = 2

/** The path of the lines at both ends of a bar from `from` to `to`, `top` to `bottom`. */
export const endsPath = (from: number, to: number, top: number, bottom: number): string =>
    [from, to].map(at => `M ${at} ${top - ENDS} V ${bottom + ENDS}`).join(' ')

/** A difference in time, as a tooltip states it: signed, in whole milliseconds. */
export const signedMs = (seconds: number): string => {
    const ms = Math.round(seconds * 1000)
    return `${ms > 0 ? '+' : ms < 0 ? '−' : '±'}${Math.abs(ms)} ms`
}

// Cf. https://gist.github.com/alexhornbake/6005176: the path of a curly brace from x1,y1 to
// x2,y2, w wide; q is 0.5 for normal, higher for a more expressive brace.
const makeCurlyBrace = (x1: number, y1: number, x2: number, y2: number, w: number, q: number = 0.5) => {
    let dx = x1 - x2;
    let dy = y1 - y2;
    const len = Math.sqrt(dx * dx + dy * dy);
    dx = dx / len;
    dy = dy / len;

    const qx1 = x1 + q * w * dy;
    const qy1 = y1 - q * w * dx;
    const qx2 = (x1 - .25 * len * dx) + (1 - q) * w * dy;
    const qy2 = (y1 - .25 * len * dy) - (1 - q) * w * dx;
    const tx1 = (x1 - .5 * len * dx) + w * dy;
    const ty1 = (y1 - .5 * len * dy) - w * dx;
    const qx3 = x2 + q * w * dy;
    const qy3 = y2 - q * w * dx;
    const qx4 = (x1 - .75 * len * dx) + (1 - q) * w * dy;
    const qy4 = (y1 - .75 * len * dy) - (1 - q) * w * dx;

    return ("M " + x1 + " " + y1 +
        " Q " + qx1 + " " + qy1 + " " + qx2 + " " + qy2 +
        " T " + tx1 + " " + ty1 +
        " M " + x2 + " " + y2 +
        " Q " + qx3 + " " + qy3 + " " + qx4 + " " + qy4 +
        " T " + tx1 + " " + ty1);
}

/** The brace about a stack from `top` to `bottom`, its spine at `at`, reaching `width` left. */
export const bracePath = (at: number, top: number, bottom: number, width = BRACE): string =>
    makeCurlyBrace(at, top, at, bottom, width, 0.55)

/** The narrowest a brace is drawn: narrower, it reads as a stroke rather than a brace. */
const BRACE_LEAST = 4

/**
 * How wide a brace can be before a stack starting at `left`, after one ending at `after`: up to
 * {@link BRACE}, or 0 where there is no room for one that still reads as a brace.
 */
export const braceRoom = (left: number, after: number): number => {
    const room = left - after - BRACE_GAP - HALO
    return room >= BRACE_LEAST ? Math.min(BRACE, room) : 0
}
