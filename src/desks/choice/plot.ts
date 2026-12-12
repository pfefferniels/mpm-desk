import type { MouseEvent, ReactNode } from "react"
import type { AlignedNote } from "../../fitting/alignment"
import type { Preferred } from "./readings"

/**
 * Behind the readings of a note followed here from another desk: a highlighter's amber, which no
 * reading is coloured in at this strength and which the evidence colour is not.
 */
export const FOLLOWED_COLOUR = '#f59e0b'

/**
 * What a note or a press is drawn in on the timing roll where every reading has it alike: no
 * reading's colour, since there is no telling them apart there, so that the colour of a reading is
 * only seen where it differs from the others.
 */
export const AGREED = '#d1d5db'

/** A shade darker than {@link AGREED}: what is drawn about a grey bar — its brackets, its accidental — and its fill while hovered. */
export const AGREED_EDGE = '#9ca3af'

/**
 * How pale a mark is drawn where the chain set its reading aside, between its brackets.
 *
 * Round brackets are how the plots say a reading was set aside — about a dot on the velocity plot,
 * a bar on the timing roll and a press under it (`Brackets`) — as an edition brackets what it
 * gives without endorsing; the words of a tooltip, which are plain text, are struck through
 * instead ({@link struck}), as the describe roll strikes a remark that is set aside, since a
 * tooltip already puts a difference in brackets. Pale too, so that what was taken stands out, but
 * the brackets are what say it: a mark set aside is neither hollow nor dashed, a bar's dashes
 * saying only that the readings of its note still stand.
 */
export const SET_ASIDE_OPACITY = 0.45

/**
 * `text` struck through, as a tooltip can show it. A tooltip is plain text, so the stroke is a
 * character rather than a style: U+0336, the long stroke overlay, after each character, which
 * fonts draw as one line through the whole of it.
 */
export const struck = (text: string): string => [...text].map(character => `${character}\u0336`).join('')

/** What the two plots of the readings share: who is drawn how, and what a click on a note does. */
export interface ReadingsPlotProps {
    /** Every reading, in the order the desk colours them. */
    sources: readonly string[]
    colorFor: (source: string) => string
    nameFor: (source: string) => string
    /** Where a row stands among the readings of its note, so a reading keeps its place in each. */
    order: (note: AlignedNote) => number
    /**
     * By `xml:id`, the reading the chain took what this plot shows from: `null` where it took none,
     * absent while the readings of the note still stand side by side.
     */
    taken: ReadonlyMap<string, string | null>
    /** The notes the selected calls chose for — see `../evidence.ts`. */
    evidence: ReadonlySet<string>
    /** The notes followed here from another desk — see `useFollowBack`. */
    followed: ReadonlySet<string>
    /** The notes the choice being made covers. */
    selected: ReadonlySet<string>
    /**
     * Scopes the choice to the notes clicked, struck at `date`: one on the roll, and on the
     * velocity plot every note a dot stands for. Absent in the viewer, where a choice is not made.
     */
    onNote?: (e: MouseEvent<Element>, ids: readonly string[], date: number) => void
    /** Every reading every `MakeChoice` prefers, of which the plot marks those of what it shows. */
    choices: readonly Preferred[]
    /** Which colour is which reading, set over the plot under the choices. */
    legend: ReactNode
}
