/** Between what is bracketed and each of its brackets. */
const GAP = 1.5

/** How far a bracket stands past the top and the bottom of what it brackets. */
const OVERHANG = 1

/** Half the height of the shortest bracket, so that a thin bar's still reads as a bracket. */
const LEAST_HALF = 4.5

/** How far a bracket bows out at its middle, for its height: as a typeface's round bracket does. */
const bowOf = (height: number) => Math.min(4, Math.max(2, height * 0.2))

/** How tall the brackets of what stands from `top` to `bottom` are, about its middle. */
const halfOf = (top: number, bottom: number) => Math.max(LEAST_HALF, (bottom - top) / 2 + OVERHANG)

/**
 * How far the brackets of a mark from `top` to `bottom` reach past either end of it, for what is
 * laid out around them to clear.
 */
export const bracketsReach = (top: number, bottom: number): number => GAP + bowOf(2 * halfOf(top, bottom))

/**
 * The round brackets about what stands from `from` to `to` and from `top` to `bottom`, as the `d`
 * of one path: one before it and one after, each a little taller than it.
 */
export const bracketsPath = (from: number, to: number, top: number, bottom: number): string => {
    const middle = (top + bottom) / 2
    const half = halfOf(top, bottom)
    const upper = middle - half
    const lower = middle + half
    // A quadratic curve bows out half as far as its control point stands.
    const control = 2 * bowOf(2 * half)
    const left = from - GAP
    const right = to + GAP
    return `M ${left} ${upper} Q ${left - control} ${middle} ${left} ${lower} M ${right} ${upper} Q ${right + control} ${middle} ${right} ${lower}`
}

/**
 * The runs of `items` that `within` holds of, one after the other with none between that it does
 * not: readings in the order they are stacked, set aside one under the other, to stand in one
 * pair of brackets rather than a pair each. One it does not hold of breaks a run, so that a pair
 * never holds a reading that was taken.
 */
export const runsOf = <T>(items: readonly T[], within: (item: T) => boolean): T[][] => {
    const runs: T[][] = []
    let run: T[] = []
    for (const item of items) {
        if (within(item)) run.push(item)
        else if (run.length > 0) {
            runs.push(run)
            run = []
        }
    }
    if (run.length > 0) runs.push(run)
    return runs
}
