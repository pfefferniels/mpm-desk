import type { MouseEvent, ReactNode } from "react"
import type { AlignedNote } from "../../fitting/alignment"
import type { Preferred } from "./readings"

/** Behind the readings of a note followed here from another desk: a highlighter's amber. */
export const FOLLOWED_COLOUR = '#f59e0b'

/** A note or press every reading has alike, in no reading's colour. */
export const AGREED = '#d1d5db'

/** A shade darker than {@link AGREED}: a grey bar's brackets and accidental, and its hover fill. */
export const AGREED_EDGE = '#9ca3af'

/**
 * How pale a mark is drawn where the chain set its reading aside; the brackets about it (see
 * `Brackets`) are what say so, and a tooltip strikes its words through ({@link struck}).
 */
export const SET_ASIDE_OPACITY = 0.45

/** `text` struck through in plain text, with U+0336 (long stroke overlay) after each character. */
export const struck = (text: string): string => [...text].map(character => `${character}\u0336`).join('')

/** What the roll of the readings is drawn with: who is drawn how, and what a click on a note does. */
export interface ReadingsPlotProps {
    /** Every reading, in the order the desk colours them. */
    sources: readonly string[]
    colorFor: (source: string) => string
    nameFor: (source: string) => string
    /** Where a row stands among the readings of its note, so a reading keeps its place in each. */
    order: (note: AlignedNote) => number
    /**
     * By `xml:id`, the reading the chain took the note's timing from: `null` where it took none,
     * absent while the note's readings still stand side by side.
     */
    taken: ReadonlyMap<string, string | null>
    /** The notes the selected calls chose for (see `../evidence.ts`). */
    evidence: ReadonlySet<string>
    /** The notes followed here from another desk (see `useFollowBack`). */
    followed: ReadonlySet<string>
    /** The notes the choice being made covers. */
    selected: ReadonlySet<string>
    /** Scopes the choice to the notes clicked, struck at `date`; absent in the viewer. */
    onNote?: (e: MouseEvent<Element>, ids: readonly string[], date: number) => void
    /** Every reading every `MakeChoice` prefers, which the roll marks. */
    choices: readonly Preferred[]
    /** Which colour is which reading, set over the plot under the choices. */
    legend: ReactNode
}
