/** How far a stroke runs past either end of what it strikes, as it does past the ends of a word. */
const OVERHANG = 1.5

interface StrikeProps {
    /** Where what is struck begins and ends, left to right. */
    from: number
    to: number
    /** The height it is struck at: its middle. */
    y: number
    /**
     * Black, or the edge of a mark drawn grey where the readings agree, so that the stroke is as
     * quiet as what it strikes there.
     */
    colour?: string
}

/**
 * The stroke through a mark whose reading the chain set aside — see `SET_ASIDE_OPACITY` in
 * `./plot.ts`. Level, as through a word, and at full strength over the pale mark, since it is
 * what says the mark was set aside.
 */
export const Strike = ({ from, to, y, colour = 'black' }: StrikeProps) => (
    <line
        data-struck
        x1={from - OVERHANG}
        x2={to + OVERHANG}
        y1={y}
        y2={y}
        stroke={colour}
        strokeWidth={1}
        strokeLinecap='round'
        pointerEvents='none'
    />
)
