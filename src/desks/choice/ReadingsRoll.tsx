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
import { gutterOf, notationOf, pitchedOf, rowOf, rowsOf, writtenOf, yOf } from "../pitch/rows"
import { accidentalSize } from "../pitch/smufl"
import { accidentalOf } from "../pitch/staff"

/**
 * The tallest a row is drawn: past it, a narrow piece would be a few fat rows. The bars of a note
 * the readings differ on reach past their row, so the row need only be as tall as the eye needs
 * to tell one from the next.
 */
const ROW_MOST = 24

/**
 * How tall a bar is at the recording's level, of its row, and at least and at most: louder, it is
 * taller, and softer, shorter, by `tallness`, as on the describe desk's roll.
 */
const LEVEL_SHARE = 0.85
const LEVEL_LEAST = 5
const LEVEL_MOST = 14

/** Steps of velocity at and past which a difference is written at full strength. */
const CLEAR_STEPS = 8

/** The faintest a difference is written: a step or two. */
const FAINTEST = 0.15

/**
 * How strongly a difference of velocity is written beside a bar: in proportion to how many steps
 * it is, from faint at a step to full at {@link CLEAR_STEPS} and past, so that the eye goes to the
 * differences that can be heard and a run of small ones still shows as a run.
 */
const significance = (steps: number): number => Math.min(1, Math.max(FAINTEST, Math.abs(steps) / CLEAR_STEPS))

/** A difference of velocity, as it is written: signed, in steps. */
const signedSteps = (steps: number): string => `${steps > 0 ? '+' : steps < 0 ? '−' : '±'}${Math.abs(steps)}`

/** From the bars to what is written after them. */
const FIGURE_GAP = 3

/** Above the rows, the room the key signature stands in beside them: just over the top row, wherever that is. */
const HEAD = 30

/**
 * Whether the readings of a note are drawn as one bar for all: within `AGREE_MS` of each other at
 * the onset and in the length, and from the same symbol of the roll — see `NoteReadings`.
 */
const isMerged = (notes: readonly AlignedNote[], difference: NoteDifference): boolean =>
    !difference.differs && new Set(notes.map(note => note.symbol)).size === 1

interface NoteReadingsProps {
    /** The note's rows, one per reading, in the order the readings are coloured. */
    notes: AlignedNote[]
    /** How its readings differ, and from which of them that is measured. */
    difference: NoteDifference
    /**
     * Whether its readings are drawn as one bar for all: alike in time and from one symbol of the
     * roll — see {@link isMerged}.
     */
    merged: boolean
    /**
     * What of the note to draw: the white its bars stand on, the bars and all that goes with them,
     * or the differences of velocity written after them. Drawn apart so that every stack's white
     * goes under every stack's marks, and the white of one does not hide the end of the bar or the
     * bracket of the one before it, and so that what is written is over every bar — see `Layered`.
     */
    layer: StackLayer
    stretchX: number
    /** The row the note stands on: where its upper edge is, and how tall it is. */
    row: { top: number; height: number }
    /** How tall a bar of this velocity is drawn, in pixels. */
    heightOf: (velocity: number) => number
    /** How large the differences of velocity are written. */
    figureSize: number
    /** By spelling, the accidental the note is written with and how large, where it departs from the key signature. */
    accidental: { alter: number; size: number } | null
    /** Scopes the choice to the note. Absent in the viewer, where a choice is not made. */
    onClick?: ReadingsPlotProps['onNote']
    colorFor: (source: string) => string
    nameFor: (source: string) => string
    /** One of the selected calls chose for this note — see `../evidence.ts`. */
    evidence: boolean
    /** The reader followed this note here from another desk — see `useFollowBack`. */
    followed: boolean
    /** The choice being made covers this note. */
    selected: boolean
    /**
     * The reading the chain took this note's timing from, `null` where it took none of them, and
     * undefined while the readings of it still stand side by side — see `takenNotes`.
     */
    taken: string | null | undefined
    /** The same of its velocity — see `takenVelocities`. */
    velocityTaken: string | null | undefined
}

/**
 * One score note as each reading plays it: one grey bar where they time it alike, and a bar per
 * reading, braced together, where they do not; each bar as tall as it is loud, and beside it, by
 * how many steps of velocity a reading strikes the note louder or softer than the others.
 *
 * Alike is within `AGREE_MS` at the onset and in the length, and from the same symbol of the roll:
 * takes of one roll agree on all but a handful of notes, and two bars and a brace for each of the
 * rest said four hundred times over that there was nothing to choose. The one bar stands for every
 * reading, in no reading's colour, so it does not read as one take with the others missing. In
 * the viewer it opens the symbol they share.
 *
 * The one bar for all is grey without an edge: it is the background the differences stand out
 * from. Where they differ, the bars are one under the other in the order the readings are
 * coloured, about the middle of the row and past its edges, cleared of what they stand over and
 * held by a black brace as tall as they are, a little clear of the earliest of them: those few
 * notes are what the roll is for. Each of those bars has a line at its onset and its release that
 * reaches past it into the gap to the next, so that the eye runs down the readings' onsets and
 * releases and sees which is first, and two that strike together meet in one line. Where the
 * note departs from the key signature, its accidental stands before the brace, or before the one
 * bar where there is none.
 *
 * Where they differ, every reading gets its bar in its colour, including one that agrees with
 * another to the millisecond: a reading drawn only where it differs looks like a take with holes in
 * it, and leaves the one the chain took undrawn wherever it was the one that agreed. So a reading's
 * colour on the roll means that it differs there. The readings of a note that agree in time but
 * not in the symbol that sounds it are braced as well, their bars grey, and in colour while hovered
 * or where the note was followed here.
 *
 * ## How loud
 *
 * A bar is as tall as its reading strikes the note loud, logarithmically, as on the describe desk's
 * roll (`tallness`); the one bar for all as the reading whose velocity was taken, or else the one
 * its timing is measured from. That shows a loud note from a soft one, not one step from the next,
 * and the takes of one roll mostly differ by a step or three. So where a reading strikes the note
 * at another velocity than that one, by how many steps is written after the bars, in the reading's
 * colour, and the fainter the fewer the steps — see {@link significance}: a difference worth hearing
 * stands out, and a take a little louder over a passage is a row of faint figures. Where they
 * differ in time as well, the figure stands level with its reading's bar.
 *
 * ## What was taken
 *
 * Once the chain has taken a reading's timing of the note, that bar is drawn solid and the others
 * stand in round brackets, and pale — see `SET_ASIDE_OPACITY` — those one under the other in one
 * pair about them all, and the brace clearing the bracket before the earliest of them; the
 * differences the tooltip states are counted from the one taken. One bar for all stands in
 * brackets where the chain took none of them.
 * Before then every bar in colour is edged in dashes until the note is hovered. Once it has taken
 * a reading's velocity, the differences are counted from that reading, so that each figure is of
 * a reading set aside, and says so without brackets: every figure would carry them, the whole
 * roll over once a velocity has been chosen for the piece. A tooltip strikes the velocity of a
 * reading set aside, as it does its timing.
 *
 * Where a selected call made its choice for this note, the brace is drawn in the evidence colour,
 * or the edge of the one bar where there is no brace. A note the choice being made covers stands on
 * a band in the selection's colour, and one followed here from another desk on an amber one.
 *
 * In the viewer a reading's bar is a link to the symbol of the roll that sounds it, opened beside
 * the reconstruction rather than in its place. In the editor a click scopes the choice instead.
 */
const NoteReadings = ({ notes, difference, merged, layer, stretchX, row, heightOf, figureSize, accidental, onClick, colorFor, nameFor, evidence, followed, selected, taken, velocityTaken }: NoteReadingsProps) => {
    const [hovered, setHovered] = useState(false)

    const { reference } = difference
    const refOnset = onsetSeconds(reference)
    const refLength = soundedSeconds(reference)
    // The reference stands for them all where they are alike: it is the one taken, where one is.
    const drawn = merged ? [reference] : notes
    const vivid = !merged && (difference.differs || hovered || followed)

    // What the other readings' velocities are counted from: the one taken, or else the reference
    // of the timing. The one bar for all is as tall as it.
    const measuredFrom = notes.find(note => velocityTaken && note.source === velocityTaken) ?? reference
    const stepsOf = (note: AlignedNote) => note.velocity - measuredFrom.velocity
    const velocityStateOf = (note: AlignedNote) =>
        velocityTaken === undefined ? 'open' : note.source === velocityTaken ? 'taken' : 'set aside'
    const alikeInVelocity = notes.every(note => note.velocity === measuredFrom.velocity)

    // Each bar as tall as it is loud, one under the other about the middle of the row.
    const middle = row.top + row.height / 2
    const heights = drawn.map(note => heightOf((merged ? measuredFrom : note).velocity))
    const whole = heights.reduce((sum, height) => sum + height, 0) + (drawn.length - 1) * READING_GAP
    const tops = heights.map((_, i) =>
        middle - whole / 2 + heights.slice(0, i).reduce((sum, height) => sum + height + READING_GAP, 0))
    const topOf = (i: number) => tops[i] ?? middle
    const bottomOf = (i: number) => topOf(i) + (heights[i] ?? 0)

    const stateOf = (note: AlignedNote) =>
        taken === undefined ? 'open' : note.source === taken ? 'taken' : 'set aside'

    // The bars set aside one under the other, each run in one pair of brackets: from the top of
    // its first bar to the foot of its last, before the earliest onset among them and after the
    // latest release.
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

    // Where each bar and each pair of brackets is drawn, as the loop below draws them, for a band
    // to cover them all and the brace to clear them.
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
    // The brace stands clear of the earliest onset of its bars, which is not always the reference's,
    // and of the bracket before it.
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

    // A reading's velocity in words, struck through where the chain set it aside, counted from the
    // one the others are: with its name where one bar stands for several.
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
        // After the bars and their brackets, level with the bar of the reading where each reading
        // has one, and one after the other where one bar stands for them all.
        const differing = notes.filter(note => stepsOf(note) !== 0)
        if (differing.length === 0) return null
        const start = span.right + (runs.length > 0 ? 0 : FIGURE_GAP)
        const written = differing.map(note => signedSteps(stepsOf(note)))
        // Where one bar stands for them all, each figure after the one before, as wide as it is
        // guessed to be; where each reading has its bar, every figure in one column.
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

                // Grey is a fill alone, a shade darker while hovered: an edge made every note the
                // readings agree on look like a box, and the roll a grid of them.
                const color = vivid ? colorFor(source) : merged && hovered ? AGREED_EDGE : AGREED
                // The symbol of the roll the reading performs, where its take names one, followed
                // by a click where a click scopes no choice: in the viewer.
                const symbol = onClick ? undefined : note.symbol
                const apart = note === reference
                    ? ''
                    : `onset ${signedMs(onset - refOnset)}, length ${signedMs(duration - refLength)}`
                // Who the bar is: one reading, or every reading of the note where it is one bar for
                // all, which are alike in time and may not be in velocity.
                const who = merged
                    ? `${notes.map(row => nameFor(row.source || 'unknown')).join(' and ')}${notes.length > 1 ? alikeInVelocity ? ', alike' : ', alike in time' : ''}`
                    : nameFor(source)
                // What the reading has of the note, struck through where the chain set it aside, as
                // its bar is: its name with it where it is the reference, and so has nothing else to
                // strike, as one is wherever the chain took none. The one taken is the one not struck.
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

                // Keyed by the row, not the note: every reading of a note shares its `xml:id`, so
                // the id alone is the same key once per reading.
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
    /** By `xml:id`, the reading the chain took the velocity of each note from — see `takenVelocities`. */
    velocityTaken: ReadonlyMap<string, string | null>
    /** What the chain did with each recorded press — see `pressStates`. */
    pressStates: ReadonlyMap<string, PressState>
    /** The presses the choice being made covers, by `rowId`. */
    selectedPresses: ReadonlySet<string>
    /** Scopes a choice of the pedalling to the press. Absent in the viewer. */
    onPress?: (e: MouseEvent<Element>, pedal: AlignedPedal) => void
    /** By their spelling, a row to each staff position, or key by key: see `../pitch/rows.ts`. */
    spelled?: boolean
}

/** Behind each place where the readings differ, across the whole height of the plot. */
const PLACE = '#f3f4f6'

/** Behind the place the reader last went to. */
const PLACE_AT = '#e5e7eb'

/** How far a place's band reaches either side of what differs there, so a lone note is in it. */
const PLACE_BLEED = 6

/**
 * Past the last thing that sounds, the room for what is drawn beyond its end — the bracket after a
 * bar set aside, a band about it — which the end of the roll cut through.
 */
const TAIL = 10

/**
 * Every reading on one roll, in the recording's own time: a bar per reading of each note, braced
 * together, each as tall as it is loud, and each reading's pedalling in the lanes beneath.
 *
 * The plot every choice is made on, of the velocity, the timing or the pedalling: a click on a
 * note scopes a choice to it, and a click on a press to the stretch of the score the press is held
 * over. The choices made are marked over the roll, each a handle on its call (`ChoiceLane`), and
 * the legend stands over its top left, under them.
 *
 * It was two plots, as the corrections desk has: the velocity on the score's time, a dot per
 * reading, and the timing on this roll. But the takes of one roll differ in time on a handful of
 * notes and in velocity on most, mostly by a step or three, so that the one plot was given over to
 * what could not be heard, and a note's velocity and timing were two plots apart. Here the height says
 * how loud, as on the describe desk's roll, and a figure by how much the readings differ — see
 * `NoteReadings`.
 *
 * ## What differs
 *
 * The roll is drawn to show where the readings differ rather than what each of them plays, since
 * the takes of one roll agree to the millisecond almost everywhere. A note every reading times
 * alike is one grey bar, and so is a press in the lanes beneath that every reading makes alike;
 * where they do not, each reading is drawn in its colour, the bars braced together, and their
 * tooltips say by how much a reading strikes or holds the note, or puts down and holds the pedal,
 * apart from the reference (`PedalLanes`). Each place where they differ in time has a faint band
 * behind it from top to bottom, and the toolbar goes from one to the next. A difference of
 * velocity is written beside the note instead, faint where it is small, since most notes have one.
 *
 * ## Down the roll
 *
 * The notes stand on the Desk's rows, as on the describe desk's roll (`../pitch/rows.ts`): by
 * their spelling, a row to each staff position from the lowest note to the highest, the name of
 * every C beside them and a line under it; or key by key. The rows share out what the window
 * leaves under the choices, down to the pedals.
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
    spelled = true,
}: ReadingsRollProps) => {
    const stretchX = usePhysicalZoom()
    const editable = useEditable()

    // This plot's vertical scale is whatever height the scroller ends up with, so it is measured,
    // and kept, too, for the toolbar to scroll to a place where the readings differ.
    const scroller = useRef<HTMLDivElement | null>(null)
    const registerScroll = useScrollRegistration('choice-desk', 'physical')
    const joinScroll = useCallback((element: HTMLDivElement) => {
        scroller.current = element
        return registerScroll(element)
    }, [registerScroll])
    const [scrollContainerRef, containerHeight] = useHeightOf<HTMLDivElement>(600, joinScroll)

    // Far enough for the last thing that sounds, which is not always a note: a pedal held over the
    // final chord ends after every release.
    const lastRelease = readings.notes.reduce(
        (acc, note) => Math.max(acc, onsetSeconds(note) + soundedSeconds(note)),
        0,
    )
    const lastLift = readings.pedals.reduce(
        (acc, pedal) => Math.max(acc, pedalOnsetSeconds(pedal) + pedalHeldSeconds(pedal)),
        0,
    )
    const width = Math.max(lastRelease, lastLift) * stretchX + TAIL

    // Every choice, over the stretch of the roll its notes span.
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

    // The lane of the choices and the band of the pedals come out of the height before the rows
    // are laid out, so they sit above and under the roll instead of across its outer octaves. The
    // legend stands over the roll.
    const rollTop = lane.height
    const head = HEAD
    const rollHeight = Math.max(0, containerHeight - rollTop - PEDAL_GUTTER - PEDAL_AREA)

    // Every reading of a note is written alike, as the score writes it: the key signature is read
    // off all of them, and the rows reach the lowest and the highest.
    const notation = useMemo(() => notationOf(readings.notes.map(pitchedOf)), [readings.notes])
    const rows = rowsOf({
        top: rollTop + head,
        room: rollHeight - head,
        spelled,
        reach: notation.reach,
        most: ROW_MOST,
    })
    const signSize = accidentalSize(rows.rowHeight)

    // How tall a bar is, by its velocity, about the level of the whole recording, every reading
    // of it taken together, so that a bar is as tall in one reading as in another at one velocity.
    const loudness = useMemo(
        () => scaleOf(readings.notes.filter(wasSounded).map(note => note.velocity)),
        [readings.notes],
    )
    const level = Math.min(LEVEL_MOST, Math.max(LEVEL_LEAST, rows.rowHeight * LEVEL_SHARE))
    const heightOf = (velocity: number) => level * tallness(loudness, 1, velocity)
    const figureSize = Math.min(11, Math.max(8, rows.rowHeight))
    const gutter = Math.max(PEDAL_LABEL_WIDTH, gutterOf(spelled, notation.signature))

    const differences = useMemo(
        () => timingDifferences(readings.notes, readings.pedals, sources, taken),
        [readings, sources, taken],
    )
    const { places } = differences

    // The place last gone to, by its index; one past the end, as after a choice has made places
    // fewer, is no place.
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

    const groups = Object.entries(Object.groupBy(readings.notes, note => note['xml:id'])).flatMap(([xmlId, notes]) => {
        const difference = differences.notes.get(xmlId)
        // `Object.groupBy` makes no empty group, so this is for its type; and a note no reading
        // sounds has nowhere to be drawn.
        if (!notes || notes.length === 0 || !difference) return []
        const written = writtenOf(notation, pitchedOf(difference.reference))
        const middle = yOf(rows, rowOf(rows, written))
        const alter = spelled ? accidentalOf(written, notation.signature) : null
        const sorted = notes.toSorted((a, b) => order(a) - order(b))
        const merged = isMerged(notes, difference)
        return [{
            merged,
            drawn: (layer: StackLayer) => (
                <NoteReadings
                    key={`${layer}_${xmlId}`}
                    layer={layer}
                    merged={merged}
                    // A reading keeps its place within every note, so the eye can follow one take
                    // along a line of the roll.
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

    const differingNotes = [...differences.notes.values()].filter(difference => difference.differs).length
    const inWhat = [
        ...(differingNotes > 0 ? [`${String(differingNotes)} ${differingNotes === 1 ? 'note' : 'notes'}`] : []),
        ...([...differences.pedals.values()].some(spans => spans.length > 0) ? ['the pedalling'] : []),
    ].join(' and ')
    const where = places.length === 0
        ? `The readings strike, hold and pedal everything within ${String(AGREE_MS)} ms of each other`
        : `${String(places.length)} ${places.length === 1 ? 'place' : 'places'} where the readings differ`
            + ` by more than ${String(AGREE_MS)} ms, in ${inWhat}`

    return (
        <>
            <DeskToolbar>
                <ToolGroup label='Differences'>
                    <ToolbarButton
                        icon={<NavigateBefore fontSize='small' />}
                        label='Previous difference'
                        tooltip={places.length === 0 ? where : 'Go to the place before where the readings differ'}
                        disabled={places.length === 0}
                        onClick={() => step(-1)}
                    />
                    {/* Wide enough for `12 of 34`. */}
                    <ToolStatus width={52}>
                        {places.length === 0
                            ? 'none'
                            : at === undefined
                              ? `${String(places.length)} ${places.length === 1 ? 'place' : 'places'}`
                              : `${String(at + 1)} of ${String(places.length)}`}
                    </ToolStatus>
                    <ToolbarButton
                        icon={<NavigateNext fontSize='small' />}
                        label='Next difference'
                        tooltip={places.length === 0 ? where : `${where}. Go to the next`}
                        disabled={places.length === 0}
                        onClick={() => step(1)}
                    />
                </ToolGroup>
            </DeskToolbar>

            {/* The lane names have a column of their own beside the scroller, so `sustain` still
                says which rail it belongs to after the plot has been scrolled past the opening
                bars, and the name of each C its row. Both halves are `containerHeight` tall with the same viewBox extent, so one
                pixel is one unit in both and a name meets its own line. */}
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
                    {/* Not selectable: a shift-click reaches the choice to a note, and the browser
                        took the same click to stretch a text selection over every figure between,
                        painting them in a blue that reads as the evidence colour. */}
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
                        {/* The notes the readings differ on last, so their bars stand over the grey
                            of their neighbours'. */}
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
