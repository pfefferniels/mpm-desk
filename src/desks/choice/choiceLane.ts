import type { ChoiceAspect } from "../../fitting/transformers/choice/MakeChoice"
import { stack } from "../corrections/correctionLane"
import type { Preferred } from "./readings"

/** Where on a plot a choice reaches, in pixels from the left edge of what scrolls. */
export type Reach =
    | { kind: 'everything' }
    | { kind: 'stretch'; left: number; right: number }
    | { kind: 'nothing' }

/** A choice to draw: who it prefers for what, and where on the plot it reaches. */
interface PlacedChoice {
    preference: Preferred
    reach: Reach
    /** What it takes of what the plot shows, for its label. */
    takes: readonly ChoiceAspect[]
}

/** One row of marks. */
export const ROW = 22
/** The height of a mark. */
export const BAR = 18
/** Above the first row and below the last. */
export const PAD = 4
export const FONT = 12
/** Between a label and the edges of its mark. */
export const INSET = 6
/** The ✕ a selected mark carries, and the room it is given whether or not it shows. */
export const HANDLE = BAR - 2
/** How tall the lane is with nothing in it, where it says how a choice is made. */
const EMPTY = 24

/** The width of a label, guessed: marks are packed before anything is drawn. */
const labelWidth = (label: string) => label.length * FONT * 0.6

/** `velocity`, `timing and pedalling`, `velocity, timing and pedalling`. */
export const listed = (words: readonly string[]): string =>
    words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`

/** What a mark says: the reading and what is taken of it, `#take-75: velocity and soft pedal`. */
const labelOf = ({ preference, takes }: PlacedChoice, name: string) => {
    const what = takes.map(aspect =>
        aspect === 'pedalling' && preference.pedals?.length === 1 ? `${preference.pedals[0] ?? ''} pedal` : aspect)
    return `${name}: ${listed(what)}`
}

export interface LaidChoice extends PlacedChoice {
    label: string
    /** Where the mark starts, and how wide its bar is. */
    left: number
    bar: number
    /** Whether the label is set inside the bar, or after it where the bar is too narrow. */
    inside: boolean
    row: number
}

/**
 * The marks of the choices, each given a row, and how tall the lane is with them.
 *
 * A mark spans its choice's notes, the whole plot for the whole piece, or a label's width when
 * it reaches nothing drawn. It lies below every earlier mark it overlaps (`stack`).
 */
export const layChoices = (
    choices: readonly PlacedChoice[],
    width: number,
    nameFor: (source: string) => string,
    editable: boolean,
): { marks: LaidChoice[]; height: number } => {
    const laid = choices.map(choice => {
        const label = labelOf(choice, nameFor(choice.preference.source))
        const room = labelWidth(label) + 2 * INSET + HANDLE
        const { reach } = choice
        const placed = reach.kind === 'everything'
            ? { left: 0, bar: Math.max(width, room), inside: true }
            : reach.kind === 'nothing'
              ? { left: 0, bar: room, inside: true }
              : {
                  left: reach.left,
                  bar: Math.max(BAR, reach.right - reach.left),
                  inside: reach.right - reach.left >= room,
              }
        return { mark: { ...choice, label, ...placed }, right: placed.left + placed.bar + (placed.inside ? 0 : room) }
    })
    const rows = stack(laid.map(({ mark, right }) => ({ reach: [mark.left, right], span: [mark.left, right] })))
    const marks = laid.map(({ mark }, i) => ({ ...mark, row: rows[i] ?? 0 }))
    const height = marks.length === 0
        ? editable ? EMPTY : 0
        : Math.max(...marks.map(({ row }) => row + 1)) * ROW - (ROW - BAR) + 2 * PAD
    return { marks, height }
}
