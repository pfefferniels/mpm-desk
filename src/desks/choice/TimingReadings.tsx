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
    stretchY: number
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
 * One score note as each reading times it: a bar per reading, braced together.
 *
 * Every reading gets its bar, including one that agrees with another to the millisecond: a
 * reading drawn only where it differs looks like a take with holes in it, and leaves the one the
 * chain took undrawn wherever it was the one that agreed.
 *
 * But only a note whose readings differ is drawn in their colours. Where they strike and hold it
 * within `AGREE_MS` of each other its bars are grey, since there is nothing to choose between,
 * and a reading's colour on the roll means that it differs there. Takes of one roll agree on all
 * but a handful of notes, and drawn alike those few were lost among the rest. A note is in colour
 * too while it is hovered, to tell its readings apart, and where it was followed here.
 *
 * Where and how long, and nothing of how loud: the velocity plot beside it says that, on a scale
 * of its own, where a shade of the bar could only hint at it.
 *
 * Once the chain has taken a reading's timing of the note, that bar is drawn solid and the others
 * are struck through, and pale — see `SET_ASIDE_OPACITY` — and the differences the tooltip states
 * are counted from the one taken. Before then every bar is dashed until the note is hovered.
 *
 * Where a selected call made its choice for this note, the brace is drawn in the evidence colour.
 * A note the choice being made covers stands on a band in the selection's colour, and one followed
 * here from another desk on an amber one.
 *
 * In the viewer a reading's bar is a link to the symbol of the roll that sounds it, opened beside
 * the reconstruction rather than in its place. In the editor a click scopes the choice instead.
 */
const NoteReadings = ({ notes, difference, stretchX, stretchY, onClick, colorFor, nameFor, evidence, followed, selected, taken }: NoteReadingsProps) => {
    const [hovered, setHovered] = useState(false)

    const { reference } = difference
    const refOnset = onsetSeconds(reference)
    const refLength = soundedSeconds(reference)
    const refPitch = reference["midi.pitch"]
    const vivid = difference.differs || hovered || followed

    // Where each reading's bar is drawn, as the loop below draws it, for a band to cover them all.
    const placed = notes.map((note, i) => {
        const yOffset = i - (notes.length / 2) + 0.5
        const top = (100 - note["midi.pitch"] + yOffset) * stretchY - (stretchY - 0.4) / 2
        const onset = onsetSeconds(note)
        return { left: onset * stretchX, right: (onset + soundedSeconds(note)) * stretchX, top, bottom: top + stretchY * 0.5 }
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
            data-followed={followed || undefined}
            data-selected={selected || undefined}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
        >
            {followed && band(FOLLOWED_COLOUR, 0.35)}
            {selected && band(SELECTED, 0.2)}
            {notes.map((note, i) => {
                const duration = soundedSeconds(note)
                const onset = onsetSeconds(note)
                const yOffset = i - (notes.length / 2) + 0.5
                const source = note.source || 'unknown'
                const state = taken === undefined ? 'open' : note.source === taken ? 'taken' : 'set aside'

                const y = (100 - note["midi.pitch"] + yOffset) * stretchY

                const color = vivid ? colorFor(source) : AGREED
                // The symbol of the roll the reading performs, where its take names one, followed
                // by a click where a click scopes no choice: in the viewer.
                const symbol = onClick ? undefined : note.symbol
                const apart = note === reference
                    ? ''
                    : `onset ${signedMs(onset - refOnset)}, length ${signedMs(duration - refLength)}`
                // What the reading has of the note, struck through where the chain set it aside, as
                // its bar is: its name with it where it is the reference, and so has nothing else to
                // strike, as one is wherever the chain took none. The one taken is the one not struck.
                const said = state === 'set aside'
                    ? apart ? [nameFor(source), struck(apart)] : [struck(nameFor(source))]
                    : [nameFor(source), apart]
                const top = y - (stretchY - 0.4) / 2
                const height = stretchY * 0.5

                const bar = (
                    <rect
                        data-source={source}
                        data-id={note['xml:id']}
                        data-taken={state === 'taken' || undefined}
                        data-set-aside={state === 'set aside' || undefined}
                        x={onset * stretchX}
                        y={top}
                        width={duration * stretchX}
                        height={height}
                        fill={color}
                        fillOpacity={0.75}
                        opacity={state === 'set aside' ? SET_ASIDE_OPACITY : undefined}
                        stroke={vivid ? 'black' : AGREED_EDGE}
                        strokeWidth={0.8}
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

            <path
                d={
                    makeCurlyBrace(
                        refOnset * stretchX,
                        (100 - refPitch - 1.5) * stretchY,
                        refOnset * stretchX,
                        (100 - refPitch + 1.5) * stretchY,
                        5,
                        0.55
                    )}
                stroke={evidence ? EVIDENCE_COLOUR : vivid ? 'black' : AGREED_EDGE}
                strokeWidth={hovered || evidence || followed ? 2 : 1.2}
                fill='none'
            />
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
 * the takes of one roll agree to the millisecond almost everywhere. Notes and pedal lines are grey
 * where every reading has them alike, and in the readings' colours where they do not; lanes over
 * the roll say by how much a reading strikes or holds a note apart from the reference, which on
 * the roll itself is a fraction of a pixel. Each place where something differs has a faint band
 * behind it from top to bottom, and the toolbar goes from one to the next.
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
}: TimingReadingsProps) => {
    const stretchX = usePhysicalZoom()
    const [containerHeight, setContainerHeight] = useState(600)
    // The lanes of the differences and the band of the pedals come out of the height before the
    // keys are scaled, so they sit above and under the roll instead of across its outer octaves.
    const rollTop = DIFFERENCE_AREA
    const rollHeight = Math.max(0, containerHeight - DIFFERENCE_AREA - PEDAL_GUTTER - PEDAL_AREA)
    const stretchY = rollHeight / 100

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
        return notes && notes.length > 0 && difference && (
            <NoteReadings
                key={`group_${xmlId}`}
                // A reading keeps its place within every note, so the eye can follow one take
                // along a line of the roll.
                notes={notes.toSorted((a, b) => order(a) - order(b))}
                difference={difference}
                stretchX={stretchX}
                stretchY={stretchY}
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
                bars. Both halves are `containerHeight` tall with the same viewBox extent, so one
                pixel is one unit in both and a name meets its own line. */}
            <div style={{ display: 'flex', alignItems: 'flex-start', width: '80vw', height: PLOT_HEIGHT }}>
                <svg
                    style={{ flex: '0 0 auto' }}
                    width={PEDAL_LABEL_WIDTH}
                    height={containerHeight}
                    viewBox={`${-PEDAL_LABEL_WIDTH} 0 ${PEDAL_LABEL_WIDTH} ${containerHeight}`}
                >
                    <DifferenceLaneLabels />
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
                        <DifferenceLanes
                            differences={differences.notes}
                            stretchX={stretchX}
                            width={width}
                            colorFor={colorFor}
                            nameFor={nameFor}
                            onClick={onNote}
                        />
                        <g transform={`translate(0 ${String(rollTop)})`}>
                            {groups}
                        </g>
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
