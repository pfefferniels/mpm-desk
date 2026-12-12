import { NavigateBefore, NavigateNext } from "@mui/icons-material"
import { Fragment, useCallback, useMemo, useRef, useState, type MouseEvent } from "react"
import { rowId, type AlignedNote, type AlignedPedal } from "../../fitting/alignment"
import { onsetSeconds, pedalHeldSeconds, pedalOnsetSeconds, soundedSeconds } from "../noteTiming"
import { usePhysicalZoom } from "../../hooks/ZoomProvider"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { PedalLanes } from "./PedalLanes"
import { PedalLaneLabels } from "../PedalBand"
import { PEDAL_AREA, PEDAL_GUTTER, PEDAL_LABEL_WIDTH, pedalLanes } from "../pedalGeometry"
import { EVIDENCE_COLOUR } from "../evidence"
import { SELECTED } from "../corrections/PressLine"
import { DeskToolbar } from "../../components/DeskToolbar"
import { ToolGroup } from "../../components/toolbar/ToolGroup"
import { ToolbarButton } from "../../components/toolbar/ToolbarButton"
import { ToolStatus } from "../../components/toolbar/ToolStatus"
import { useEditable } from "../../hooks/Editing"
import type { Preferred, PressState, Readings } from "./readings"
import { AGREE_MS, timingDifferences, type NoteDifference } from "./differences"
import { ChoiceLane, ChoiceLaneLabel } from "./ChoiceLane"
import { layChoices, type Reach } from "./choiceLane"
import { PlotLegend } from "./ReadingsLegend"
import { useHeightOf } from "./measure"
import { AGREED, AGREED_EDGE, FOLLOWED_COLOUR, SET_ASIDE_OPACITY, struck, type ReadingsPlotProps } from "./plot"
import { Brackets } from "./Brackets"
import { bracketsReach, runsOf } from "./brackets"
import { Accidental, Octaves } from "../pitch/marks"
import { PitchLabels } from "../pitch/PitchGutter"
import { gutterOf, notationOf, pitchedOf, rowOf, rowsOf, writtenOf, yOf } from "../pitch/rows"
import { accidentalSize } from "../pitch/smufl"
import { accidentalOf } from "../pitch/staff"

// Cf. https://gist.github.com/alexhornbake/6005176
// returns <path> attribute @d.
// a curly brace between x1,y1 and x2,y2, w pixels wide
// and q factor, .5 is normal, higher q = more expressive bracket
const makeCurlyBrace = (x1: number, y1: number, x2: number, y2: number, w: number, q: number = 0.5) => {
    //Calculate unit vector
    let dx = x1 - x2;
    let dy = y1 - y2;
    const len = Math.sqrt(dx * dx + dy * dy);
    dx = dx / len;
    dy = dy / len;

    //Calculate Control Points of path,
    const qx1 = x1 + q * w * dy;
    const qy1 = y1 - q * w * dx;
    const qx2 = (x1 - .25 * len * dx) + (1 - q) * w * dy;
    const qy2 = (y1 - .25 * len * dy) - (1 - q) * w * dx;
    const tx1 = (x1 - .5 * len * dx) + w * dy;
    const ty1 = (y1 - .5 * len * dy) - w * dx;
    const qx3 = x2 + q * w * dy;
    const qy3 = y2 - q * w * dx;
    const qx4 = (x1 - .75 * len * dx) + (1 - q) * w * dy;
    const qy4 = (y1 - .75 * len * dy) - (1 - q) * w * dx;

    return ("M " + x1 + " " + y1 +
        " Q " + qx1 + " " + qy1 + " " + qx2 + " " + qy2 +
        " T " + tx1 + " " + ty1 +
        " M " + x2 + " " + y2 +
        " Q " + qx3 + " " + qy3 + " " + qx4 + " " + qy4 +
        " T " + tx1 + " " + ty1);
}

/**
 * The tallest a row is drawn: past it, a narrow piece would be a few fat rows. The bars of a note
 * the readings differ on reach past their row, so the row need only be as tall as the eye needs
 * to tell one from the next.
 */
const ROW_MOST = 24

/** How tall the one bar of a note every reading times alike is, of its row: thin, as it is the background. */
const AGREED_SHARE = 0.4
const AGREED_MOST = 6

/** How tall the bar of each reading of a note they differ on is, of the row, and at least and at most. */
const READING_SHARE = 0.85
const READING_LEAST = 5
const READING_MOST = 14

/** What parts the bar of one reading of a note from the next. */
const READING_GAP = 2

/** How far the brace that holds the readings of a note together reaches out to its left. */
const BRACE = 9

/** Between the brace and the earliest onset of the bars it holds. */
const BRACE_GAP = 4

/**
 * How far the line at either end of a reading's bar reaches above and below it, where the readings
 * differ: past the gap to the next bar, so that the eye can run down from one reading's onset or
 * release to the next and see which comes first, and two that strike together meet in one line.
 */
const ENDS = 3

/** Around the bars of a note the readings differ on, cleared of what they stand over. */
const HALO = 2

/** Above the rows, the room the key signature stands in beside them: just over the top row, wherever that is. */
const HEAD = 30

const signedMs = (seconds: number): string => {
    const ms = Math.round(seconds * 1000)
    return `${ms > 0 ? '+' : ms < 0 ? '−' : '±'}${Math.abs(ms)} ms`
}

interface NoteReadingsProps {
    /** The note's rows, one per reading, in the order the readings are coloured. */
    notes: AlignedNote[]
    /** How its readings differ, and from which of them that is measured. */
    difference: NoteDifference
    stretchX: number
    /** The row the note stands on: where its upper edge is, and how tall it is. */
    row: { top: number; height: number }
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
}

/**
 * One score note as each reading times it: one grey bar where they time it alike, and a bar per
 * reading, braced together, where they do not.
 *
 * Alike is within `AGREE_MS` at the onset and in the length, and from the same symbol of the roll:
 * takes of one roll agree on all but a handful of notes, and two bars and a brace for each of the
 * rest said four hundred times over that there was nothing to choose. The one bar stands for every
 * reading, in no reading's colour, so it does not read as one take with the others missing. In
 * the viewer it opens the symbol they share.
 *
 * The one bar for all is thin, a line through the middle of the note's row, and grey without an
 * edge: it is the background the differences stand out from. Where they differ, the bars are tall,
 * one under the other in the order the readings are coloured, about the middle of the row and past
 * its edges, cleared of what they stand over and held by a black brace as tall as they are, a
 * little clear of the earliest of them: those few notes are what the roll is for. Each of those
 * bars has a line at its onset and its release that reaches past it into the gap to the next, so
 * that the eye runs down the readings' onsets and releases and sees which is first, and two that
 * strike together meet in one line. The one bar still takes a click anywhere on its row. Where the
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
 * Where and how long, and nothing of how loud: the velocity plot beside it says that, on a scale
 * of its own, where a shade of the bar could only hint at it.
 *
 * Once the chain has taken a reading's timing of the note, that bar is drawn solid and the others
 * stand in round brackets, and pale — see `SET_ASIDE_OPACITY` — those one under the other in one
 * pair about them all, and the brace clearing the bracket before the earliest of them; the
 * differences the tooltip states are counted from the one taken. One bar for all stands in
 * brackets where the chain took none of them.
 * Before then every bar in colour is edged in dashes until the note is hovered.
 *
 * Where a selected call made its choice for this note, the brace is drawn in the evidence colour,
 * or the edge of the one bar where there is no brace. A note the choice being made covers stands on
 * a band in the selection's colour, and one followed here from another desk on an amber one.
 *
 * In the viewer a reading's bar is a link to the symbol of the roll that sounds it, opened beside
 * the reconstruction rather than in its place. In the editor a click scopes the choice instead.
 */
const NoteReadings = ({ notes, difference, stretchX, row, accidental, onClick, colorFor, nameFor, evidence, followed, selected, taken }: NoteReadingsProps) => {
    const [hovered, setHovered] = useState(false)

    const { reference } = difference
    const refOnset = onsetSeconds(reference)
    const refLength = soundedSeconds(reference)
    const merged = !difference.differs && new Set(notes.map(note => note.symbol)).size === 1
    // The reference stands for them all where they are alike: it is the one taken, where one is.
    const drawn = merged ? [reference] : notes
    const vivid = !merged && (difference.differs || hovered || followed)

    // The one bar for all is thin, in the middle of its row; the bars of a note the readings
    // differ on are tall, one under the other about the middle of the row, past its edges.
    const middle = row.top + row.height / 2
    const height = merged
        ? Math.min(AGREED_MOST, Math.max(2, row.height * AGREED_SHARE))
        : Math.min(READING_MOST, Math.max(READING_LEAST, row.height * READING_SHARE))
    const whole = drawn.length * height + (drawn.length - 1) * READING_GAP
    const topOf = (i: number) => middle - whole / 2 + i * (height + READING_GAP)

    const stateOf = (note: AlignedNote) =>
        taken === undefined ? 'open' : note.source === taken ? 'taken' : 'set aside'

    // The bars set aside one under the other, each run in one pair of brackets: from the top of
    // its first bar to the foot of its last, before the earliest onset among them and after the
    // latest release.
    const runs = runsOf(drawn.map((note, i) => ({ note, i })), ({ note }) => stateOf(note) === 'set aside')
        .map(run => {
            const top = topOf(run[0]!.i)
            const bottom = topOf(run[run.length - 1]!.i) + height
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
            const top = topOf(i)
            const onset = onsetSeconds(note)
            return { left: onset * stretchX, right: (onset + soundedSeconds(note)) * stretchX, top, bottom: top + height }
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
            {!merged && (
                <rect
                    data-halo
                    x={braceAt - BRACE - HALO}
                    y={span.top - ENDS - HALO}
                    width={span.right - braceAt + BRACE + 2 * HALO}
                    height={span.bottom - span.top + 2 * (ENDS + HALO)}
                    fill='white'
                    fillOpacity={0.85}
                    pointerEvents='none'
                />
            )}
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
                // Who the bar is: one reading, or every reading of the note where it is one bar for all.
                const who = merged
                    ? `${notes.map(row => nameFor(row.source || 'unknown')).join(' and ')}${notes.length > 1 ? ', alike' : ''}`
                    : nameFor(source)
                // What the reading has of the note, struck through where the chain set it aside, as
                // its bar is: its name with it where it is the reference, and so has nothing else to
                // strike, as one is wherever the chain took none. The one taken is the one not struck.
                const said = state === 'set aside'
                    ? apart ? [who, struck(apart)] : [struck(who)]
                    : [who, apart]
                const top = topOf(i)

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

                // The one bar is thin, so its row takes the click as well.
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
                                d={[onset, onset + duration]
                                    .map(at => `M ${at * stretchX} ${top - ENDS} V ${top + height + ENDS}`)
                                    .join(' ')}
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
                    d={makeCurlyBrace(braceAt, span.top, braceAt, span.bottom, BRACE, 0.55)}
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

interface TimingReadingsProps extends ReadingsPlotProps {
    readings: Readings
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
 * Every reading's timing on one roll, in the recording's own time: a bar per reading of each note,
 * braced together, and each reading's pedalling in the lanes beneath.
 *
 * The plot a choice of the timing is made on, and one of the pedalling: a click on a note scopes a
 * choice to it, and a click on a press to the stretch of the score the press is held over. The
 * choices made of either are marked over the roll, each a handle on its call (`ChoiceLane`), and
 * the legend stands over its top left, under them.
 *
 * ## What differs
 *
 * The roll is drawn to show where the readings differ rather than what each of them plays, since
 * the takes of one roll agree to the millisecond almost everywhere. A note every reading times
 * alike is one thin grey bar, and a pedal line is grey where every reading pedals alike; where
 * they do not, each reading is drawn in its colour, a note's bars tall and braced together, and
 * their tooltips say by how much a reading strikes or holds the note apart from the reference.
 * Each place where something differs has a faint band behind it from top to bottom, and the
 * toolbar goes from one to the next.
 *
 * ## Down the roll
 *
 * The notes stand on the Desk's rows, as on the describe desk's roll (`../pitch/rows.ts`): by
 * their spelling, a row to each staff position from the lowest note to the highest, the name of
 * every C beside them and a line under it; or key by key. The rows share out what the window
 * leaves under the choices, down to the pedals.
 */
export const TimingReadings = ({
    readings,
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
}: TimingReadingsProps) => {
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

    // The choices of the timing and the pedalling, over the stretch of the roll their notes span.
    const lane = layChoices(
        choices.flatMap(preference => {
            const takes = preference.aspects.filter(aspect => aspect !== 'velocity')
            return takes.length === 0 ? [] : [{ preference, takes, reach: reachOnRoll(preference.where, readings.notes, stretchX) }]
        }),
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
        return [{
            differs: difference.differs,
            drawn: (
                <NoteReadings
                    key={`group_${xmlId}`}
                    // A reading keeps its place within every note, so the eye can follow one take
                    // along a line of the roll.
                    notes={notes.toSorted((a, b) => order(a) - order(b))}
                    difference={difference}
                    stretchX={stretchX}
                    row={{ top: middle - rows.rowHeight / 2, height: rows.rowHeight }}
                    accidental={alter === null ? null : { alter, size: signSize }}
                    colorFor={colorFor}
                    nameFor={nameFor}
                    evidence={evidence.has(xmlId)}
                    followed={followed.has(xmlId)}
                    selected={selected.has(xmlId)}
                    taken={taken.get(xmlId)}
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
                    <PedalLaneLabels lanes={lanes} />
                </svg>

                <div ref={scrollContainerRef} style={{ flex: 1, minWidth: 0, height: '100%', overflowX: 'scroll', overflowY: 'hidden', position: 'relative' }}>
                    {/* Not selectable: a shift-click reaches the choice to a note, and the browser
                        took the same click to stretch a text selection over every figure between,
                        painting them in a blue that reads as the evidence colour. */}
                    <svg data-plot='timing' width={width} height={containerHeight} style={{ userSelect: 'none', display: 'block' }}>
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
                        <g>{groups.filter(group => !group.differs).map(group => group.drawn)}</g>
                        <g>{groups.filter(group => group.differs).map(group => group.drawn)}</g>
                        <PedalLanes
                            pedals={readings.pedals}
                            lanes={lanes}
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
