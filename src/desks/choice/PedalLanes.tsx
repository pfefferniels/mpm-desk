import { useId, type MouseEvent } from 'react'
import { rowId, type AlignedPedal } from '../../fitting/alignment'
import { PedalRails } from '../PedalBand'
import { pedalLine, pressLine, pressesOf, type PedalLane } from '../pedalGeometry'
import { pedalHeldSeconds, pedalOnsetSeconds } from '../noteTiming'
import { SELECTED } from '../corrections/PressLine'
import type { PressState } from './readings'
import type { Span } from './differences'
import { AGREED_EDGE, SET_ASIDE_OPACITY, struck } from './plot'
import { Brackets } from './Brackets'

/** Two readings that pedal alike would draw one line over the other, so each gets its own track. */
const SEPARATION = 2

/** How far past a press's line a click still lands on it, in pixels. */
const REACH = 3

/** How far either side of a stretch where the readings diverge its colour reaches, in pixels. */
const BLEED = 3

/** How far the track of the reading at `index` of `count` stands from the lane's own levels. */
const offsetOf = (index: number, count: number) => (index - (count - 1) / 2) * SEPARATION

/** One pair of brackets in a lane: the readings whose presses it holds, and about what. */
interface Bracketed {
    readings: string[]
    from: number
    to: number
    top: number
    bottom: number
}

/**
 * The presses of a lane set aside, gathered into the pairs of brackets they stand in: those of
 * readings next to each other in the stack that are down at once share one pair about them all,
 * as the bars of a note set aside one under the other do on the roll, since their lines run a
 * couple of pixels apart and a pair each drew the brackets doubled. Presses are matched by when
 * they are down rather than by their ids, which need not be shared from one reading to the next,
 * and only between neighbours, so that a pair never holds the press of a reading between them.
 */
const bracketedPresses = (
    ofLane: readonly AlignedPedal[],
    sources: readonly string[],
    states: ReadonlyMap<string, PressState>,
    lane: PedalLane,
    stretchX: number,
): Bracketed[] => {
    const presses = ofLane.flatMap(pedal => {
        const index = sources.indexOf(pedal.source ?? '')
        if (index < 0 || states.get(rowId(pedal)) !== 'set aside') return []
        const from = pedalOnsetSeconds(pedal) * stretchX
        const to = from + pedalHeldSeconds(pedal) * stretchX
        if (!Number.isFinite(from) || !Number.isFinite(to)) return []
        return [{ index, from, to }]
    }).toSorted((a, b) => a.from - b.from)

    // Each press joined to those of the neighbouring readings that it is down at once with, and
    // through them to theirs: a pair of brackets to each group so joined.
    const leader = presses.map((_, i) => i)
    const find = (i: number): number => (leader[i] === i ? i : (leader[i] = find(leader[i]!)))
    presses.forEach((press, i) => {
        for (let j = i + 1; j < presses.length && presses[j]!.from < press.to; j++) {
            if (Math.abs(presses[j]!.index - press.index) === 1) leader[find(j)] = find(i)
        }
    })

    const groups = Map.groupBy(presses, (_, i) => find(i))
    return [...groups.values()].map(group => {
        const indices = [...new Set(group.map(press => press.index))].toSorted((a, b) => a - b)
        const offsets = indices.map(index => offsetOf(index, sources.length))
        return {
            readings: indices.map(index => sources[index]!),
            from: Math.min(...group.map(press => press.from)),
            to: Math.max(...group.map(press => press.to)),
            top: Math.min(lane.rest, lane.pressed) + Math.min(...offsets),
            bottom: Math.max(lane.rest, lane.pressed) + Math.max(...offsets),
        }
    })
}

interface PedalLanesProps {
    pedals: readonly AlignedPedal[]
    lanes: readonly PedalLane[]
    /** Every reading the desk colours, in the order it colours them. */
    sources: readonly string[]
    /** What the chain did with each press, by `rowId` — see `pressStates`. */
    states: ReadonlyMap<string, PressState>
    /** By pedal, where the readings do not have it down alike, in seconds — see `pedalDivergence`. */
    diverging: ReadonlyMap<AlignedPedal['type'], readonly Span[]>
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
 * Where the readings have the pedal down alike, every line is grey, as the notes they agree on
 * are; each is in its reading's colour only over a stretch where one reading has the pedal down
 * and another has it up, and a little either side, so that the step that begins the difference is
 * coloured too. Takes of one roll pedal alike nearly throughout, and the few places they do not
 * were otherwise two coloured lines among a hundred.
 *
 * What the chain did is said press by press, since a choice over a stretch takes one reading's
 * presses there and another's elsewhere. A press taken is drawn over its reading's line, heavier,
 * so the heavy line is the one the performance pedals by. A press set aside stands in round
 * brackets, before where the foot goes down and after where it comes up, as tall as the press —
 * see `SET_ASIDE_OPACITY` — the presses of neighbouring readings that are down at once in one
 * pair about them all (`bracketedPresses`); and a reading none of whose presses in the lane were
 * kept is pale besides, as its notes are.
 *
 * In the editor a click on a press scopes a choice of the pedalling to it.
 */
export const PedalLanes = ({
    pedals,
    lanes,
    sources,
    states,
    diverging,
    stretchX,
    width,
    colorFor,
    nameFor,
    selected,
    onClick,
}: PedalLanesProps) => {
    // `useId` is not a valid fragment identifier everywhere, and a clip path is referred to by one.
    const clip = `pedals_${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

    return (
        <g>
            <PedalRails lanes={lanes} width={width} />

            {lanes.map(lane => {
                const ofLane = pedals.filter(pedal => pedal.type === lane.type)
                const spans = diverging.get(lane.type) ?? []
                const top = Math.min(lane.rest, lane.pressed) - 2 * SEPARATION * sources.length
                const height = Math.abs(lane.pressed - lane.rest) + 4 * SEPARATION * sources.length
                return (
                    <g key={`lane_${lane.type}`} data-lane={lane.type}>
                        {spans.length > 0 && (
                            <defs>
                                <clipPath id={`${clip}_${lane.type}`}>
                                    {spans.map(span => (
                                        <rect
                                            key={`diverging_${String(span.from)}`}
                                            x={span.from * stretchX - BLEED}
                                            y={top}
                                            width={(span.to - span.from) * stretchX + 2 * BLEED}
                                            height={height}
                                        />
                                    ))}
                                </clipPath>
                            </defs>
                        )}

                        {sources.map((source, index) => {
                            const offset = offsetOf(index, sources.length)
                            const own = ofLane.filter(pedal => pedal.source === source)
                            const rest = lane.rest + offset
                            const pressed = lane.pressed + offset
                            const setAside = own.length > 0 && own.every(pedal => states.get(rowId(pedal)) === 'set aside')
                            const placed = own.map(pedal => {
                                const from = pedalOnsetSeconds(pedal) * stretchX
                                return { pedal, from, to: from + pedalHeldSeconds(pedal) * stretchX }
                            }).filter(({ from, to }) => Number.isFinite(from) && Number.isFinite(to))

                            // The reading's line and the presses of it taken, once in grey to be
                            // read by, and again in colour where it diverges, unmarked so that a
                            // press is found once.
                            const line = (colour: string, marked: boolean) => (
                                <>
                                    <polyline
                                        data-type={marked ? lane.type : undefined}
                                        data-source={marked ? source : undefined}
                                        points={pedalLine(pressesOf(pedals, lane.type, source, stretchX), rest, pressed, width)}
                                        fill='none'
                                        stroke={colour}
                                        strokeWidth={1.5}
                                        opacity={setAside ? SET_ASIDE_OPACITY : undefined}
                                    >
                                        {marked && <title>{`${nameFor(source)}, ${setAside ? struck(`${lane.type} pedal`) : `${lane.type} pedal`}`}</title>}
                                    </polyline>

                                    {placed.filter(({ pedal }) => states.get(rowId(pedal)) === 'taken').map(({ pedal, from, to }) => (
                                        <polyline
                                            key={`taken_${rowId(pedal)}`}
                                            data-press={marked ? pedal['xml:id'] : undefined}
                                            data-source={marked ? source : undefined}
                                            data-taken={marked || undefined}
                                            points={pressLine(from, to, rest, pressed)}
                                            fill='none'
                                            stroke={colour}
                                            strokeWidth={3}
                                            pointerEvents='none'
                                        />
                                    ))}
                                </>
                            )

                            return (
                                <g key={`pedal_${lane.type}_${source}`} data-source={source}>
                                    {line(AGREED_EDGE, true)}
                                    {spans.length > 0 && (
                                        <g data-diverging clipPath={`url(#${clip}_${lane.type})`} pointerEvents='none'>
                                            {line(colorFor(source), false)}
                                        </g>
                                    )}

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
                                                <title>
                                                    {`${nameFor(source)}, ${state === 'set aside' ? struck(`${lane.type} pedal`) : `${lane.type} pedal`}`}
                                                </title>
                                            </rect>
                                        )
                                    })}
                                </g>
                            )
                        })}

                        {bracketedPresses(ofLane, sources, states, lane, stretchX).map(({ readings, from, to, top, bottom }) => (
                            <Brackets
                                key={`bracketed_${readings.join('_')}_${String(from)}`}
                                readings={readings}
                                from={from}
                                to={to}
                                top={top}
                                bottom={bottom}
                                // Grey as the line is where the readings pedal alike.
                                colour={spans.some(span => span.from * stretchX < to && span.to * stretchX > from) ? 'black' : AGREED_EDGE}
                            />
                        ))}
                    </g>
                )
            })}
        </g>
    )
}
