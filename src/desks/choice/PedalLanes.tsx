import type { MouseEvent } from 'react'
import { rowId, type AlignedPedal } from '../../fitting/alignment'
import { PedalRails } from '../PedalBand'
import { pedalLine, pressLine, pressesOf, type PedalLane } from '../pedalGeometry'
import { pedalHeldSeconds, pedalOnsetSeconds } from '../noteTiming'
import { SELECTED } from '../corrections/PressLine'
import type { PressState } from './readings'

/** Two readings that pedal alike would draw one line over the other, so each gets its own track. */
const SEPARATION = 2

/** How far past a press's line a click still lands on it, in pixels. */
const REACH = 3

interface PedalLanesProps {
    pedals: readonly AlignedPedal[]
    lanes: readonly PedalLane[]
    /** Every reading the desk colours, in the order it colours them. */
    sources: readonly string[]
    /** What the chain did with each press, by `rowId` — see `pressStates`. */
    states: ReadonlyMap<string, PressState>
    stretchX: number
    /** How wide the plot is, so a line reaches the end of the piece. */
    width: number
    colorFor: (source: string) => string
    nameFor: (source: string) => string
    /** The presses the choice being made covers, by `rowId`. */
    selected?: ReadonlySet<string>
    /** Scopes a choice of the pedalling to the press. Absent in the viewer. */
    onClick?: (e: MouseEvent<Element>, pedal: AlignedPedal) => void
}

/**
 * What each reading did with the pedals, under the roll.
 *
 * A line rather than a block. The desk holds two readings of a passage against each other, and a
 * block says only that a pedal was down *somewhere* in its width, so two blocks of nearly the
 * same length in lanes of their own hide the disagreement worth seeing. A line that drops when
 * the foot goes down puts both readings on the same two levels of one lane: a press the other
 * reading does not make is a step where the other line stays flat, and a press held a beat longer
 * is a step that lands further right.
 *
 * The tracks are separated by a couple of pixels for the case that decides nothing: two readings
 * that pedal identically would otherwise draw one line over the other, and the one underneath
 * would look like it was never there.
 *
 * What the chain did is said press by press, since a choice over a stretch takes one reading's
 * presses there and another's elsewhere. A press taken is drawn over its reading's line, heavier,
 * so the heavy line is the one the performance pedals by. A reading none of whose presses in the
 * lane were kept is dashed and faint, as its notes are.
 *
 * In the editor a click on a press scopes a choice of the pedalling to it.
 */
export const PedalLanes = ({
    pedals,
    lanes,
    sources,
    states,
    stretchX,
    width,
    colorFor,
    nameFor,
    selected,
    onClick,
}: PedalLanesProps) => (
    <g>
        <PedalRails lanes={lanes} width={width} />

        {lanes.map(lane => {
            const ofLane = pedals.filter(pedal => pedal.type === lane.type)
            return (
                <g key={`lane_${lane.type}`} data-lane={lane.type}>
                    {sources.map((source, index) => {
                        const offset = (index - (sources.length - 1) / 2) * SEPARATION
                        const own = ofLane.filter(pedal => pedal.source === source)
                        const rest = lane.rest + offset
                        const pressed = lane.pressed + offset
                        const setAside = own.length > 0 && own.every(pedal => states.get(rowId(pedal)) === 'set aside')
                        const placed = own.map(pedal => {
                            const from = pedalOnsetSeconds(pedal) * stretchX
                            return { pedal, from, to: from + pedalHeldSeconds(pedal) * stretchX }
                        }).filter(({ from, to }) => Number.isFinite(from) && Number.isFinite(to))

                        return (
                            <g key={`pedal_${lane.type}_${source}`} data-source={source}>
                                <polyline
                                    data-type={lane.type}
                                    data-source={source}
                                    points={pedalLine(pressesOf(pedals, lane.type, source, stretchX), rest, pressed, width)}
                                    fill='none'
                                    stroke={colorFor(source)}
                                    strokeWidth={1.5}
                                    strokeDasharray={setAside ? '3 2' : undefined}
                                    opacity={setAside ? 0.45 : undefined}
                                >
                                    <title>{`${nameFor(source)}, ${lane.type} pedal${setAside ? ', set aside' : ''}`}</title>
                                </polyline>

                                {placed.filter(({ pedal }) => states.get(rowId(pedal)) === 'taken').map(({ pedal, from, to }) => (
                                    <polyline
                                        key={`taken_${rowId(pedal)}`}
                                        data-press={pedal['xml:id']}
                                        data-source={source}
                                        data-taken
                                        points={pressLine(from, to, rest, pressed)}
                                        fill='none'
                                        stroke={colorFor(source)}
                                        strokeWidth={3}
                                        pointerEvents='none'
                                    />
                                ))}

                                {placed.map(({ pedal, from, to }) => {
                                    const state = states.get(rowId(pedal))
                                    const isSelected = selected?.has(rowId(pedal)) ?? false
                                    if (!onClick && !isSelected) return null
                                    return (
                                        <rect
                                            key={`hit_${rowId(pedal)}`}
                                            data-press={pedal['xml:id']}
                                            data-source={source}
                                            data-selected={isSelected || undefined}
                                            x={from - REACH}
                                            y={Math.min(rest, pressed) - REACH}
                                            width={to - from + 2 * REACH}
                                            height={Math.abs(pressed - rest) + 2 * REACH}
                                            fill={isSelected ? SELECTED : 'transparent'}
                                            fillOpacity={isSelected ? 0.2 : undefined}
                                            style={onClick ? { cursor: 'pointer' } : undefined}
                                            onClick={onClick && (e => onClick(e, pedal))}
                                        >
                                            <title>{`${nameFor(source)}, ${lane.type} pedal${state ? `, ${state}` : ''}`}</title>
                                        </rect>
                                    )
                                })}
                            </g>
                        )
                    })}
                </g>
            )
        })}
    </g>
)
