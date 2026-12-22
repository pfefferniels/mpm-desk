import type { AlignedPedal } from '../fitting/alignment'
import type { Travel } from '../performance/pedalTravel'

/** How tall the whole pedal band is, however many lanes it turns out to hold. */
export const PEDAL_AREA = 64

/** Between the lowest key and the first pedal lane, so the two do not read as one plot. */
export const PEDAL_GUTTER = 12

/** How wide the lane names need beside the plot, at the size they are drawn. */
export const PEDAL_LABEL_WIDTH = 52

/** Sustain above soft: it is the one being read, and the soft pedal is the rarer annotation. */
const LANE_ORDER: readonly AlignedPedal['type'][] = ['sustain', 'soft']

export interface PedalLane {
    type: AlignedPedal['type']
    /** Where the line rides while the pedal is up, in the plot's own pixels. */
    rest: number
    /** Where it rides while the pedal is down. */
    pressed: number
}

/**
 * One lane per pedal the recordings use, sustain above soft.
 *
 * @param top where the band begins, below the roll
 * @param area how tall the band is
 */
export const pedalLanes = (
    pedals: readonly AlignedPedal[],
    top: number,
    area = PEDAL_AREA,
): PedalLane[] => {
    const types = LANE_ORDER.filter(type => pedals.some(pedal => pedal.type === type))
    const height = area / (types.length || 1)

    return types.map((type, lane) => ({
        type,
        rest: top + lane * height + height * 0.2,
        pressed: top + lane * height + height * 0.75,
    }))
}

/** Halfway between a lane's up and down lines, where presses drawn as bars are laid. */
export const laneMiddle = (lane: PedalLane): number => (lane.rest + lane.pressed) / 2

/** Where a position between up (0) and down (1) is drawn in a lane. */
export const laneY = (lane: PedalLane, position: number): number =>
    lane.rest + position * (lane.pressed - lane.rest)

/** The inverse, held inside the lane: the position a plot y names. */
export const positionAtY = (lane: PedalLane, y: number): number =>
    Math.min(1, Math.max(0, (y - lane.rest) / (lane.pressed - lane.rest)))

/** One vertex placed on the plot: the axis's own unit across, position in the lane. */
interface PlacedVertex {
    x: number
    y: number
}

/** @param dateMs the press's `milliseconds.date` */
export const placeTravel = (
    travel: Travel,
    dateMs: number,
    lane: PedalLane,
    stretchX: number,
): PlacedVertex[] =>
    travel.map(({ ms, position }) => ({
        x: ((dateMs + ms) / 1000) * stretchX,
        y: laneY(lane, position),
    }))

type Corner = readonly [number, number]

const asPoints = (corners: readonly Corner[]): string =>
    corners.map(([x, y]) => `${x},${y}`).join(' ')

/** A corner that repeats the one before it, as a plateau's far end would, is no corner. */
const withoutRepeats = (corners: readonly Corner[]): Corner[] =>
    corners.filter(([x, y], i) => i === 0 || x !== corners[i - 1][0] || y !== corners[i - 1][1])

/** The corners of a line holding each position until the next vertex, opening at rest. */
const stepCorners = (vertices: readonly PlacedVertex[], rest: number): Corner[] => {
    const first = vertices[0]
    if (!first) return []
    return withoutRepeats([
        [first.x, rest],
        ...vertices.flatMap((vertex, i): Corner[] => {
            const next = vertices[i + 1]
            return next ? [[vertex.x, vertex.y], [next.x, vertex.y]] : [[vertex.x, vertex.y]]
        }),
    ])
}

/** The line a travel draws, as the points of a `<polyline>`. */
export const stepLine = (vertices: readonly PlacedVertex[], rest: number): string =>
    asPoints(stepCorners(vertices, rest))

/** The line a press drew, or used to draw, from the record's own terms. */
export const lineOf = (travel: Travel, dateMs: number, lane: PedalLane, stretchX: number): string =>
    stepLine(placeTravel(travel, dateMs, lane, stretchX), lane.rest)
