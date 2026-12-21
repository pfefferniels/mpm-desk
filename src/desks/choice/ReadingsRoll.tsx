import { NavigateBefore, NavigateNext } from "@mui/icons-material"
import { Fragment, useCallback, useMemo, useRef, useState, type MouseEvent } from "react"
import { rowId, type AlignedNote, type AlignedPedal } from "../../fitting/alignment"
import { onsetSeconds, pedalHeldSeconds, pedalOnsetSeconds, soundedSeconds, wasSounded } from "../noteTiming"
import { usePhysicalZoom } from "../../hooks/ZoomProvider"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { PedalLanes } from "./PedalLanes"
import { PedalLaneLabels } from "../PedalBand"
import { PEDAL_AREA, PEDAL_GUTTER, PEDAL_LABEL_WIDTH, laneMiddle, pedalLanes } from "../pedalGeometry"
import { EVIDENCE_COLOUR } from "../evidence"
import { SELECTED } from "../corrections/PressLine"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { ToolStatus } from "../../components/toolbar/ToolStatus"
import { useEditable } from "../../hooks/Editing"
import type { Preferred, PressState, Readings } from "./readings"
import { AGREE_MS, timingDifferences, type NoteDifference } from "./differences"
import { scaleOf, tallness } from "../describe/roll/geometry"
import { ChoiceLane, ChoiceLaneLabel } from "./ChoiceLane"
import { layChoices, type Reach } from "./choiceLane"
import { PlotLegend } from "./ReadingsLegend"
import { useHeightOf } from "./measure"
import { AGREED, AGREED_EDGE, FOLLOWED_COLOUR, SET_ASIDE_OPACITY, struck, type ReadingsPlotProps } from "./plot"
import { Brackets } from "./Brackets"
import { Layered, type StackLayer } from "./Layered"
import { bracketsReach, runsOf } from "./brackets"
import { BRACE, BRACE_GAP, ENDS, HALO, READING_GAP, bracePath, endsPath, signedMs } from "./stack"
import { Accidental, Octaves } from "../pitch/marks"
import { PitchLabels } from "../pitch/PitchGutter"
import { gutterOf, notationOf, pitchedOf, rowsOf, writtenOf, yOf } from "../pitch/rows"
import { accidentalSize } from "../pitch/smufl"
import { accidentalOf } from "../pitch/staff"
import { useStepKeys } from "../../hooks/useStepKeys"

/** The tallest a row is drawn, in pixels. */
const ROW_MOST = 24

/** A bar's height at the recording's level, as a share of its row, and its least and most. */
const LEVEL_SHARE = 0.85
const LEVEL_LEAST = 5
const LEVEL_MOST = 14

/** Steps of velocity at and past which a difference is written at full strength. */
const CLEAR_STEPS = 8

/** The faintest a difference is written: a step or two. */
const FAINTEST = 0.15

/**
 * How strongly a velocity difference of `steps` is written, from {@link FAINTEST} at a step to
 * full at {@link CLEAR_STEPS} and past.
 */
const significance = (steps: number): number => Math.min(1, Math.max(FAINTEST, Math.abs(steps) / CLEAR_STEPS))

/** A difference of velocity, as it is written: signed, in steps. */
const signedSteps = (steps: number): string => `${steps > 0 ? '+' : steps < 0 ? '−' : '±'}${Math.abs(steps)}`

/** From the bars to what is written after them. */
const FIGURE_GAP = 3

/** The room above the rows for the key signature beside them. */
const HEAD = 30

/** Whether a note's readings are drawn as one bar: alike in time and from one roll symbol. */
const isMerged = (notes: readonly AlignedNote[], difference: NoteDifference): boolean =>
    !difference.differs && new Set(notes.map(note => note.symbol)).size === 1

interface NoteReadingsProps {
    /** The note's rows, one per reading, in the order the readings are coloured. */
    notes: AlignedNote[]
    /** How its readings differ, and from which of them that is measured. */
    difference: NoteDifference
    /** Whether its readings are drawn as one bar (see {@link isMerged}). */
    merged: boolean
    /** Which layer of the note to draw: its white, its bars and marks, or its velocity figures. */
    layer: StackLayer
    stretchX: number
    /** The row the note stands on: where its upper edge is, and how tall it is. */
    row: { top: number; height: number }
    /** How tall a bar of this velocity is drawn, in pixels. */
    heightOf: (velocity: number) => number
    /** How large the differences of velocity are written. */
    figureSize: number
    /** The note's accidental and its size, where its spelling departs from the key signature. */
    accidental: { alter: number; size: number } | null
    /** Scopes the choice to the note. Absent in the viewer, where a choice is not made. */
    onClick?: ReadingsPlotProps['onNote']
    colorFor: (source: string) => string
    nameFor: (source: string) => string
    /** One of the selected calls chose for this note. */
    evidence: boolean
    /** The reader followed this note here from another desk (see `useFollowBack`). */
    followed: boolean
    /** The choice being made covers this note. */
    selected: boolean
    /**
     * The reading the chain took this note's timing from, `null` where it took none, and undefined
     * while the readings still stand side by side (see `takenNotes`).
     */
    taken: string | null | undefined
    /** The same of its velocity (see `takenVelocities`). */
    velocityTaken: string | null | undefined
}

/**
 * One score note as each reading plays it: one grey bar where the readings are alike, else a bar
 * per reading, braced; each bar as tall as it is loud, with each reading's velocity difference in
 * steps written after it.
 *
 * Once the chain has taken a reading, the others are bracketed and pale. A click scopes the choice
 * to the note; in the viewer a bar links to the symbol of the roll that sounds it.
 */
const NoteReadings = ({ notes, difference, merged, layer, stretchX, row, heightOf, figureSize, accidental, onClick, colorFor, nameFor, evidence, followed, selected, taken, velocityTaken }: NoteReadingsProps) => {
    const [hovered, setHovered] = useState(false)

    const { reference } = difference
    const refOnset = onsetSeconds(reference)
    const refLength = soundedSeconds(reference)
    // The reference stands for them all where they are alike: it is the one taken, where one is.
    const drawn = merged ? [reference] : notes
    const vivid = !merged && (difference.differs || hovered || followed)

    // What the others' velocities are counted from: the one taken, or else the timing's reference.
    const measuredFrom = notes.find(note => velocityTaken && note.source === velocityTaken) ?? reference
    const stepsOf = (note: AlignedNote) => note.velocity - measuredFrom.velocity
    const velocityStateOf = (note: AlignedNote) =>
        velocityTaken === undefined ? 'open' : note.source === velocityTaken ? 'taken' : 'set aside'
    const alikeInVelocity = notes.every(note => note.velocity === measuredFrom.velocity)

    const middle = row.top + row.height / 2
    const heights = drawn.map(note => heightOf((merged ? measuredFrom : note).velocity))
    const whole = heights.reduce((sum, height) => sum + height, 0) + (drawn.length - 1) * READING_GAP
    const tops = heights.map((_, i) =>
        middle - whole / 2 + heights.slice(0, i).reduce((sum, height) => sum + height + READING_GAP, 0))
    const topOf = (i: number) => tops[i] ?? middle
    const bottomOf = (i: number) => topOf(i) + (heights[i] ?? 0)

    const stateOf = (note: AlignedNote) =>
        taken === undefined ? 'open' : note.source === taken ? 'taken' : 'set aside'

    const runs = runsOf(drawn.map((note, i) => ({ note, i })), ({ note }) => stateOf(note) === 'set aside')
        .map(run => {
            const top = topOf(run[0]!.i)
            const bottom = bottomOf(run[run.length - 1]!.i)
            return {
                // The one bar for all brackets every reading it stands for.
                readings: merged
                    ? notes.map(row => row.source || 'unknown')
                    : run.map(({ note }) => note.source || 'unknown'),
                from: Math.min(...run.map(({ note }) => onsetSeconds(note))) * stretchX,
                to: Math.max(...run.map(({ note }) => onsetSeconds(note) + soundedSeconds(note))) * stretchX,
                top,
                bottom,
                reach: bracketsReach(top, bottom),
            }
        })

    // Where each bar and pair of brackets is drawn, for the band to cover and the brace to clear.
    const placed = [
        ...drawn.map((note, i) => {
            const onset = onsetSeconds(note)
            return { left: onset * stretchX, right: (onset + soundedSeconds(note)) * stretchX, top: topOf(i), bottom: bottomOf(i) }
        }),
        ...runs.map(run => ({ left: run.from - run.reach, right: run.to + run.reach, top: run.top, bottom: run.bottom })),
    ]
    const span = {
        left: Math.min(...placed.map(bar => bar.left)),
        right: Math.max(...placed.map(bar => bar.right)),
        top: Math.min(...placed.map(bar => bar.top)),
        bottom: Math.max(...placed.map(bar => bar.bottom)),
    }
    // Past the lines at the ends of the bars, where there are any.
    const pad = merged ? 3 : ENDS + 2
    // The brace clears the earliest onset of its bars and the bracket before it.
    const braceAt = span.left - BRACE_GAP
    const band = (colour: string, opacity: number) => (
        <rect
            x={span.left - pad}
            y={span.top - pad}
            width={span.right - span.left + 2 * pad}
            height={span.bottom - span.top + 2 * pad}
            rx={2}
            fill={colour}
            fillOpacity={opacity}
            stroke={colour}
            strokeWidth={1.5}
            pointerEvents='none'
        />
    )

    // A reading's velocity in words, struck where set aside, named where one bar stands for all.
    const velocityWords = (note: AlignedNote, named: boolean) => {
        const words = `${named ? '' : 'velocity '}${String(note.velocity)}${named ? ` in ${nameFor(note.source || 'unknown')}` : ''}`
            + (note === measuredFrom ? '' : ` (${signedSteps(stepsOf(note))})`)
        return velocityStateOf(note) === 'set aside' ? struck(words) : words
    }

    if (layer === 'halo') return merged ? null : (
        <rect
            data-halo={reference['xml:id']}
            x={braceAt - BRACE - HALO}
            y={span.top - ENDS - HALO}
            width={span.right - braceAt + BRACE + 2 * HALO}
            height={span.bottom - span.top + 2 * (ENDS + HALO)}
            fill='white'
            fillOpacity={0.85}
            pointerEvents='none'
        />
    )

    if (layer === 'figures') {
        // After the bars and brackets: level with each reading's bar, or in a row after one bar.
        const differing = notes.filter(note => stepsOf(note) !== 0)
        if (differing.length === 0) return null
        const start = span.right + (runs.length > 0 ? 0 : FIGURE_GAP)
        const written = differing.map(note => signedSteps(stepsOf(note)))
        const lefts = written.map((_, i) => merged
            ? start + written.slice(0, i).reduce((sum, text) => sum + text.length * figureSize * 0.6 + FIGURE_GAP, 0)
            : start)
        return (
            <g data-figures-of={reference['xml:id']} pointerEvents='none'>
                {differing.map((note, i) => {
                    const source = note.source || 'unknown'
                    const at = drawn.indexOf(note)
                    return (
                        <text
                            key={rowId(note)}
                            data-figure={note['xml:id']}
                            data-source={source}
                            x={lefts[i]}
                            y={at < 0 ? middle : (topOf(at) + bottomOf(at)) / 2}
                            fontSize={figureSize}
                            dominantBaseline='central'
                            fill={colorFor(source)}
                            opacity={significance(stepsOf(note))}
                            // Cleared of the bars and lines it crosses, as the white of a stack is.
                            stroke='white'
                            strokeWidth={2.5}
                            strokeLinejoin='round'
                            paintOrder='stroke'
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                        >
                            {written[i]}
                        </text>
                    )
                })}
            </g>
        )
    }

    return (
        <g
            data-evidence={evidence || undefined}
            data-note={reference['xml:id']}
            data-differs={difference.differs || undefined}
            data-merged={merged || undefined}
            data-followed={followed || undefined}
            data-selected={selected || undefined}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
        >
            {followed && band(FOLLOWED_COLOUR, 0.35)}
            {selected && band(SELECTED, 0.2)}
            {drawn.map((note, i) => {
                const duration = soundedSeconds(note)
                const onset = onsetSeconds(note)
                const source = note.source || 'unknown'
                const state = stateOf(note)

                // Grey is a fill alone, a shade darker while hovered.
                const color = vivid ? colorFor(source) : merged && hovered ? AGREED_EDGE : AGREED
                // The symbol of the roll the reading performs, linked where clicks scope no choice.
                const symbol = onClick ? undefined : note.symbol
                const apart = note === reference
                    ? ''
                    : `onset ${signedMs(onset - refOnset)}, length ${signedMs(duration - refLength)}`
                const who = merged
                    ? `${notes.map(row => nameFor(row.source || 'unknown')).join(' and ')}${notes.length > 1 ? alikeInVelocity ? ', alike' : ', alike in time' : ''}`
                    : nameFor(source)
                // The reading's timing, struck through where set aside; the reference, having
                // nothing else to strike, strikes its name.
                const timed = state === 'set aside'
                    ? apart ? [who, struck(apart)] : [struck(who)]
                    : [who, apart]
                // And how loud: the one bar for all says it of each reading, where they differ.
                const loud = merged && !alikeInVelocity
                    ? `velocity ${notes.map(row => velocityWords(row, true)).join(', ')}`
                    : velocityWords(merged ? measuredFrom : note, false)
                const said = [...timed, loud]
                const top = topOf(i)
                const height = heights[i] ?? 0

                const bar = (
                    <rect
                        data-source={merged ? undefined : source}
                        data-readings={merged ? notes.map(row => row.source || 'unknown').join(' ') : undefined}
                        data-id={note['xml:id']}
                        // The reading taken, by name, so that the one bar for all says which it was.
                        data-taken={state === 'taken' ? source : undefined}
                        data-set-aside={state === 'set aside' || undefined}
                        x={onset * stretchX}
                        y={top}
                        width={duration * stretchX}
                        height={height}
                        fill={color}
                        fillOpacity={0.75}
                        opacity={state === 'set aside' ? SET_ASIDE_OPACITY : undefined}
                        stroke={merged && evidence ? EVIDENCE_COLOUR : vivid ? 'black' : 'none'}
                        strokeWidth={merged && evidence ? 1.5 : 0.8}
                        strokeDasharray={vivid && state === 'open' && !hovered ? '1 1' : 'none'}
                        onClick={onClick && ((e) => onClick(e, [note['xml:id']], note.date))}
                    >
                        <title>
                            {said.filter(Boolean).join(', ')}
                            {symbol && `\n${symbol}`}
                        </title>
                    </rect>
                )

                // A soft bar is thin, so the one bar's row takes the click as well.
                const hit = merged && (
                    <rect
                        x={onset * stretchX}
                        y={row.top}
                        width={duration * stretchX}
                        height={row.height}
                        fill='transparent'
                        onClick={onClick && ((e) => onClick(e, [note['xml:id']], note.date))}
                    />
                )

                // Keyed by row: every reading of a note shares its `xml:id`.
                return (
                    <Fragment key={rowId(note)}>
                        {symbol
                            ? <a href={symbol} target='_blank' rel='noreferrer'>{hit}{bar}</a>
                            : <>{hit}{bar}</>}
                        {vivid && (
                            <path
                                data-ends
                                d={endsPath(onset * stretchX, (onset + duration) * stretchX, top, top + height)}
                                stroke='black'
                                strokeWidth={1.25}
                                opacity={state === 'set aside' ? SET_ASIDE_OPACITY : undefined}
                                pointerEvents='none'
                            />
                        )}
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
                    colour={vivid ? 'black' : AGREED_EDGE}
                />
            ))}

            {accidental && (
                <Accidental
                    id={reference['xml:id']}
                    alter={accidental.alter}
                    right={(merged ? span.left : braceAt - BRACE) - 3}
                    y={middle}
                    size={accidental.size}
                    fill={vivid ? 'black' : AGREED_EDGE}
                    fillOpacity={0.7}
                />
            )}

            {!merged && (
                <path
                    data-brace
                    d={bracePath(braceAt, span.top, span.bottom)}
                    stroke={evidence ? EVIDENCE_COLOUR : 'black'}
                    strokeWidth={hovered || evidence || followed ? 1.6 : 1}
                    strokeLinecap='round'
                    pointerEvents='none'
                    fill='none'
                />
            )}
        </g>
    )
}

interface ReadingsRollProps extends ReadingsPlotProps {
    readings: Readings
    /** By `xml:id`, the reading each note's velocity was taken from (see `takenVelocities`). */
    velocityTaken: ReadonlyMap<string, string | null>
    /** What the chain did with each recorded press (see `pressStates`). */
    pressStates: ReadonlyMap<string, PressState>
    /** The presses the choice being made covers, by `rowId`. */
    selectedPresses: ReadonlySet<string>
    /** Scopes a choice of the pedalling to the press. Absent in the viewer. */
    onPress?: (e: MouseEvent<Element>, pedal: AlignedPedal) => void
}

/** Behind each place where the readings differ, across the whole height of the plot. */
const PLACE = '#f3f4f6'

/** Behind the place the reader last went to. */
const PLACE_AT = '#e5e7eb'

/** How far a place's band reaches either side of what differs there, so a lone note is in it. */
const PLACE_BLEED = 6

/** Room past the last thing that sounds, for what is drawn beyond its end (brackets, bands). */
const TAIL = 10

/**
 * Every reading on one roll, in the recording's own time: a bar per reading of each note, each as
 * tall as it is loud, and each reading's pedalling in the lanes beneath.
 *
 * A click on a note scopes a choice to it, and on a press to the stretch the press is held over.
 * Each place where the readings differ in time has a band behind it, which the toolbar steps
 * through.
 */
export const ReadingsRoll = ({
    readings,
    velocityTaken,
    sources,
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
    pressStates,
    selectedPresses,
    onPress,
}: ReadingsRollProps) => {
    const stretchX = usePhysicalZoom()
    const editable = useEditable()

    // The scroller is measured for the vertical scale, and kept for stepping to a place.
    const scroller = useRef<HTMLDivElement | null>(null)
    const registerScroll = useScrollRegistration('choice-desk', 'physical')
    const joinScroll = useCallback((element: HTMLDivElement) => {
        scroller.current = element
        return registerScroll(element)
    }, [registerScroll])
    const [scrollContainerRef, containerHeight] = useHeightOf<HTMLDivElement>(600, joinScroll)

    // Far enough for the last thing that sounds, which may be a pedal held past every release.
    const lastRelease = readings.notes.reduce(
        (acc, note) => Math.max(acc, onsetSeconds(note) + soundedSeconds(note)),
        0,
    )
    const lastLift = readings.pedals.reduce(
        (acc, pedal) => Math.max(acc, pedalOnsetSeconds(pedal) + pedalHeldSeconds(pedal)),
        0,
    )
    const width = Math.max(lastRelease, lastLift) * stretchX + TAIL

    const lane = layChoices(
        choices.map(preference => ({
            preference,
            takes: preference.aspects,
            reach: reachOnRoll(preference.where, readings.notes, stretchX),
        })),
        width,
        nameFor,
        editable,
    )

    // The choices' lane and the pedal band come out of the height before the rows are laid out.
    const rollTop = lane.height
    const head = HEAD
    const rollHeight = Math.max(0, containerHeight - rollTop - PEDAL_GUTTER - PEDAL_AREA)

    const notation = useMemo(() => notationOf(readings.notes.map(pitchedOf)), [readings.notes])
    const rows = rowsOf({
        top: rollTop + head,
        room: rollHeight - head,
        reach: notation.reach,
        most: ROW_MOST,
    })
    const signSize = accidentalSize(rows.rowHeight)

    // Bar height by velocity, scaled over every reading together so one velocity is one height.
    const loudness = useMemo(
        () => scaleOf(readings.notes.filter(wasSounded).map(note => note.velocity)),
        [readings.notes],
    )
    const level = Math.min(LEVEL_MOST, Math.max(LEVEL_LEAST, rows.rowHeight * LEVEL_SHARE))
    const heightOf = (velocity: number) => level * tallness(loudness, 1, velocity)
    const figureSize = Math.min(11, Math.max(8, rows.rowHeight))
    const gutter = Math.max(PEDAL_LABEL_WIDTH, gutterOf(notation.signature))

    const differences = useMemo(
        () => timingDifferences(readings.notes, readings.pedals, sources, taken),
        [readings, sources, taken],
    )
    const { places } = differences

    // The place last gone to, by index; one past the end (after a choice) is no place.
    const [goneTo, setGoneTo] = useState<number>()
    const at = goneTo !== undefined && goneTo < places.length ? goneTo : undefined
    const step = (direction: -1 | 1) => {
        if (places.length === 0) return
        const next = at === undefined
            ? (direction > 0 ? 0 : places.length - 1)
            : (at + direction + places.length) % places.length
        const place = places[next]
        const element = scroller.current
        if (place && element) {
            const middle = (place.from + place.to) / 2 * stretchX
            element.scrollTo({ left: Math.max(0, middle - element.clientWidth / 2), behavior: 'smooth' })
        }
        setGoneTo(next)
    }
    useStepKeys(step)

    const groups = Object.entries(Object.groupBy(readings.notes, note => note['xml:id'])).flatMap(([xmlId, notes]) => {
        const difference = differences.notes.get(xmlId)
        // Narrows the type (`Object.groupBy` makes no empty group), and skips an unsounded note.
        if (!notes || notes.length === 0 || !difference) return []
        const written = writtenOf(notation, pitchedOf(difference.reference))
        const middle = yOf(rows, written.step)
        const alter = accidentalOf(written, notation.signature)
        const sorted = notes.toSorted((a, b) => order(a) - order(b))
        const merged = isMerged(notes, difference)
        return [{
            merged,
            drawn: (layer: StackLayer) => (
                <NoteReadings
                    key={`${layer}_${xmlId}`}
                    layer={layer}
                    merged={merged}
                    // A reading keeps its place within every note, so a take can be followed.
                    notes={sorted}
                    difference={difference}
                    stretchX={stretchX}
                    row={{ top: middle - rows.rowHeight / 2, height: rows.rowHeight }}
                    heightOf={heightOf}
                    figureSize={figureSize}
                    accidental={alter === null ? null : { alter, size: signSize }}
                    colorFor={colorFor}
                    nameFor={nameFor}
                    evidence={evidence.has(xmlId)}
                    followed={followed.has(xmlId)}
                    selected={selected.has(xmlId)}
                    taken={taken.get(xmlId)}
                    velocityTaken={velocityTaken.get(xmlId)}
                    onClick={onNote}
                />
            ),
        }]
    })

    const lanes = pedalLanes(readings.pedals, rollTop + rollHeight + PEDAL_GUTTER)

    const none = `No difference over ${String(AGREE_MS)} ms`

    return (
        <>
            <DeskToolbar>
                <ToolGroup label='Differences'>
                    <ToolbarButton
                        icon={<NavigateBefore fontSize='small' />}
                        label='Previous difference'
                        tooltip={places.length === 0 ? none : 'Previous difference ([)'}
                        disabled={places.length === 0}
                        onClick={() => step(-1)}
                    />
                    {/* Wide enough for `12 of 34`. */}
                    <ToolStatus width={52}>
                        {places.length === 0
                            ? ''
                            : at === undefined
                              ? `${String(places.length)} ${places.length === 1 ? 'place' : 'places'}`
                              : `${String(at + 1)} of ${String(places.length)}`}
                    </ToolStatus>
                    <ToolbarButton
                        icon={<NavigateNext fontSize='small' />}
                        label='Next difference'
                        tooltip={places.length === 0 ? none : 'Next difference (])'}
                        disabled={places.length === 0}
                        onClick={() => step(1)}
                    />
                </ToolGroup>
            </DeskToolbar>

            {/* The labels have a column of their own, so they stay put as the plot scrolls.
                Both halves share height and viewBox extent, so a label meets its line. */}
            <div style={{ position: 'relative', display: 'flex', alignItems: 'flex-start', width: '100%', height: '100%' }}>
                <svg
                    style={{ flex: '0 0 auto' }}
                    width={gutter}
                    height={containerHeight}
                    viewBox={`${-gutter} 0 ${gutter} ${containerHeight}`}
                >
                    <ChoiceLaneLabel height={lane.height} />
                    <PitchLabels rows={rows} signature={notation.signature} signatureY={Math.max(rollTop + 16, rows.first - 14)} left={-gutter} />
                    <PedalLaneLabels lanes={lanes} at={laneMiddle} />
                </svg>

                <div ref={scrollContainerRef} style={{ flex: 1, minWidth: 0, height: '100%', overflowX: 'scroll', overflowY: 'hidden', position: 'relative' }}>
                    {/* Not selectable: a shift-click would stretch a text selection. */}
                    <svg data-plot='roll' width={width} height={containerHeight} style={{ userSelect: 'none', display: 'block' }}>
                        {places.map((place, i) => (
                            <rect
                                key={`place_${String(place.from)}`}
                                data-place={i}
                                data-at={i === at || undefined}
                                x={place.from * stretchX - PLACE_BLEED}
                                y={rollTop}
                                width={(place.to - place.from) * stretchX + 2 * PLACE_BLEED}
                                height={containerHeight - rollTop}
                                fill={i === at ? PLACE_AT : PLACE}
                                pointerEvents='none'
                            />
                        ))}
                        <Octaves rows={rows} width={width} stroke='#e5e7eb' />
                        <Layered stacks={groups} />
                        <PedalLanes
                            pedals={readings.pedals}
                            lanes={lanes}
                            laneHeight={PEDAL_AREA / Math.max(1, lanes.length)}
                            sources={sources}
                            states={pressStates}
                            diverging={differences.pedals}
                            stretchX={stretchX}
                            width={width}
                            colorFor={colorFor}
                            nameFor={nameFor}
                            selected={selectedPresses}
                            onClick={onPress}
                        />
                    </svg>
                    <ChoiceLane {...lane} width={width} depth={containerHeight} colorFor={colorFor} nameFor={nameFor} />
                </div>

                <PlotLegend top={rollTop} left={gutter}>{legend}</PlotLegend>
            </div>
        </>
    )
}

/**
 * Where on the roll a choice reaches: from the first onset of the notes it covers to the last
 * release, or the whole of it for a choice of the whole piece.
 */
const reachOnRoll = (where: Preferred['where'], notes: readonly AlignedNote[], stretchX: number): Reach => {
    if (!where) return { kind: 'everything' }
    let covers: (note: AlignedNote) => boolean
    if ('noteIDs' in where) {
        const ids = new Set(where.noteIDs)
        covers = note => ids.has(note['xml:id'])
    }
    else covers = note => note.date >= where.from && note.date <= where.to
    const covered = notes.filter(covers)
    if (covered.length === 0) return { kind: 'nothing' }
    return {
        kind: 'stretch',
        left: Math.min(...covered.map(onsetSeconds)) * stretchX,
        right: Math.max(...covered.map(note => onsetSeconds(note) + soundedSeconds(note))) * stretchX,
    }
}
