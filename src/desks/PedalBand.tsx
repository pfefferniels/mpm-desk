import type { PedalLane } from './pedalGeometry'

/** The rails the pedal lines rest on. */
export const PedalRails = ({
    lanes,
    width,
}: {
    lanes: readonly PedalLane[]
    width: number
}) => (
    <>
        {lanes.map(lane => (
            <line
                key={`rail_${lane.type}`}
                x1={0}
                y1={lane.rest}
                x2={width}
                y2={lane.rest}
                stroke='#e5e7eb'
                strokeWidth={1}
            />
        ))}
    </>
)

/**
 * Which lane is which, drawn left of x = 0 in the plot's vertical coordinates, for the gutter
 * beside the plot.
 *
 * @param at the height a lane's name stands at: its rail, unless the desk draws the lane about
 *   another
 */
export const PedalLaneLabels = ({
    lanes,
    at = lane => lane.rest,
}: {
    lanes: readonly PedalLane[]
    at?: (lane: PedalLane) => number
}) => (
    <>
        {lanes.map(lane => (
            <text
                key={`label_${lane.type}`}
                x={-6}
                y={at(lane)}
                dy='.32em'
                textAnchor='end'
                fontSize='9'
                fill='#6b7280'
            >
                {lane.type}
            </text>
        ))}
    </>
)
