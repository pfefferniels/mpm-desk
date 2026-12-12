/**
 * What the timing roll's two stacks share — a note's readings over the roll and a press's in the
 * pedal lanes, wherever the readings differ: a bar per reading one under the other, held by a
 * brace, with a line at either end of each, cleared of what they stand over. One drawing for
 * both, so that a choice reads the same on a press as on a note.
 */

/** What parts the bar of one reading from the next. */
export const READING_GAP = 2

/** How far the brace that holds the readings together reaches out to its left. */
export const BRACE = 9

/** Between the brace and the earliest of the bars it holds, or the bracket before it. */
export const BRACE_GAP = 4

/**
 * How far the line at either end of a reading's bar reaches above and below it: past the gap to
 * the next bar, so that the eye can run down from one reading's onset or release to the next and
 * see which comes first, and two that come together meet in one line.
 */
export const ENDS = 3

/** Around the bars of a stack, cleared of what they stand over. */
export const HALO = 2

/** The lines at the two ends of a bar from `from` to `to` that stands from `top` to `bottom`, as a path. */
export const endsPath = (from: number, to: number, top: number, bottom: number): string =>
    [from, to].map(at => `M ${at} ${top - ENDS} V ${bottom + ENDS}`).join(' ')

/** A difference in time, as a tooltip states it: signed, in whole milliseconds. */
export const signedMs = (seconds: number): string => {
    const ms = Math.round(seconds * 1000)
    return `${ms > 0 ? '+' : ms < 0 ? '−' : '±'}${Math.abs(ms)} ms`
}

// Cf. https://gist.github.com/alexhornbake/6005176
// returns <path> attribute @d.
// a curly brace between x1,y1 and x2,y2, w pixels wide
// and q factor, .5 is normal, higher q = more expressive bracket
const makeCurlyBrace = (x1: number, y1: number, x2: number, y2: number, w: number, q: number = 0.5) => {
    //Calculate unit vector
    let dx = x1 - x2;
    let dy = y1 - y2;
    const len = Math.sqrt(dx * dx + dy * dy);
    dx = dx / len;
    dy = dy / len;

    //Calculate Control Points of path,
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

/** The brace about a stack from `top` to `bottom`, its spine at `at`, reaching out `width` to the left. */
export const bracePath = (at: number, top: number, bottom: number, width = BRACE): string =>
    makeCurlyBrace(at, top, at, bottom, width, 0.55)

/** The narrowest a brace is drawn: narrower, it reads as a stroke rather than a brace. */
const BRACE_LEAST = 4

/**
 * How wide a brace can be before a stack whose earliest mark stands at `left`, where the stack
 * before it in the same lane ends at `after`: as wide as {@link BRACE}, narrower where the two are
 * closer than that, so that it does not run into the end of the one before, and none at all where
 * there is no room for one that still reads as a brace.
 */
export const braceRoom = (left: number, after: number): number => {
    const room = left - after - BRACE_GAP - HALO
    return room >= BRACE_LEAST ? Math.min(BRACE, room) : 0
}
