import { bracketsPath } from './brackets'

interface BracketsProps {
    /** Where what is bracketed begins and ends, left to right. */
    from: number
    to: number
    /** Where what is bracketed begins and ends, top to bottom. */
    top: number
    bottom: number
    /** Black, or grey where the readings agree, as the mark's edge is. */
    colour?: string
    /** The readings they hold, by `@source`: one, or a run set aside one under the other. */
    readings: readonly string[]
}

/**
 * The round brackets about a mark whose reading the chain set aside: one before it and one after,
 * a little taller. Readings set aside one under the other share one pair (`runsOf`).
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
