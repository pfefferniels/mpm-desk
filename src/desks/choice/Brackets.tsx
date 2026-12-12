import { bracketsPath } from './brackets'

interface BracketsProps {
    /** Where what is bracketed begins and ends, left to right. */
    from: number
    to: number
    /** Where what is bracketed begins and ends, top to bottom. */
    top: number
    bottom: number
    /**
     * Black, or the edge of a mark drawn grey where the readings agree, so that the brackets are
     * as quiet as what they hold there.
     */
    colour?: string
    /** The readings they hold, by `@source`: one, or a run set aside one under the other. */
    readings: readonly string[]
}

/**
 * The round brackets about a mark whose reading the chain set aside — see `SET_ASIDE_OPACITY` in
 * `./plot.ts` — as an edition brackets what it gives without endorsing. One before the mark and
 * one after it, a little taller than the mark and at full strength beside it, since they are what
 * says the mark was set aside, while the mark itself stays whole to be read: a stroke or a cross
 * through it covered the very thing it was there to show. Readings set aside one under the other
 * stand in one pair about them all (`runsOf`), as an edition brackets a passage rather than each
 * of its words. What is laid out around a mark clears its brackets by `bracketsReach`
 * (`./brackets.ts`).
 */
export const Brackets = ({ from, to, top, bottom, colour = 'black', readings }: BracketsProps) => (
    <path
        data-bracketed
        data-readings={readings.join(' ')}
        d={bracketsPath(from, to, top, bottom)}
        fill='none'
        stroke={colour}
        strokeWidth={1.5}
        strokeLinecap='round'
        pointerEvents='none'
    />
)
