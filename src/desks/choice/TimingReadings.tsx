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
import type { PressState, Readings } from "./readings"
import { AGREE_MS, timingDifferences, type NoteDifference } from "./differences"
import { DIFFERENCE_AREA, DifferenceLaneLabels, DifferenceLanes } from "./DifferenceLanes"
import { AGREED, AGREED_EDGE, FOLLOWED_COLOUR, PLOT_HEIGHT, SET_ASIDE_OPACITY, struck, type ReadingsPlotProps } from "./plot"
import { Strike } from "./Strike"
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

/** What parts the readings of one note from those of a note on the next row. */
const ROW_GAP = 1.5

/** How far the brace that holds the readings of a note together reaches before its onset. */
const BRACE = 5

/** What parts the bar of one reading of a note from the next. */
const READING_GAP = 1

/** The tallest a reading's share of a row is drawn: past it, a narrow piece would be a few fat bars. */
const READING_MOST = 7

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
 * The bars share the note's row, one under the other in the order the readings are coloured, so
 * that the readings of a note never stand on the row of another; one bar for all fills the row.
 * Where the note departs from the key signature, its accidental stands before the brace, or before
 * the one bar where there is none.
 *
 * Where they differ, every reading gets its bar in its colour, including one that agrees with
 * another to the millisecond: a reading drawn only where it differs looks like a take with holes in
 * it, and leaves the one the chain took undrawn wherever it was the one that agreed. So a reading's
 * colour on the roll means that it differs there. The readings of a note that agree in time but
 * not in the symbol that sounds it are braced as well, in grey, and in colour while hovered or where
 * the note was followed here.
 *
 * Where and how long, and nothing of how loud: the velocity plot beside it says that, on a scale
 * of its own, where a shade of the bar could only hint at it.
 *
 * Once the chain has taken a reading's timing of the note, that bar is drawn solid and the others
 * are struck through, and pale — see `SET_ASIDE_OPACITY` — and the differences the tooltip states
 * are counted from the one taken. One bar for all is solid once any of them is taken, and struck
 * through where the chain took none of them. Before then every bar is dashed until the note is
 * hovered.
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

    // Each bar has its share of the row, and stands in the middle of it.
    const slot = (row.height - ROW_GAP) / drawn.length
    const height = Math.max(1, slot - READING_GAP)
    const topOf = (i: number) => row.top + ROW_GAP / 2 + i * slot + (slot - height) / 2

    // Where each bar is drawn, as the loop below draws it, for a band to cover them all.
    const placed = drawn.map((note, i) => {
        const top = topOf(i)
        const onset = onsetSeconds(note)
        return { left: onset * stretchX, right: (onset + soundedSeconds(note)) * stretchX, top, bottom: top + height }
    })
    const pad = 3
    const band = (colour: string, opacity: number) => (
        <rect
            x={Math.min(...placed.map(bar => bar.left)) - pad}
            y={Math.min(...placed.map(bar => bar.top)) - pad}
            width={Math.max(...placed.map(bar => bar.right)) - Math.min(...placed.map(bar => bar.left)) + 2 * pad}
            height={Math.max(...placed.map(bar => bar.bottom)) - Math.min(...placed.map(bar => bar.top)) + 2 * pad}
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
            {followed && band(FOLLOWED_COLOUR, 0.35)}
            {selected && band(SELECTED, 0.2)}
            {drawn.map((note, i) => {
                const duration = soundedSeconds(note)
                const onset = onsetSeconds(note)
                const source = note.source || 'unknown'
                const state = taken === undefined ? 'open' : note.source === taken ? 'taken' : 'set aside'

                const color = vivid ? colorFor(source) : AGREED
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
                        stroke={merged && evidence ? EVIDENCE_COLOUR : vivid ? 'black' : AGREED_EDGE}
                        strokeWidth={merged && (evidence || hovered) ? 1.5 : 0.8}
                        strokeDasharray={state === 'open' && !hovered ? '1 1' : 'none'}
                        onClick={onClick && ((e) => onClick(e, [note['xml:id']], note.date))}
                    >
                        <title>
                            {said.filter(Boolean).join(', ')}
                            {symbol && `\n${symbol}`}
                        </title>
                    </rect>
                )

                // Keyed by the row, not the note: every reading of a note shares its `xml:id`, so
                // the id alone is the same key once per reading.
                return (
                    <Fragment key={rowId(note)}>
                        {symbol
                            ? <a href={symbol} target='_blank' rel='noreferrer'>{bar}</a>
                            : bar}
                        {state === 'set aside' && (
                            <Strike
                                from={onset * stretchX}
                                to={(onset + duration) * stretchX}
                                y={top + height / 2}
                                colour={vivid ? 'black' : AGREED_EDGE}
                            />
                        )}
                    </Fragment>
                )
            })}

            {accidental && (
                <Accidental
                    id={reference['xml:id']}
                    alter={accidental.alter}
                    right={refOnset * stretchX - (merged ? 0 : BRACE) - 3}
                    y={row.top + row.height / 2}
                    size={accidental.size}
                    fill={vivid ? 'black' : AGREED_EDGE}
                    fillOpacity={0.7}
                />
            )}

            {!merged && (
                <path
                    d={
                        makeCurlyBrace(
                            refOnset * stretchX,
                            row.top,
                            refOnset * stretchX,
                            row.top + row.height,
                            BRACE,
                            0.55
                        )}
                    stroke={evidence ? EVIDENCE_COLOUR : vivid ? 'black' : AGREED_EDGE}
                    strokeWidth={hovered || evidence || followed ? 2 : 1.2}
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
 * Every reading's timing on one roll, in the recording's own time: a bar per reading of each note,
 * braced together, and each reading's pedalling in the lanes beneath.
 *
 * The plot a choice of the timing is made on, and one of the pedalling: a click on a note scopes a
 * choice to it, and a click on a press to the stretch of the score the press is held over.
 *
 * ## What differs
 *
 * The roll is drawn to show where the readings differ rather than what each of them plays, since
 * the takes of one roll agree to the millisecond almost everywhere. A note every reading times
 * alike is one grey bar, and a pedal line is grey where every reading pedals alike; where they do
 * not, each reading is drawn in its colour, a note's bars braced together. Lanes over the roll
 * say by how much a reading strikes or holds a note apart from the reference, which on the roll
 * itself is a fraction of a pixel. Each place where something differs has a faint band
 * behind it from top to bottom, and the toolbar goes from one to the next.
 *
 * ## Down the roll
 *
 * The notes stand on the Desk's rows, as on the describe desk's roll (`../pitch/rows.ts`): by
 * their spelling, a row to each staff position from the lowest note to the highest, the name of
 * every C beside them and a line under it; or key by key. A row is shared out among the readings of
 * its note where they differ, and filled by the one bar where they do not, so it is as tall as the
 * readings need and no taller.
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
    pressStates,
    selectedPresses,
    onPress,
    spelled = true,
}: TimingReadingsProps) => {
    const stretchX = usePhysicalZoom()
    const [containerHeight, setContainerHeight] = useState(600)
    // The lanes of the differences and the band of the pedals come out of the height before the
    // rows are laid out, so they sit above and under the roll instead of across its outer octaves.
    const rollTop = DIFFERENCE_AREA
    const rollHeight = Math.max(0, containerHeight - DIFFERENCE_AREA - PEDAL_GUTTER - PEDAL_AREA)

    // Every reading of a note is written alike, as the score writes it: the key signature is read
    // off all of them, and the rows reach the lowest and the highest.
    const notation = useMemo(() => notationOf(readings.notes.map(pitchedOf)), [readings.notes])
    const rows = rowsOf({
        top: rollTop + HEAD,
        room: rollHeight - HEAD,
        spelled,
        reach: notation.reach,
        most: ROW_GAP + READING_MOST * Math.max(1, sources.length),
    })
    const signSize = accidentalSize(rows.rowHeight)
    const gutter = Math.max(PEDAL_LABEL_WIDTH, gutterOf(spelled, notation.signature))

    // This plot's vertical scale is whatever height the container ends up with, so the node is
    // measured on the way past — the scroll registration is the one moment it is in hand. It is
    // kept, too, for the toolbar to scroll to a place where the readings differ.
    const scroller = useRef<HTMLDivElement | null>(null)
    const registerScroll = useScrollRegistration('choice-desk', 'physical')
    const scrollContainerRef = useCallback((element: HTMLDivElement | null) => {
        if (element) setContainerHeight(element.clientHeight)
        scroller.current = element
        return registerScroll(element)
    }, [registerScroll])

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

    const groups = Object.entries(Object.groupBy(readings.notes, note => note['xml:id'])).map(([xmlId, notes]) => {
        const difference = differences.notes.get(xmlId)
        // `Object.groupBy` makes no empty group, so this is for its type; and a note no reading
        // sounds has nowhere to be drawn.
        if (!notes || notes.length === 0 || !difference) return null
        const written = writtenOf(notation, pitchedOf(difference.reference))
        const middle = yOf(rows, rowOf(rows, written))
        const alter = spelled ? accidentalOf(written, notation.signature) : null
        return (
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
        )
    })

    const lanes = pedalLanes(readings.pedals, rollTop + rollHeight + PEDAL_GUTTER)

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
    const width = Math.max(lastRelease, lastLift) * stretchX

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
            <div style={{ display: 'flex', alignItems: 'flex-start', width: '80vw', height: PLOT_HEIGHT }}>
                <svg
                    style={{ flex: '0 0 auto' }}
                    width={gutter}
                    height={containerHeight}
                    viewBox={`${-gutter} 0 ${gutter} ${containerHeight}`}
                >
                    <DifferenceLaneLabels />
                    <PitchLabels rows={rows} signature={notation.signature} signatureY={Math.max(rollTop + 16, rows.first - 14)} left={-gutter} />
                    <PedalLaneLabels lanes={lanes} />
                </svg>

                <div ref={scrollContainerRef} style={{ flex: 1, minWidth: 0, height: '100%', overflowX: 'scroll', overflowY: 'hidden', position: 'relative' }}>
                    {/* Not selectable: a shift-click reaches the choice to a note, and the browser
                        took the same click to stretch a text selection over every figure between,
                        painting them in a blue that reads as the evidence colour. */}
                    <svg data-plot='timing' width={width} height={containerHeight} style={{ userSelect: 'none' }}>
                        {places.map((place, i) => (
                            <rect
                                key={`place_${String(place.from)}`}
                                data-place={i}
                                data-at={i === at || undefined}
                                x={place.from * stretchX - PLACE_BLEED}
                                y={0}
                                width={(place.to - place.from) * stretchX + 2 * PLACE_BLEED}
                                height={containerHeight}
                                fill={i === at ? PLACE_AT : PLACE}
                                pointerEvents='none'
                            />
                        ))}
                        <Octaves rows={rows} width={width} stroke='#e5e7eb' />
                        <DifferenceLanes
                            differences={differences.notes}
                            stretchX={stretchX}
                            width={width}
                            colorFor={colorFor}
                            nameFor={nameFor}
                            onClick={onNote}
                        />
                        <g>{groups}</g>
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
                </div>
            </div>
        </>
    )
}
