import type { AlignedPedal } from '../../fitting/alignment'

/** Sustain over soft, as on the other pedal desks. */
const LANE_ORDER: readonly AlignedPedal['type'][] = ['sustain', 'soft']

/** Room above the first lane, so that a line at rest is not cut off by the plot's top. */
export const PLOT_TOP = 8

/** What a `@position` of 1 comes to, in pixels below a lane's rail: a full stroke of a press. */
export const LANE_HEIGHT = 60

/** Between two lanes, so that a full pedal and the next lane's rail are not the same line. */
const LANE_GAP = 16

/** Between the last lane and the axis under it. */
const AXIS_GAP = 24

/** Under the axis, for the figures that hang off it. */
const AXIS_LABEL_ROOM = 20

/** How wide the column of names is: 22 for the position figures, the rest for `unknown`. */
export const GUTTER_WIDTH = 60

/** One pedal's lane: its recorded presses, with the movements of its controller over them. */
export interface PedalPlotLane {
    controller: string
    /** The rail the lane hangs from, which is `@position` 0. */
    y: number
}

/** The lanes of the plot, where the axis runs, and how tall that comes to. */
export interface PedalPlot {
    lanes: PedalPlotLane[]
    axisY: number
    height: number
}

const laneRank = (controller: string): number => {
    const rank = LANE_ORDER.indexOf(controller as AlignedPedal['type'])
    return rank === -1 ? LANE_ORDER.length : rank
}

/**
 * The lanes of one plot, one for each controller named.
 *
 * @param controllers the type of every press drawn and every `@controller` with movements, in any
 * order and as often as they come; those that are not pedals follow the pedals in the order given
 */
export const pedalPlot = (controllers: readonly string[]): PedalPlot => {
    // `toSorted` is stable, which is what keeps the order of the controllers that are not pedals.
    const lanes = [...new Set(controllers)]
        .toSorted((a, b) => laneRank(a) - laneRank(b))
        .map((controller, lane) => ({
            controller,
            y: PLOT_TOP + lane * (LANE_HEIGHT + LANE_GAP),
        }))
    const lowest = lanes.at(-1)
    const axisY = (lowest ? lowest.y + LANE_HEIGHT : PLOT_TOP) + AXIS_GAP

    return { lanes, axisY, height: axisY + AXIS_LABEL_ROOM }
}
