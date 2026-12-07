import { Fragment, useMemo } from "react"
import { rowId, type AlignedNote } from "../../fitting/alignment"
import { useSymbolicZoom } from "../../hooks/ZoomProvider"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { velocityAxis } from "../velocityAxis"
import { VerticalScale } from "../dynamics/VerticalScale"
import { EVIDENCE_COLOUR } from "../evidence"
import { SELECTED } from "../corrections/PressLine"
import { FOLLOWED_COLOUR, SET_ASIDE_OPACITY, struck, type ReadingsPlotProps } from "./plot"
import { useEditable } from "../../hooks/Editing"
import { ChoiceLane } from "./ChoiceLane"
import { layChoices, type Reach } from "./choiceLane"
import { PlotLegend } from "./ReadingsLegend"
import { useHeightOf } from "./measure"
import type { Preferred } from "./readings"
import { Strike } from "./Strike"

/** Room before the first note and after the last, so a dot at either end is drawn whole. */
const MARGIN = 20
/** Wide enough for the tick, its gap and a three-digit velocity at font size 8, as on the corrections desk. */
const SCALE_WIDTH = 34
/** The axis line is 1.5 wide on x = 0, so the gutter reaches a hair past it, or half is clipped. */
const AXIS_BLEED = 1
/** How far apart the readings of one note are set, so two that agree are both seen. */
const SPACING = 4
const RADIUS = 3.5
/** Around the dots of a note, for a band or a ring to stand clear of them. */
const PAD = 3

interface NoteVelocitiesProps {
    /** The notes the dots stand for, by `xml:id`. */
    ids: readonly string[]
    /** The rows of one of them, one per reading, in the order the readings are coloured. */
    notes: AlignedNote[]
    x: number
    y: (velocity: number) => number
    colorFor: ReadingsPlotProps['colorFor']
    nameFor: ReadingsPlotProps['nameFor']
    onClick: ReadingsPlotProps['onNote']
    evidence: boolean
    followed: boolean
    selected: boolean
    /** The reading the chain took this note's velocity from — see `takenVelocities`. */
    taken: string | null | undefined
}

/**
 * One score note's velocity as each reading has it: a dot per reading, side by side at the note's
 * date, joined by a line, so that how far apart the readings are is how long the line is.
 *
 * Or the notes of a chord that every reading strikes alike: they would be drawn one over the other,
 * so they are drawn once, as the corrections desk draws a chord at a velocity as one dot, and a
 * click scopes the choice to all of them.
 *
 * Once the chain has taken a reading's velocity, its dot is edged in black and the others are
 * struck through, and pale — see `SET_ASIDE_OPACITY`. Before then no dot is either. The bands
 * behind the dots and the ring around them are the timing roll's: the choice being made, a note
 * followed here, a selected call's evidence.
 */
const NoteVelocities = ({ ids, notes, x, y, colorFor, nameFor, onClick, evidence, followed, selected, taken }: NoteVelocitiesProps) => {
    const first = notes[0]
    if (!first) return null
    const placed = notes.map((note, i) => ({ note, cx: x + (i - (notes.length - 1) / 2) * SPACING, cy: y(note.velocity) }))
    const left = Math.min(...placed.map(dot => dot.cx)) - RADIUS - PAD
    const right = Math.max(...placed.map(dot => dot.cx)) + RADIUS + PAD
    const top = Math.min(...placed.map(dot => dot.cy)) - RADIUS - PAD
    const bottom = Math.max(...placed.map(dot => dot.cy)) + RADIUS + PAD
    const band = (colour: string, opacity: number, ring = false) => (
        <rect
            x={left}
            y={top}
            width={right - left}
            height={bottom - top}
            rx={3}
            fill={ring ? 'none' : colour}
            fillOpacity={ring ? undefined : opacity}
            stroke={colour}
            strokeWidth={1.5}
            pointerEvents='none'
        />
    )
    const reference = notes.find(note => taken && note.source === taken)

    return (
        <g
            data-note={first['xml:id']}
            data-notes={ids.join(' ')}
            data-evidence={evidence || undefined}
            data-followed={followed || undefined}
            data-selected={selected || undefined}
        >
            {followed && band(FOLLOWED_COLOUR, 0.35)}
            {selected && band(SELECTED, 0.2)}
            {notes.length > 1 && (
                // Through the dots themselves, from the loudest down to the softest, so that it
                // meets each where it is drawn. The dots stand side by side in the readings' order,
                // which is not their order in height, so taking an end's x from one dot and its y
                // from another would draw a line that leans away from both.
                <polyline
                    points={placed
                        .toSorted((a, b) => a.cy - b.cy)
                        .map(dot => `${String(dot.cx)},${String(dot.cy)}`)
                        .join(' ')}
                    fill='none'
                    stroke='#9ca3af'
                    strokeWidth={1}
                    pointerEvents='none'
                />
            )}
            {placed.map(({ note, cx, cy }) => {
                const source = note.source || 'unknown'
                const state = taken === undefined ? 'open' : note.source === taken ? 'taken' : 'set aside'
                const colour = colorFor(source)
                const symbol = onClick ? undefined : note.symbol
                const apart = reference && note !== reference ? ` (${note.velocity - reference.velocity > 0 ? '+' : ''}${note.velocity - reference.velocity})` : ''
                const had = `velocity ${note.velocity}${apart}`
                // Struck through where the chain set the reading aside, as its dot is; the one taken
                // is then the one not struck, and needs no word of its own.
                const said = state === 'set aside' ? struck(had) : had
                const dot = (
                    <circle
                        data-source={source}
                        data-id={note['xml:id']}
                        data-taken={state === 'taken' || undefined}
                        data-set-aside={state === 'set aside' || undefined}
                        cx={cx}
                        cy={cy}
                        r={RADIUS}
                        fill={colour}
                        stroke={state === 'taken' ? 'black' : colour}
                        strokeWidth={state === 'taken' ? 1 : 1.2}
                        opacity={state === 'set aside' ? SET_ASIDE_OPACITY : undefined}
                        style={onClick ? { cursor: 'pointer' } : undefined}
                        onClick={onClick && (e => onClick(e, ids, note.date))}
                    >
                        <title>
                            {`${ids.length > 1 ? `${ids.length} notes, ` : ''}${nameFor(source)}, ${said}`}
                            {symbol && `\n${symbol}`}
                        </title>
                    </circle>
                )
                return (
                    <Fragment key={rowId(note)}>
                        {symbol ? <a href={symbol} target='_blank' rel='noreferrer'>{dot}</a> : dot}
                        {state === 'set aside' && <Strike from={cx - RADIUS} to={cx + RADIUS} y={cy} />}
                    </Fragment>
                )
            })}
            {evidence && band(EVIDENCE_COLOUR, 0, true)}
        </g>
    )
}

/**
 * Every reading's velocities, on the score's time rather than the recording's.
 *
 * On the score's time every reading of a note stands at the same date, so the readings differ only
 * in height: one take louder than another over a passage is two rows of dots drawn apart, which on
 * the roll was a shade of each bar and a figure beside it. The plot a choice of the velocity is made
 * on; a click on a dot scopes a choice to its note. The choices of the velocity made already are
 * marked over the dots, each a handle on its call (`ChoiceLane`), with the legend under them.
 */
export const VelocityReadings = ({
    notes,
    colorFor,
    nameFor,
    order,
    taken,
    evidence,
    followed,
    selected,
    onNote,
    choices,
    legend,
}: ReadingsPlotProps & { notes: readonly AlignedNote[] }) => {
    const stretchX = useSymbolicZoom()
    const editable = useEditable()
    const registerScroll = useScrollRegistration('choice-velocity', 'symbolic', MARGIN)
    const [scrollContainerRef, containerHeight] = useHeightOf<HTMLDivElement>('client', 400, registerScroll)
    const [legendRef, legendHeight] = useHeightOf<HTMLDivElement>('offset', 0)

    const end = notes.reduce((acc, note) => Math.max(acc, note.date + note.duration), 0)
    const width = end * stretchX + 2 * MARGIN

    // The choices of the velocity, over the dates of the notes they cover.
    const dates = useMemo(() => new Map(notes.map(note => [note['xml:id'], note.date])), [notes])
    const lane = layChoices(
        choices.flatMap(preference => preference.aspects.includes('velocity')
            ? [{ preference, takes: ['velocity'] as const, reach: reachOnScore(preference.where, dates, stretchX) }]
            : []),
        width,
        nameFor,
        editable,
    )

    // The dots stand under the choices and the legend.
    const top = lane.height + legendHeight + LEGEND_GAP
    const axis = useMemo(
        () => velocityAxis(notes.map(note => note.velocity), Math.max(100, containerHeight - top)),
        [notes, containerHeight, top],
    )

    // A note by its readings, and then the notes of one date that every reading strikes alike,
    // and that the chain took alike, as one.
    const groups = useMemo(() => {
        const byNote = Object.values(Object.groupBy(notes, note => note['xml:id']))
            .filter((rows): rows is AlignedNote[] => rows !== undefined && rows.length > 0)
            .map(rows => rows.toSorted((a, b) => order(a) - order(b)))
        const alike = Map.groupBy(byNote, rows => {
            const id = rows[0]?.['xml:id'] ?? ''
            const profile = rows.map(row => `${row.source ?? ''}:${String(row.velocity)}`).join(' ')
            return `${String(rows[0]?.date)}|${profile}|${String(taken.get(id))}`
        })
        return [...alike.values()].map(same => ({ ids: same.map(rows => rows[0]?.['xml:id'] ?? ''), rows: same[0] ?? [] }))
    }, [notes, order, taken])

    const drawn = groups.map(({ ids, rows }) => (
        <NoteVelocities
            key={`velocity_${ids.join('_')}`}
            ids={ids}
            notes={rows}
            x={MARGIN + (rows[0]?.date ?? 0) * stretchX}
            y={axis.y}
            colorFor={colorFor}
            nameFor={nameFor}
            onClick={onNote}
            evidence={ids.some(id => evidence.has(id))}
            followed={ids.some(id => followed.has(id))}
            selected={ids.some(id => selected.has(id))}
            taken={taken.get(ids[0] ?? '')}
        />
    ))

    return (
        // The scale in a column of its own beside the scroller, as on the dynamics and corrections
        // desks, so a dot scrolls past the axis rather than under it.
        <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-start', width: '100%', height: '100%' }}>
            <svg
                style={{ flex: '0 0 auto' }}
                width={SCALE_WIDTH}
                height={containerHeight}
                viewBox={`${-SCALE_WIDTH + AXIS_BLEED} 0 ${SCALE_WIDTH} ${containerHeight}`}
            >
                <g transform={`translate(0 ${String(top)})`}>
                    <VerticalScale axis={axis} />
                </g>
            </svg>
            <div ref={scrollContainerRef} style={{ flex: 1, minWidth: 0, height: '100%', overflowX: 'scroll', overflowY: 'hidden', position: 'relative' }}>
                <svg data-plot='velocity' width={width} height={containerHeight} style={{ userSelect: 'none', display: 'block' }}>
                    <g transform={`translate(0 ${String(top)})`}>{drawn}</g>
                </svg>
                <ChoiceLane {...lane} width={width} depth={containerHeight} colorFor={colorFor} nameFor={nameFor} />
            </div>

            <PlotLegend ref={legendRef} top={lane.height} left={SCALE_WIDTH}>{legend}</PlotLegend>
        </div>
    )
}

/** Between the legend over the dots and the loudest of them. */
const LEGEND_GAP = 4

/**
 * Where on the velocity plot a choice reaches: over the dates of the notes it covers, its stretch
 * of ticks, or the whole of it for a choice of the whole piece.
 */
const reachOnScore = (where: Preferred['where'], dates: ReadonlyMap<string, number>, stretchX: number): Reach => {
    if (!where) return { kind: 'everything' }
    const covered = 'noteIDs' in where
        ? where.noteIDs.flatMap(id => dates.get(id) ?? [])
        : [where.from, where.to]
    if (covered.length === 0) return { kind: 'nothing' }
    // Half a dot's room either side, so a choice of one note covers its dots.
    const reach = RADIUS + SPACING
    return {
        kind: 'stretch',
        left: MARGIN + Math.min(...covered) * stretchX - reach,
        right: MARGIN + Math.max(...covered) * stretchX + reach,
    }
}
