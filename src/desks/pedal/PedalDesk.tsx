import { useState, type MouseEvent } from "react"
import { useHotkeys } from "react-hotkeys-hook"
import { Check, Clear } from "@mui/icons-material"
import type { Normalized } from "espressivo"
import { isGuided, type InsertPedalOptions } from "../../fitting/transformers/pedal/InsertPedal"
import { call } from "../../fitting/calls"
import { guidedMovements } from "../../fitting/transformers/pedal/approximateMovement"
import { rowId, type AlignedPedal } from "../../fitting/alignment"
import { getInstructions } from "../../fitting/instructions/index"
import { DeskProps } from "../DeskProps"
import { MovementSegment } from "./MovementSegment"
import { useSymbolicZoom } from "../../hooks/ZoomProvider"
import { useCallSelection } from "../../hooks/CallSelection"
import { useCallMenu } from "../../components/CallMenu"
import { useEditable } from "../../hooks/Editing"
import { PressBox } from "./PressBox"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { filterMap } from "espressivo"
import { PedalGutter, TickScale } from "./PedalAxes"
import { GUTTER_WIDTH, LANE_HEIGHT, PLOT_TOP, pedalPlot } from "./layout"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { svgPoint } from "../../utils/svgPoint"
import { guideAt, guidesOfMovements, withGuideMoved, type PedalGuides } from "./guides"
import { useAudition } from "../kit/audition"
import { callsOf } from "../kit/calls"
import { ToolChoice } from "../kit/ToolChoice"

/** The guides' colour, as the dynamics desk draws its own. */
const GUIDE = 'darkred'

type Mode = 'trace' | 'guide'

const MODES = [
    { value: 'trace', label: 'Trace' },
    { value: 'guide', label: 'Guide' },
] as const satisfies readonly { value: Mode, label: string }[]

/** A press being guided, and the guides drawn for it so far. */
interface Draft {
    pedal: AlignedPedal
    guides: PedalGuides
}

/**
 * The pedal desk: a lane per pedal on the tick grid, with each recorded press as the line it drew
 * and the movements the document holds under it, both at the depth they are at.
 *
 * In Trace mode a click on a press writes its recorded line as movements; one that has movements
 * is clicked on its line, the area being theirs to be selected by. In Guide mode a click
 * picks the press and a click in its lane pencils in a guide, a point its curve passes through;
 * a guide drags, and Alt+Shift+click removes it. Apply writes the curve through the guides.
 *
 * A press has one call: writing it again replaces the one it had.
 */
export const PedalDesk = ({ msm, mpm, residual, addCall }: DeskProps) => {
    const { activeElements, setActiveElement, activeEvidence, activeCallIds, calls } = useCallSelection();
    const { forElement } = useCallMenu();
    const editable = useEditable()

    const stretchX = useSymbolicZoom()
    const { hear } = useAudition()

    const scrollContainerRef = useScrollRegistration('pedal-desk', 'symbolic')

    const [mode, setMode] = useState<Mode>('trace')
    const [draft, setDraft] = useState<Draft>()
    /** The date of the guide being dragged. */
    const [dragging, setDragging] = useState<number>()

    useHotkeys('escape', () => setDraft(undefined), { enabled: editable && draft !== undefined })
    useHotkeys('g', () => {
        setMode(mode === 'trace' ? 'guide' : 'trace')
        setDraft(undefined)
    }, { enabled: editable }, [mode])

    // `needsChoice` keeps the desk shut until a residual exists. Below the hooks, so that the
    // hooks called stay the same.
    if (!residual) return null

    // `@controller` is optional on a `<movement>`; one without it gets the fallback lane.
    const allMovements = getInstructions(mpm, 'movement')
    const movementsByController = Object.groupBy(allMovements, m => m.controller ?? 'unknown')

    // Only the residual places a recorded pedal on the tick grid; one it cannot place yet (no
    // `<tempo>` covers it) is neither drawn nor named.
    const presses = filterMap(msm.pedals, pedal => {
        const line = residual.ofPedal(pedal)?.tickTravel
        if (!line || line.length < 2) return null

        return { pedal, line }
    })

    const plot = pedalPlot([...presses.map(press => press.pedal.type), ...Object.keys(movementsByController)])
    const width = msm.end * stretchX

    const pedalCalls = callsOf(calls, 'InsertPedal')
    /** The calls that state guides, with their presses. */
    const guided = pedalCalls.flatMap(({ id, options }) =>
        isGuided(options) ? [{ call: id, pedal: options.pedal, guides: options.guides }] : [])

    const typeOf = new Map(msm.pedals.map(pedal => [pedal['xml:id'], pedal.type]))
    // Every call's guides, on its press's lane; the press being guided shows its draft.
    const stated = guided.flatMap(({ call, pedal, guides }) => {
        const type = typeOf.get(pedal)
        return type === undefined || pedal === draft?.pedal['xml:id'] ? [] : [{ call, type, guides }]
    })

    /** The movements written for a press, which carry its id. */
    const movementsOf = (pedal: string) =>
        allMovements.filter(movement => movement.id?.startsWith(`${pedal}_`))

    /** Writes a press's call, in place of the ones it had. */
    const write = (options: InsertPedalOptions & { pedal: string }) =>
        addCall(
            call('InsertPedal', options),
            pedalCalls.filter(had => had.options.pedal === options.pedal).map(had => had.id),
        )

    /** Guides a press, from the guides it has or the movements it was given. */
    const guide = (pedal: AlignedPedal) => {
        const id = pedal['xml:id']
        const guides = guided.find(had => had.pedal === id)?.guides
            ?? guidesOfMovements(movementsOf(id))
        setDraft({ pedal, guides: new Map(guides) })
    }

    const apply = () => {
        if (!draft) return
        const guides = new Map([...draft.guides].sort(([a], [b]) => a - b))
        write({ pedal: draft.pedal['xml:id'], guides })
        setDraft(undefined)
    }

    /** Where the pointer is in a lane hanging at `laneY`, as a guide. */
    const pointer = (e: MouseEvent<SVGElement>, laneY: number) => {
        const svg = e.currentTarget.ownerSVGElement ?? (e.currentTarget as SVGSVGElement)
        const pt = svgPoint(svg, e.clientX, e.clientY)
        return pt && guideAt(pt.x, pt.y - laneY, stretchX)
    }

    const draftLane = draft && plot.lanes.find(lane => lane.controller === draft.pedal.type)

    return (
        <div>
            {editable && <DeskToolbar>
                <ToolGroup label='Mode'>
                    <ToolChoice
                        value={mode}
                        choices={MODES}
                        onChange={next => {
                            setMode(next)
                            setDraft(undefined)
                        }}
                    />
                </ToolGroup>

                <ToolGroup>
                    <ToolbarButton
                        icon={<Check />}
                        label='Apply'
                        tooltip={!draft ? 'Pick a press in Guide mode' : draft.guides.size < 2 ? 'Needs two guides' : ''}
                        disabled={!draft || draft.guides.size < 2}
                        onClick={apply}
                    >
                        Apply
                    </ToolbarButton>
                    <ToolbarButton
                        icon={<Clear />}
                        label='Clear Guides'
                        tooltip={!draft || draft.guides.size === 0 ? 'No guides' : ''}
                        disabled={!draft || draft.guides.size === 0}
                        onClick={() => setDraft(draft && { ...draft, guides: new Map() })}
                    >
                        Clear Guides
                    </ToolbarButton>
                </ToolGroup>
            </DeskToolbar>}

            {/* The names have a column of their own beside the scroller; both halves are
                `plot.height` tall over the same viewBox extent, so a name meets its lane. */}
            <div style={{ display: 'flex', alignItems: 'flex-start', width: '100vw' }}>
                <svg
                    style={{ flex: '0 0 auto' }}
                    width={GUTTER_WIDTH}
                    height={plot.height}
                    viewBox={[-GUTTER_WIDTH, 0, GUTTER_WIDTH, plot.height].join(' ')}
                >
                    <PedalGutter plot={plot} />
                </svg>

                <div
                    ref={scrollContainerRef}
                    style={{ flex: 1, minWidth: 0, overflowX: 'scroll', overflowY: 'hidden' }}
                >
                    <svg
                        width={width}
                        height={plot.height}
                        onMouseMove={dragging === undefined || !draft || !draftLane ? undefined : (e) => {
                            const to = pointer(e, draftLane.y)
                            if (!to) return
                            setDraft({ ...draft, guides: withGuideMoved(draft.guides, dragging, to) })
                            if (!draft.guides.has(to.date) || to.date === dragging) setDragging(to.date)
                        }}
                        onMouseUp={dragging === undefined ? undefined : () => setDragging(undefined)}
                        onMouseLeave={dragging === undefined ? undefined : () => setDragging(undefined)}
                    >
                        {/* `'global'`, unlike the arpeggiation desks: `InsertPedal` writes to
                            `movement`/`global` whatever the scope. Under the lanes, so that a
                            press stays one target, and past them, so that a chord can be heard
                            wherever the pedal is. */}
                        {Array.from(msm.in('global').chords().entries()).map(([date, chord]) => {
                            return (
                                <g key={`chord_${date}`}>
                                    <line
                                        x1={date * stretchX}
                                        y1={PLOT_TOP}
                                        x2={date * stretchX}
                                        y2={plot.axisY}
                                        stroke='black'
                                        strokeOpacity={0.2}
                                        strokeWidth={3}
                                        onMouseOver={() => hear(chord)}
                                    />
                                </g>
                            )
                        })}

                        {plot.lanes.map(lane => {
                            const movements = [...(movementsByController[lane.controller] ?? [])]
                                .sort((a, b) => a.date - b.date)

                            return (
                                <g
                                    key={lane.controller}
                                    className={`controller_${lane.controller}`}
                                    transform={`translate(0, ${lane.y})`}
                                >
                                    {/* The rail the lane hangs from, `@position` 0. */}
                                    <line x1={0} y1={0} x2={width} y2={0} stroke='#e5e7eb' />

                                    {/* A movement lasts until the next; the last one holds to the
                                        end of the piece (issue #33). */}
                                    {movements.map((movement, i) => (
                                        <g key={`movement_${movement.id}`} onContextMenu={forElement(movement.id)}>
                                            <MovementSegment
                                                instruction={{ ...movement, endDate: movements[i + 1]?.date ?? msm.end }}
                                                stretchX={stretchX}
                                                stretchY={LANE_HEIGHT}
                                                onClick={() => movement.id && setActiveElement(movement.id)}
                                                fill={movement.id && activeElements.includes(movement.id) ? 'orange' : 'lightblue'}
                                            />
                                        </g>
                                    ))}

                                    {/* Over the movements, which in Guide mode are the surface and
                                        not a target. */}
                                    {draft && lane === draftLane && (
                                        <rect
                                            data-draft-surface
                                            x={0}
                                            y={0}
                                            width={width}
                                            height={LANE_HEIGHT}
                                            fill='transparent'
                                            style={{ cursor: 'crosshair' }}
                                            onClick={(e) => {
                                                const at = pointer(e, lane.y)
                                                if (!at || draft.guides.has(at.date)) return
                                                setDraft({ ...draft, guides: new Map(draft.guides).set(at.date, at.position) })
                                            }}
                                        />
                                    )}

                                    {presses.filter(({ pedal }) => pedal.type === lane.controller).map(({ pedal, line }) => (
                                        <PressBox
                                            key={`pedal_${rowId(pedal)}`}
                                            pedal={pedal}
                                            line={line}
                                            stretchX={stretchX}
                                            // Only by its line, where its box would cover the
                                            // movements it has or the lane guides are pencilled in.
                                            grab={lane === draftLane
                                                || (!(editable && mode === 'guide') && movementsOf(pedal['xml:id']).length > 0)
                                                ? 'line'
                                                : 'box'}
                                            evidence={activeEvidence.has(pedal['xml:id'])}
                                            onPick={!editable
                                                ? undefined
                                                : mode === 'trace'
                                                  ? picked => write({ pedal: picked['xml:id'] })
                                                  : guide}
                                            picked={draft?.pedal['xml:id'] === pedal['xml:id']}
                                        />
                                    ))}

                                    {stated.filter(({ type }) => type === lane.controller).map(({ call, guides }) =>
                                        [...guides].map(([date, position]) => (
                                            <text
                                                key={`guide_${call}_${String(date)}`}
                                                data-guide={`${call}@${String(date)}`}
                                                x={date * stretchX}
                                                y={position * LANE_HEIGHT}
                                                fill={activeCallIds.has(call) ? 'orange' : GUIDE}
                                                fontSize={10}
                                                fontWeight={activeCallIds.has(call) ? 'bold' : 'normal'}
                                                textAnchor='middle'
                                                dominantBaseline='middle'
                                                pointerEvents='none'
                                            >
                                                x
                                            </text>
                                        )))}

                                    {draft && lane === draftLane && (
                                        <DraftGuides
                                            draft={draft}
                                            stretchX={stretchX}
                                            onGrab={setDragging}
                                            onRemove={(date) => {
                                                const guides = new Map(draft.guides)
                                                guides.delete(date)
                                                setDraft({ ...draft, guides })
                                            }}
                                        />
                                    )}
                                </g>
                            )
                        })}

                        <TickScale end={msm.end} stretchX={stretchX} y={plot.axisY} />
                    </svg>
                </div>
            </div>
        </div>
    )
}

interface DraftGuidesProps {
    draft: Draft
    stretchX: number
    onGrab: (date: number) => void
    onRemove: (date: number) => void
}

/**
 * The press being guided, in its lane: the curve its guides would write, dashed, and the guides
 * themselves, each a handle.
 */
const DraftGuides = ({ draft, stretchX, onGrab, onRemove }: DraftGuidesProps) => {
    const id = draft.pedal['xml:id']
    const movements = guidedMovements([...draft.guides].map(([date, position]) => ({ date, position })))

    return (
        <g className='draftGuides' data-press={`guiding_${id}`}>
            {movements.map((movement, i) => (
                <MovementSegment
                    key={`draft_${String(movement.date)}`}
                    instruction={{
                        id: `${id}_draft_${String(i)}`,
                        date: movement.date,
                        endDate: movements[i + 1]?.date ?? movement.date,
                        position: movement.position as Normalized,
                        ...(movement.transitionTo !== undefined && { transitionTo: movement.transitionTo as Normalized }),
                        ...(movement.curvature !== undefined && { curvature: movement.curvature }),
                        ...(movement.protraction !== undefined && { protraction: movement.protraction }),
                    }}
                    stretchX={stretchX}
                    stretchY={LANE_HEIGHT}
                    fill='none'
                    stroke={GUIDE}
                    strokeDasharray='4 3'
                    pointerEvents='none'
                />
            ))}
            {[...draft.guides].map(([date, position]) => (
                <circle
                    key={`draft_guide_${String(date)}`}
                    data-draft-guide={String(date)}
                    cx={date * stretchX}
                    cy={position * LANE_HEIGHT}
                    r={4}
                    fill={GUIDE}
                    style={{ cursor: 'move' }}
                    onMouseDown={(e) => {
                        e.stopPropagation()
                        onGrab(date)
                    }}
                    onClick={(e) => {
                        e.stopPropagation()
                        if (e.altKey && e.shiftKey) onRemove(date)
                    }}
                >
                    <title>{`${String(date)}: ${String(position)}`}</title>
                </circle>
            ))}
        </g>
    )
}
