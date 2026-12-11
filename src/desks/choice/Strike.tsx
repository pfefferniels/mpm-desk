/** How far the cross runs past each corner of what it strikes, as a stroke runs past the ends of a word. */
const OVERHANG = 1.5

interface StrikeProps {
    /** Where what is struck begins and ends, left to right. */
    from: number
    to: number
    /** Where what is struck begins and ends, top to bottom. */
    top: number
    bottom: number
    /**
     * Black, or the edge of a mark drawn grey where the readings agree, so that the cross is as
     * quiet as what it strikes there.
     */
    colour?: string
}

/**
 * The cross through a mark whose reading the chain set aside — see `SET_ASIDE_OPACITY` in
 * `./plot.ts`. Corner to corner of the mark, both ways, and at full strength over the pale mark,
 * since it is what says the mark was set aside: a single level stroke was too easily taken for an
 * edge of the bar or a line of the roll.
 */
export const Strike = ({ from, to, top, bottom, colour = 'black' }: StrikeProps) => {
    const left = from - OVERHANG
    const right = to + OVERHANG
    const upper = top - OVERHANG
    const lower = bottom + OVERHANG
    return (
        <path
            data-struck
            d={`M ${left} ${upper} L ${right} ${lower} M ${left} ${lower} L ${right} ${upper}`}
            fill='none'
            stroke={colour}
            strokeWidth={1.75}
            strokeLinecap='round'
            pointerEvents='none'
        />
    )
}
