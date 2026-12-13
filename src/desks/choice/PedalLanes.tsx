import { Fragment, useState, type MouseEvent } from 'react'
import { rowId, type AlignedPedal } from '../../fitting/alignment'
import { laneMiddle, type PedalLane } from '../pedalGeometry'
import { pedalHeldSeconds, pedalOnsetSeconds } from '../noteTiming'
import { SELECTED } from '../corrections/PressLine'
import type { PressState } from './readings'
import type { Span } from './differences'
import { AGREED, AGREED_EDGE, SET_ASIDE_OPACITY, struck } from './plot'
import { Brackets } from './Brackets'
import { Layered, type StackLayer } from './Layered'
import { bracketsReach, runsOf } from './brackets'
import { BRACE_GAP, ENDS, HALO, READING_GAP, bracePath, braceRoom, endsPath, signedMs } from './stack'

/** Of a lane's height, how much the bars of a press the readings differ on take, one under the other. */
const STACK_SHARE = 0.75

/** How tall the bar of each reading of a press they differ on is, at least and at most. */
const BAR_LEAST = 3
const BAR_MOST = 8

/** How tall the one bar of a press every reading makes alike is: thin, as it is the background. */
const AGREED_HEIGHT = 4

/** As far as a press's brackets can reach past it, at the most: the gap and the deepest bow. */
const BRACKETS_ROOM = 6

/** The line through the middle of a lane, so that it reads as a lane before anything is drawn in it. */
const RAIL = '#e5e7eb'

interface PedalLanesProps {
    pedals: readonly AlignedPedal[]
    lanes: readonly PedalLane[]
    /** How tall each lane is, for the bars of a press to share out. */
    laneHeight: number
    /** Every reading the desk colours, in the order it colours them. */
    sources: readonly string[]
    /** What the chain did with each press, by `rowId` — see `pressStates`. */
    states: ReadonlyMap<string, PressState>
    /** By pedal, where the readings do not have it down alike, in seconds — see `pedalDivergence`. */
    diverging: ReadonlyMap<AlignedPedal['type'], readonly Span[]>
    stretchX: number
    /** How wide the plot is, so a lane reaches the end of the piece. */
    width: number
    colorFor: (source: string) => string
    nameFor: (source: string) => string
    /** The presses the choice being made covers, by `rowId`. */
    selected?: ReadonlySet<string>
    /** Scopes a choice of the pedalling to the press. Absent in the viewer. */
    onClick?: (e: MouseEvent<Element>, pedal: AlignedPedal) => void
}

/** One reading's press, placed: where it stands among the readings, and when it is down, in seconds. */
interface Press {
    pedal: AlignedPedal
    source: string
    index: number
    from: number
    to: number
}

/**
 * A lane's presses gathered as the score's notes are, one press as each reading makes it: those
 * that are down at once, whichever readings they are of, and through them those down at once with
 * them, so that a press held over what another reading plays as two is one place with both of
 * those. By when they are down rather than by their ids, which need not be shared from one
 * reading to the next.
 */
const pressesTogether = (ofLane: readonly AlignedPedal[], sources: readonly string[]): Press[][] => {
    const presses = ofLane.flatMap(pedal => {
        const index = sources.indexOf(pedal.source ?? '')
        const from = pedalOnsetSeconds(pedal)
        const to = from + pedalHeldSeconds(pedal)
        const source = sources[index]
        if (source === undefined || !Number.isFinite(from) || !Number.isFinite(to)) return []
        return [{ pedal, source, index, from, to }]
    }).toSorted((a, b) => a.from - b.from)

    const together: Press[][] = []
    let end = -Infinity
    for (const press of presses) {
        const last = together.at(-1)
        if (last && press.from < end) last.push(press)
        else together.push([press])
        end = Math.max(end, press.to)
    }
    return together
}

interface PressReadingsProps {
    /** The press as each reading makes it, one or more of a reading where it presses more than once. */
    presses: readonly Press[]
    /** Whether some reading has the pedal down there while another has it up — see `pedalDivergence`. */
    differs: boolean
    /** The white the bars stand on, or the bars and all that goes with them — see `Layered`. */
    layer: StackLayer
    /**
     * Where the press before it in the lane ends, past its brackets: its brace and its white stop
     * short of it, so that no release is hidden, nor taken for this press's.
     */
    after: number
    type: AlignedPedal['type']
    sources: readonly string[]
    /** The middle of the lane, which the bars stand about. */
    middle: number
    laneHeight: number
    /** How tall each reading's bar is where they differ. */
    barHeight: number
    states: ReadonlyMap<string, PressState>
    selected?: ReadonlySet<string>
    stretchX: number
    colorFor: (source: string) => string
    nameFor: (source: string) => string
    onClick?: (e: MouseEvent<Element>, pedal: AlignedPedal) => void
}

/**
 * One press as each reading makes it, drawn as a note of the roll is: one thin grey bar where every
 * reading has the pedal down alike, and where they do not, a bar per reading one under the other,
 * braced, each with its lines at either end — see `NoteReadings`.
 *
 * Each reading keeps its place in the stack, the one the desk colours it in, so a reading that does
 * not press there leaves its place empty, and one that presses twice there has two bars in its
 * place. A press taken is solid; one no choice has decided yet is edged in dashes until hovered;
 * those set aside are pale, in round brackets, the readings set aside one under the other in one
 * pair. The one bar for all is solid once one of them is taken, and in brackets where they all
 * were set aside.
 *
 * A bar's tooltip says how far its reading puts the pedal down and holds it from the press taken,
 * or else the first reading's. In the editor a click on a bar scopes a choice of the pedalling to
 * the stretch the press is held over, and the one bar takes it anywhere on its lane.
 */
const PressReadings = ({ presses, differs, layer, after, type, sources, middle, laneHeight, barHeight, states, selected, stretchX, colorFor, nameFor, onClick }: PressReadingsProps) => {
    const [hovered, setHovered] = useState(false)

    const stateOf = (press: Press) => states.get(rowId(press.pedal)) ?? 'open'
    const inOrder = presses.toSorted((a, b) => a.index - b.index || a.from - b.from)
    const taken = presses.find(press => stateOf(press) === 'taken')
    // What the others are measured from, and what the one bar for all scopes a choice by.
    const reference = taken ?? inOrder[0]!
    const isSelected = presses.some(press => selected?.has(rowId(press.pedal)) ?? false)
    const label = `${type} pedal`
    const clickOf = (press: Press) => onClick && ((e: MouseEvent<Element>) => onClick(e, press.pedal))
    const cursor = onClick ? { cursor: 'pointer' } : undefined

    const band = (left: number, right: number, top: number, bottom: number, pad: number) => (
        <rect
            x={left - pad}
            y={top - pad}
            width={right - left + 2 * pad}
            height={bottom - top + 2 * pad}
            rx={2}
            fill={SELECTED}
            fillOpacity={0.2}
            stroke={SELECTED}
            strokeWidth={1.5}
            pointerEvents='none'
        />
    )

    // A press says what differs in its tooltip, and has nothing written beside it.
    if (layer === 'figures') return null

    const group = {
        'data-press-group': reference.pedal['xml:id'],
        'data-differs': differs || undefined,
        'data-selected': isSelected || undefined,
        onMouseEnter: () => setHovered(true),
        onMouseLeave: () => setHovered(false),
    }

    if (!differs) {
        if (layer === 'halo') return null
        const left = Math.min(...presses.map(press => press.from)) * stretchX
        const right = Math.max(...presses.map(press => press.to)) * stretchX
        const top = middle - AGREED_HEIGHT / 2
        const state = taken ? 'taken' : presses.every(press => stateOf(press) === 'set aside') ? 'set aside' : 'open'
        const readings = [...new Set(inOrder.map(press => press.source))]
        const who = `${readings.map(nameFor).join(' and ')}${readings.length > 1 ? ', alike' : ''}`
        return (
            <g {...group} data-merged>
                {isSelected && band(left, right, top, top + AGREED_HEIGHT, 3)}
                {/* The bar is thin, so its lane takes the click as well. */}
                {onClick && (
                    <rect
                        x={left}
                        y={middle - laneHeight / 2}
                        width={right - left}
                        height={laneHeight}
                        fill='transparent'
                        style={cursor}
                        onClick={clickOf(reference)}
                    />
                )}
                <rect
                    data-press={reference.pedal['xml:id']}
                    data-readings={readings.join(' ')}
                    data-taken={state === 'taken' ? reference.source : undefined}
                    data-set-aside={state === 'set aside' || undefined}
                    x={left}
                    y={top}
                    width={right - left}
                    height={AGREED_HEIGHT}
                    // Grey is a fill alone, a shade darker while hovered, as a note's is.
                    fill={hovered ? AGREED_EDGE : AGREED}
                    fillOpacity={0.75}
                    opacity={state === 'set aside' ? SET_ASIDE_OPACITY : undefined}
                    style={cursor}
                    onClick={clickOf(reference)}
                >
                    <title>{`${who}, ${state === 'set aside' ? struck(label) : label}`}</title>
                </rect>
                {state === 'set aside' && (
                    <Brackets readings={readings} from={left} to={right} top={top} bottom={top + AGREED_HEIGHT} colour={AGREED_EDGE} />
                )}
            </g>
        )
    }

    const whole = sources.length * barHeight + (sources.length - 1) * READING_GAP
    const topOf = (index: number) => middle - whole / 2 + index * (barHeight + READING_GAP)

    // The readings set aside one under the other, each run in one pair of brackets; a reading that
    // does not press here, or one taken, breaks a run.
    const places = sources.map((source, index) => ({ source, index, presses: presses.filter(press => press.index === index) }))
    const runs = runsOf(places, place => place.presses.length > 0 && place.presses.every(press => stateOf(press) === 'set aside'))
        .map(run => {
            const top = topOf(run[0]!.index)
            const bottom = topOf(run[run.length - 1]!.index) + barHeight
            const held = run.flatMap(place => place.presses)
            return {
                readings: run.map(place => place.source),
                from: Math.min(...held.map(press => press.from)) * stretchX,
                to: Math.max(...held.map(press => press.to)) * stretchX,
                top,
                bottom,
                reach: bracketsReach(top, bottom),
            }
        })

    // From the first reading that presses here to the last, past its brackets.
    const span = {
        left: Math.min(...presses.map(press => press.from * stretchX), ...runs.map(run => run.from - run.reach)),
        right: Math.max(...presses.map(press => press.to * stretchX), ...runs.map(run => run.to + run.reach)),
        top: topOf(inOrder[0]!.index),
        bottom: topOf(inOrder[inOrder.length - 1]!.index) + barHeight,
    }
    // A press is often put down again a moment after the one before comes up, so its brace is as
    // wide as there is room for before it, or left out.
    const brace = braceRoom(span.left, after)
    const braceAt = span.left - BRACE_GAP
    const leftmost = brace > 0 ? braceAt - brace : span.left

    // Up to the press before, where that is closer than its white would reach.
    const haloLeft = Math.max(leftmost - HALO, Math.min(after, span.left))

    if (layer === 'halo') return (
        <rect
            data-halo={reference.pedal['xml:id']}
            x={haloLeft}
            y={span.top - ENDS - HALO}
            width={span.right + HALO - haloLeft}
            height={span.bottom - span.top + 2 * (ENDS + HALO)}
            fill='white'
            fillOpacity={0.85}
            pointerEvents='none'
        />
    )

    return (
        <g {...group}>
            {isSelected && band(span.left, span.right, span.top, span.bottom, ENDS + 2)}
            {inOrder.map(press => {
                const state = stateOf(press)
                const top = topOf(press.index)
                const left = press.from * stretchX
                const right = press.to * stretchX
                const apart = press === reference
                    ? ''
                    : `down ${signedMs(press.from - reference.from)}, held ${signedMs((press.to - press.from) - (reference.to - reference.from))}`
                const who = nameFor(press.source)
                // Struck through where the chain set the press aside, as a note's tooltip is: what
                // it has of the press, or its name where it is the reference and has nothing else.
                const said = state === 'set aside'
                    ? apart ? [who, label, struck(apart)] : [who, struck(label)]
                    : [who, label, apart]
                return (
                    <Fragment key={rowId(press.pedal)}>
                        <rect
                            data-press={press.pedal['xml:id']}
                            data-source={press.source}
                            data-taken={state === 'taken' || undefined}
                            data-set-aside={state === 'set aside' || undefined}
                            x={left}
                            y={top}
                            width={right - left}
                            height={barHeight}
                            fill={colorFor(press.source)}
                            fillOpacity={0.75}
                            opacity={state === 'set aside' ? SET_ASIDE_OPACITY : undefined}
                            stroke='black'
                            strokeWidth={0.8}
                            strokeDasharray={state === 'open' && !hovered ? '1 1' : 'none'}
                            style={cursor}
                            onClick={clickOf(press)}
                        >
                            <title>{said.filter(Boolean).join(', ')}</title>
                        </rect>
                        <path
                            data-ends
                            d={endsPath(left, right, top, top + barHeight)}
                            stroke='black'
                            strokeWidth={1.25}
                            opacity={state === 'set aside' ? SET_ASIDE_OPACITY : undefined}
                            pointerEvents='none'
                        />
                    </Fragment>
                )
            })}
            {runs.map(run => (
                <Brackets
                    key={`bracketed_${run.readings.join('_')}`}
                    readings={run.readings}
                    from={run.from}
                    to={run.to}
                    top={run.top}
                    bottom={run.bottom}
                />
            ))}
            {brace > 0 && (
                <path
                    data-brace
                    d={bracePath(braceAt, span.top, span.bottom, brace)}
                    stroke='black'
                    strokeWidth={hovered || isSelected ? 1.6 : 1}
                    strokeLinecap='round'
                    pointerEvents='none'
                    fill='none'
                />
            )}
        </g>
    )
}

/**
 * What each reading did with the pedals, under the roll: each press drawn as a note of the roll
 * is, so that the pedalling is read, compared and chosen in the one language of the desk.
 *
 * A piano roll's pedal is down or up, so a press is a bar from where it goes down to where it
 * comes up, in a lane to each pedal the recordings use. The presses of the readings that are down
 * at once are one press as each reading makes it (`pressesTogether`). Where every reading has the
 * pedal down alike there, within `AGREE_MS`, it is one thin grey bar through the middle of the
 * lane; where they do not — one goes down or comes up later, or does not press at all, or presses
 * twice where another holds — each reading has a bar of its own, in its colour, one under the
 * other in the order the desk colours them, braced, with a line at either end that reaches into
 * the gap to the next, so that the eye runs down from one reading's press or lift to the next and
 * sees which comes first. That is the question a block once could not answer, when two of nearly
 * the same length lay in lanes of their own; a line that stepped down for each reading did, but
 * two pixels from the next it ran into one thick line wherever the readings agreed, and the press
 * taken was only a heavier stretch of it. Takes of one roll pedal alike nearly throughout, so the
 * grey is most of what is drawn, and the few places they do not stand out from it.
 *
 * What the chain did is said press by press, since a choice over a stretch takes one reading's
 * presses there and another's elsewhere — see `PressReadings`.
 */
export const PedalLanes = ({
    pedals,
    lanes,
    laneHeight,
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
    const barHeight = Math.min(
        BAR_MOST,
        Math.max(BAR_LEAST, (laneHeight * STACK_SHARE - (sources.length - 1) * READING_GAP) / Math.max(1, sources.length)),
    )

    return (
        <g>
            {lanes.map(lane => {
                const middle = laneMiddle(lane)
                const spans = diverging.get(lane.type) ?? []
                const together = pressesTogether(pedals.filter(pedal => pedal.type === lane.type), sources).map(presses => {
                    const from = Math.min(...presses.map(press => press.from))
                    const to = Math.max(...presses.map(press => press.to))
                    // Past its last lift, and past the bracket after it where one is set aside.
                    const end = to * stretchX + (presses.some(press => states.get(rowId(press.pedal)) === 'set aside') ? BRACKETS_ROOM : 0)
                    return { presses, differs: spans.some(span => span.from < to && span.to > from), end }
                })
                const stacks = together.map(({ presses, differs }, i) => ({
                    merged: !differs,
                    drawn: (layer: StackLayer) => (
                        <PressReadings
                            key={`${layer}_${rowId(presses[0]!.pedal)}`}
                            layer={layer}
                            after={together[i - 1]?.end ?? -Infinity}
                            presses={presses}
                            differs={differs}
                            type={lane.type}
                            sources={sources}
                            middle={middle}
                            laneHeight={laneHeight}
                            barHeight={barHeight}
                            states={states}
                            selected={selected}
                            stretchX={stretchX}
                            colorFor={colorFor}
                            nameFor={nameFor}
                            onClick={onClick}
                        />
                    ),
                }))
                return (
                    <g key={`lane_${lane.type}`} data-lane={lane.type}>
                        <line x1={0} x2={width} y1={middle} y2={middle} stroke={RAIL} strokeWidth={1} />
                        <Layered stacks={stacks} />
                    </g>
                )
            })}
        </g>
    )
}
