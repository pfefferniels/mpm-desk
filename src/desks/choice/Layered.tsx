import type { ReactNode } from 'react'

/** What of a stack to draw: the white its bars stand on, its bars, or the figures beside them. */
export type StackLayer = 'halo' | 'marks' | 'figures'

interface LayeredProps {
    /** Each note or press: whether it is one bar for all, and how to draw each layer of it. */
    stacks: readonly { merged: boolean; drawn: (layer: StackLayer) => ReactNode }[]
}

// [knowledge] One white layer for all stacks: a stack's own white hid its neighbour's bar end.
/**
 * The stacks of a plot, layered: merged stacks first, then every stack's white, then every
 * stack's marks, then the figures over all of them.
 */
export const Layered = ({ stacks }: LayeredProps) => (
    <>
        <g>{stacks.filter(stack => stack.merged).map(stack => stack.drawn('marks'))}</g>
        <g data-halos>{stacks.filter(stack => !stack.merged).map(stack => stack.drawn('halo'))}</g>
        <g>{stacks.filter(stack => !stack.merged).map(stack => stack.drawn('marks'))}</g>
        <g data-figures>{stacks.map(stack => stack.drawn('figures'))}</g>
    </>
)
