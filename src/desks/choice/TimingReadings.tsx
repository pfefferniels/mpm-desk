import { Fragment, useCallback, useState, type MouseEvent } from "react"
import { rowId, type AlignedNote, type AlignedPedal } from "../../fitting/alignment"
import { onsetSeconds, pedalHeldSeconds, pedalOnsetSeconds, soundedSeconds } from "../noteTiming"
import { usePhysicalZoom } from "../../hooks/ZoomProvider"
import { useScrollRegistration } from "../../hooks/useScrollRegistration"
import { PedalLanes } from "./PedalLanes"
import { PedalLaneLabels } from "../PedalBand"
import { PEDAL_AREA, PEDAL_GUTTER, PEDAL_LABEL_WIDTH, pedalLanes } from "../pedalGeometry"
import { EVIDENCE_COLOUR } from "../evidence"
import { SELECTED } from "../corrections/PressLine"
import type { PressState, Readings } from "./readings"
import { FOLLOWED_COLOUR, PLOT_HEIGHT, type ReadingsPlotProps } from "./plot"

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
 * Where and how long, and nothing of how loud: the velocity plot beside it says that, on a scale
 * of its own, where a shade of the bar could only hint at it.
 *
 * Once the chain has taken a reading's timing of the note, that bar is drawn solid and the others
 * are set back, dashed and faint, and the differences the tooltip states are counted from the one
 * taken. The note is then at full strength however little its readings differ, since the bar taken
 * is what the performance plays and must not fade with them. Before then every bar is dashed until
 * the note is hovered, and a note whose readings agree within a few milliseconds is faint.
 *
 * Where a selected call made its choice for this note, the brace is drawn in the evidence colour
 * and the group is shown at full strength. A note the choice being made covers stands on a band
 * in the selection's colour, and one followed here from another desk on an amber one.
 *
 * In the viewer a reading's bar is a link to the symbol of the roll that sounds it, opened beside
 * the reconstruction rather than in its place. In the editor a click scopes the choice instead.
 */
const NoteReadings = ({ notes, stretchX, stretchY, onClick, colorFor, nameFor, evidence, followed, selected, taken }: NoteReadingsProps) => {
    const [hovered, setHovered] = useState(false)

    const reference = notes.find(note => taken && note.source === taken) ?? notes[0]
    if (!reference) return null
    const refOnset = onsetSeconds(reference)
    const refLength = soundedSeconds(reference)
    const refPitch = reference["midi.pitch"]

    // How far apart the readings strike and release the note, in milliseconds.
    const variationScore = notes.reduce((acc, note) => {
        const onsetDiff = Math.abs(onsetSeconds(note) - refOnset)
        const lengthDiff = Math.abs(soundedSeconds(note) - refLength)
        return acc + (onsetDiff + lengthDiff) * 1000
    }, 0)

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
            data-followed={followed || undefined}
            data-selected={selected || undefined}
            opacity={hovered || evidence || followed || selected || taken !== undefined ? 1 : (variationScore / (notes.length * 4) || 1)}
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

                const color = colorFor(source)
                // The symbol of the roll the reading performs, where its take names one, followed
                // by a click where a click scopes no choice: in the viewer.
                const symbol = onClick ? undefined : note.symbol
                const apart = note === reference
                    ? ''
                    : `, onset ${signedMs(onset - refOnset)}, length ${signedMs(duration - refLength)}`

                const bar = (
                    <rect
                        data-source={source}
                        data-id={note['xml:id']}
                        data-taken={state === 'taken' || undefined}
                        x={onset * stretchX}
                        y={y - (stretchY - 0.4) / 2}
                        width={duration * stretchX}
                        height={stretchY * 0.5}
                        fill={color}
                        fillOpacity={0.75}
                        opacity={state === 'set aside' ? 0.35 : undefined}
                        stroke='black'
                        strokeWidth={0.8}
                        strokeDasharray={state === 'taken' || (state === 'open' && hovered) ? 'none' : '1 1'}
                        onClick={onClick && ((e) => onClick(e, [note['xml:id']], note.date))}
                    >
                        <title>
                            {`${nameFor(source)}${apart}${state === 'open' ? '' : `, ${state}`}`}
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
                stroke={evidence ? EVIDENCE_COLOUR : 'black'}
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

/**
 * Every reading's timing on one roll, in the recording's own time: a bar per reading of each note,
 * braced together, and each reading's pedalling in the lanes beneath.
 *
 * The plot a choice of the timing is made on, and one of the pedalling: a click on a note scopes a
 * choice to it, and a click on a press to the stretch of the score the press is held over.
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
    // The band comes out of the height before the keys are scaled, so the lanes sit under the
    // roll instead of across its bottom octave, which is where a fixed y put them.
    const rollHeight = Math.max(0, containerHeight - PEDAL_GUTTER - PEDAL_AREA)
    const stretchY = rollHeight / 100

    // This plot's vertical scale is whatever height the container ends up with, so the node is
    // measured on the way past — the scroll registration is the one moment it is in hand.
    const registerScroll = useScrollRegistration('choice-desk', 'physical')
    const scrollContainerRef = useCallback((element: HTMLDivElement | null) => {
        if (element) setContainerHeight(element.clientHeight)
        return registerScroll(element)
    }, [registerScroll])

    const groups = Object.entries(Object.groupBy(readings.notes, note => note['xml:id'])).map(([xmlId, notes]) =>
        // `Object.groupBy` makes no empty group, so this is for its type.
        notes && notes.length > 0 && (
            <NoteReadings
                key={`group_${xmlId}`}
                // A reading keeps its place within every note, so the eye can follow one take
                // along a line of the roll.
                notes={notes.toSorted((a, b) => order(a) - order(b))}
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
        ))

    const lanes = pedalLanes(readings.pedals, rollHeight + PEDAL_GUTTER)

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

    return (
        // The lane names have a column of their own beside the scroller, so `sustain` still says
        // which rail it belongs to after the plot has been scrolled past the opening bars. Both
        // halves are `containerHeight` tall with the same viewBox extent, so one pixel is one unit
        // in both and a name meets its own line.
        <div style={{ display: 'flex', alignItems: 'flex-start', width: '80vw', height: PLOT_HEIGHT }}>
            <svg
                style={{ flex: '0 0 auto' }}
                width={PEDAL_LABEL_WIDTH}
                height={containerHeight}
                viewBox={`${-PEDAL_LABEL_WIDTH} 0 ${PEDAL_LABEL_WIDTH} ${containerHeight}`}
            >
                <PedalLaneLabels lanes={lanes} />
            </svg>

            <div ref={scrollContainerRef} style={{ flex: 1, minWidth: 0, height: '100%', overflowX: 'scroll', overflowY: 'hidden', position: 'relative' }}>
                {/* Not selectable: a shift-click reaches the choice to a note, and the browser
                    took the same click to stretch a text selection over every figure between,
                    painting them in a blue that reads as the evidence colour. */}
                <svg data-plot='timing' width={width} height={containerHeight} style={{ userSelect: 'none' }}>
                    {groups}
                    <PedalLanes
                        pedals={readings.pedals}
                        lanes={lanes}
                        sources={sources}
                        states={pressStates}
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
    )
}
