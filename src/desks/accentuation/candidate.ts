import type { InsertMetricalAccentuationOptions } from "../../fitting/transformers/accentuation/InsertMetricalAccentuation"
import type { PartialBy } from "../../utils/utils"
import { rangeCovering, reachedTo, type DateRange } from "../dateRange"

/** The stretch a pattern is fitted to, as `InsertMetricalAccentuation` wants it. */
export type Cell = Omit<InsertMetricalAccentuationOptions, 'scope'>

/**
 * A cell being marked out on the plot. Until the second click gives `to`, the date under the
 * cursor stands in for it (see {@link rangeOf}).
 */
export type Candidate = PartialBy<Cell, 'to'>

/** What a fresh candidate is fitted with until the dialog says otherwise. */
const defaults = { beatLength: 0.125, scaleTolerance: 0, neutralEnd: true }

/** Whether the candidate's far end is still following the cursor. */
export const isPending = (candidate: Candidate | undefined): boolean =>
    candidate !== undefined && candidate.to === undefined

/**
 * Whether the candidate can be fitted: a pattern cycles on the cell's length, so it needs one.
 * A cell may start mid-cycle (issue #47).
 */
export const fittable = (candidate: Candidate): candidate is Cell =>
    candidate.to !== undefined && candidate.to > candidate.from

/** What the candidate covers right now, the cursor standing in for an end not yet clicked. */
export const rangeOf = (candidate: Candidate, cursor?: number): DateRange =>
    rangeCovering(candidate.from, candidate.to ?? cursor ?? candidate.from)

/**
 * The candidate a click at `date` leaves behind.
 *
 * Either order of clicks marks the same stretch. A shift-click on a closed candidate moves
 * whichever end is nearer it and holds the far one.
 */
export const afterClick = (
    candidate: Candidate | undefined,
    date: number,
    shiftKey: boolean,
    mintName: () => string,
): Candidate => {
    if (candidate === undefined) return { from: date, name: mintName(), ...defaults }
    if (candidate.to === undefined) return { ...candidate, ...rangeOf(candidate, date) }
    if (!shiftKey) return { from: date, name: mintName(), ...defaults }

    return { ...candidate, ...reachedTo({ from: candidate.from, to: candidate.to }, date) }
}
