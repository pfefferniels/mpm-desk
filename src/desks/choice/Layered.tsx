import type { ReactNode } from 'react'

/**
 * What of a stack to draw: the white its bars stand on, the bars and all that goes with them, or
 * the figures written beside them, which no stack has.
 */
export type StackLayer = 'halo' | 'marks' | 'figures'

interface LayeredProps {
    /** Each note or press: whether it is one bar for all, and how to draw each layer of it. */
    stacks: readonly { merged: boolean; drawn: (layer: StackLayer) => ReactNode }[]
}

/**
 * The stacks of a plot, one over the other as they are to be seen: the one bars for all first, as
 * the ground; then the white of every stack, which clears that ground under it; and then every
 * stack's bars, brace and brackets, over the white of its neighbours as well as its own. Drawn
 * each with its own white, a stack's white hid the end of the bar or the bracket of the one before
 * it wherever the two stood a brace's width apart, as presses retaken at once in the lanes do.
 * Last, the figures beside them, over every bar, so that the next note along a row does not cover
 * what is written after the one before it.
 */
export const Layered = ({ stacks }: LayeredProps) => (
    <>
        <g>{stacks.filter(stack => stack.merged).map(stack => stack.drawn('marks'))}</g>
        <g data-halos>{stacks.filter(stack => !stack.merged).map(stack => stack.drawn('halo'))}</g>
        <g>{stacks.filter(stack => !stack.merged).map(stack => stack.drawn('marks'))}</g>
        <g data-figures>{stacks.map(stack => stack.drawn('figures'))}</g>
    </>
)
