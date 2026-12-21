import { type JSX, type MouseEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useScrollRegistration } from "../../hooks/useScrollRegistration";
import { usePiano } from "../../performance/piano";
import { useNotes } from "../../hooks/NotesProvider";
import { asMIDI } from "../../utils/utils";
import { Scope, ScopedTransformerViewProps } from "../TransformerViewProps";
import { InsertMetricalAccentuation } from "../../fitting/transformers/accentuation/InsertMetricalAccentuation";
import { MergeMetricalAccentuations } from "../../fitting/transformers/accentuation/MergeMetricalAccentuations";
import { accentuationTuplesOf, DEFAULT_PATTERN_LENGTH, getDefinition, performedInstructions, Instruction } from "../../fitting/instructions/index";
import { Alignment, AlignedNote } from "../../fitting/alignment";
import { bars as barsOf } from "../../fitting/timeSignature";
import { PULSES_PER_WHOLE } from "../../fitting/ppq";
import { Residual } from "../../fitting/residual";
import { Box } from "@mui/material";
import { DynamicsCircle } from "../dynamics/DynamicsCircle";
import { DynamicsSegment } from "../dynamics/DynamicsDesk";
import { evidenceDates } from "../dynamics/segments";
import { Pattern } from "./Pattern";
import { Add, Delete, Merge } from "@mui/icons-material";
import { AccentuationDialog } from "./AccentuationDialog";
import { NameDialog } from "./NameDialog";
import { Preview } from "./Preview";
import { useSymbolicZoom } from "../../hooks/ZoomProvider";
import { useCallSelection } from "../../hooks/CallSelection";
import { useCallMenu } from "../../components/CallMenu";
import { useEditable } from "../../hooks/Editing";
import { svgPoint } from "../../utils/svgPoint";
import { afterClick, fittable, isPending, type Candidate, type Cell } from "./candidate";
import { DeskToolbar } from "../../components/DeskToolbar";
import { ToolGroup } from "../../components/toolbar/ToolGroup";
import { ToolbarButton } from "../../components/toolbar/ToolbarButton";
import { v4 } from "uuid";

/**
 * One `<accentuation>` of a pattern, as the def states it: espressivo's positional
 * `AccentuationTuple` (`[beat, value, transition.from, transition.to]`) with names.
 *
 * All four are numbers: the def fills absent transition ends while it parses.
 */
export interface Accentuation {
    beat: number
    value: number
    transitionFrom: number
    transitionTo: number
}

type Pattern = (Instruction<'accentuationPattern'> & { length: number, children: Accentuation[] })

const extractDynamicsSegments = (msm: Alignment, part: Scope, residual: Residual) => {
    const segments: DynamicsSegment[] = []
    msm.in(part).chords().forEach((notes, date) => {
        if (!notes.length) return

        for (const note of notes) {
            // Recorded velocity minus rendered. `undefined` means the MPM cannot render the note,
            // so it gets no dot, as the fit skips it; zero is a real reading on the centre line.
            const velocity = residual.of(note)?.velocity
            if (velocity === undefined) continue

            if (segments.findIndex(s => s.date.start === date && s.velocity === velocity) !== -1) continue
            segments.push({
                date: {
                    start: date,
                    end: date
                },
                velocity,
                active: false
            })
        }
    })

    return segments
}

/**
 * Where metrical accentuation patterns are fitted to what the dynamics curves leave over.
 *
 * Each dot is a chord's residual velocity: recorded minus rendered, with this desk's own
 * dimension held out. Selecting a pattern marks the beats it sampled.
 */
export const AccentuationDesk = ({ part, msm, mpm, residual, addTransformer }: ScopedTransformerViewProps<InsertMetricalAccentuation | MergeMetricalAccentuations>) => {
    const { activeElements, activeEvidence, setActiveElement } = useCallSelection();
    const { forElement } = useCallMenu();
    const editable = useEditable()
    const { play, stop } = usePiano()
    const { slice } = useNotes()

    const scrollContainerRef = useScrollRegistration('accentuation-desk', 'symbolic');

    const [datePlayed, setDatePlayed] = useState<number>()
    const [selectedPatterns, setSelectedPatterns] = useState<Pattern[]>([])

    // creating a new metrical accentuation
    const [candidate, setCandidate] = useState<Candidate>()
    /** The date under the pointer, tracked only while a candidate awaits its second click. */
    const [cursor, setCursor] = useState<number>()

    const [scaleTolerance, setScaleTolerance] = useState(0)
    const stretchX = useSymbolicZoom()

    const [nameDialogOpen, setNameDialogOpen] = useState(false)
    const [insertDialogOpen, setInsertDialogOpen] = useState(false)

    const stretchY = 10
    const margin = 20

    const getScreenY = (velocity: number) => {
        return (1 - velocity) * stretchY + 100
    }

    const segments = useMemo(
        // Nothing to segment, or draw, without a residual.
        () => (residual ? extractDynamicsSegments(msm, part, residual) : []),
        [msm, part, residual],
    )

    /**
     * The bars the score is written in, as the metre states them. A cell fitted here is meant to
     * be one bar: espressivo numbers a pattern's beats from the bar line it falls in.
     */
    const bars = useMemo(
        () => barsOf(msm.timeSignatures, msm.end, PULSES_PER_WHOLE).map(bar => bar.date),
        [msm],
    )

    const pending = isPending(candidate)
    const cell = candidate !== undefined && fittable(candidate) ? candidate : undefined

    const clearCandidate = useCallback(() => {
        setCandidate(undefined)
        setCursor(undefined)
    }, [])

    // Escape drops the candidate wherever the focus is, but not while a dialog stands.
    const dialogOpen = insertDialogOpen || nameDialogOpen
    useEffect(() => {
        if (!candidate || dialogOpen) return

        const cancelOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') clearCandidate()
        }
        document.addEventListener('keydown', cancelOnEscape)
        return () => document.removeEventListener('keydown', cancelOnEscape)
    }, [candidate, dialogOpen, clearCandidate])

    const patterns = useMemo(() => performedInstructions(mpm, 'accentuationPattern', part)
        .map(i => {
            const def = getDefinition(mpm, 'accentuationPatternDef', i.accentuationPatternDefName)
            if (!def) return null

            // As the renderer reads the def: MPM's length where none is stated, and each
            // transition's absent ends filled in from the value.
            return {
                length: def.length ?? DEFAULT_PATTERN_LENGTH,
                children: accentuationTuplesOf(def).map(([beat, value, transitionFrom, transitionTo]) => ({
                    beat, value, transitionFrom, transitionTo
                })),
                ...i
            }
        })
        .filter((i): i is Pattern => i !== null),
        [mpm, part])

    // `needsChoice` keeps the desk shut until a residual exists. Below the hooks, so that the
    // hooks called stay the same.
    if (!residual) return null

    const handleInsert = (cell: Cell, newScaleTolerance: number) => {
        addTransformer(new InsertMetricalAccentuation({
            ...cell,
            scaleTolerance: newScaleTolerance,
            scope: part,
        }))
        setScaleTolerance(newScaleTolerance)
        clearCandidate()
        setInsertDialogOpen(false)
    }

    const handleMerge = (name: string) => {
        addTransformer(new MergeMetricalAccentuations({
            // `@name.ref` is required on an `<accentuationPattern>`, so every pattern names a def.
            names: selectedPatterns.map(c => c.accentuationPatternDefName),
            into: name,
            scope: part
        }))
        setSelectedPatterns([])
    }

    const handlePlay = (from: number, to?: number) => {
        let notes =
            slice(from, to).map(n => {
                // Without its `milliseconds.*`, `asMIDI` plays a note at its score date.
                const partial: Partial<AlignedNote> = { ...n }
                delete partial['milliseconds.date']
                delete partial['milliseconds.date.end']
                // An unmeasurable residual sounds at the baseline 40; the drawing skips it.
                partial.velocity = 40 + (residual.of(n)?.velocity ?? 0)
                return partial as Omit<AlignedNote, 'milliseconds.date' | 'milliseconds.date.end'>
            })

        if (typeof part === 'number') notes = notes.filter(n => n.part - 1 === part)
        const midi = asMIDI(notes)

        if (midi) {
            stop()
            play(midi, (e) => {
                if (e.type === 'meta' && e.subtype === 'text') {
                    setDatePlayed(+e.text)
                }
            })
        }
    }

    /**
     * The date a gesture at `svgX` means: the nearest date the plot draws a dot on, so a click
     * anywhere in a dot's column lands on it.
     */
    const nearestDate = (svgX: number) => {
        if (!segments.length) return undefined
        const target = svgX / stretchX
        return segments.reduce(
            (best, s) => Math.abs(s.date.start - target) < Math.abs(best - target) ? s.date.start : best,
            segments[0].date.start,
        )
    }

    const dateUnder = (event: MouseEvent<SVGSVGElement>) => {
        const point = svgPoint(event.currentTarget, event.clientX, event.clientY)
        return point === null ? undefined : nearestDate(point.x)
    }

    const handleMouseMove = (event: MouseEvent<SVGSVGElement>) => {
        if (!pending) return
        const date = dateUnder(event)
        if (date === undefined || date === cursor) return
        setCursor(date)
    }

    const handleClick = (event: MouseEvent<SVGSVGElement>) => {
        if (!editable) return
        const date = dateUnder(event)
        if (date === undefined) return

        const { shiftKey } = event
        setCursor(date)
        setCandidate(prev => afterClick(prev, date, shiftKey, () => `pattern-${v4().slice(0, 8)}`))
    }

    const marked = evidenceDates(msm.in(part).notes(), activeEvidence)

    const circles: JSX.Element[] = segments.map((segment, i) => {
        return (
            <DynamicsCircle
                key={`velocity_segment_${segment.date}_${i}`}
                segment={segment}
                datePlayed={datePlayed}
                stretchX={stretchX}
                screenY={getScreenY}
                handlePlay={handlePlay}
                evidence={marked.has(segment.date.start)}
            />
        )
    })

    const width = msm.end * stretchX
    const height = 300

    return (
        <div ref={scrollContainerRef} style={{ height: '400', overflow: 'scroll' }}>
            {/* [knowledge] Sticky on the caption itself: `DeskToolbar` portals into the app bar,
                so a wrapper around both would lay out only the caption. */}
            <Box sx={{ m: 1, position: 'sticky', left: 0 }}>
                {part !== 'global' && `Part ${part + 1}`}
            </Box>
            {editable && <DeskToolbar>
                {/* [knowledge] Merge is `disabled` below two patterns: a merge of none commits
                    `names: []`. */}
                <ToolGroup>
                    <ToolbarButton
                        primary
                        icon={<Add fontSize='small' />}
                        label='Insert'
                        tooltip={!candidate
                            ? 'Click the plot to start a range'
                            : pending
                                ? 'Click again to close the range'
                                : cell
                                    ? ''
                                    : 'Shift-click to give the range a length'}
                        disabled={!cell}
                        onClick={() => setInsertDialogOpen(true)}
                    >
                        Insert
                    </ToolbarButton>
                    <ToolbarButton
                        icon={<Delete fontSize='small' />}
                        label='Clear Candidate'
                        tooltip={candidate ? 'Clear Candidate (Esc)' : 'No candidate to clear'}
                        disabled={!candidate}
                        onClick={clearCandidate}
                    >
                        Clear Candidate
                    </ToolbarButton>
                    <ToolbarButton
                        icon={<Merge fontSize='small' />}
                        label='Merge'
                        tooltip={selectedPatterns.length < 2
                            ? 'Shift-click two or more patterns first'
                            : ''}
                        disabled={selectedPatterns.length < 2}
                        onClick={() => setNameDialogOpen(true)}
                    >
                        Merge
                    </ToolbarButton>
                </ToolGroup>
            </DeskToolbar>}

            {/* The gesture lives on the surface, answered by the nearest date, so the pointer
                keeps reporting while it crosses a dot. */}
            <svg
                className='accentuationPlot'
                width={width + margin}
                height={height + margin}
                viewBox={
                    [
                        -margin,
                        -margin,
                        width + margin,
                        height + margin
                    ].join(' ')
                }
                style={{ cursor: pending ? 'crosshair' : undefined }}
                onMouseMove={handleMouseMove}
                onMouseLeave={() => setCursor(undefined)}
                onClick={handleClick}
            >
                {/* The surface a gesture in the gaps lands on; the root `<svg>`'s background is
                    not reliably hit. */}
                <rect
                    className='pickSurface'
                    x={-margin}
                    y={-margin}
                    width={width + margin}
                    height={height + margin}
                    fill='transparent'
                />

                <g className='barLines' pointerEvents='none'>
                    {bars.map(tick => (
                        <line
                            key={`bar_${tick}`}
                            x1={tick * stretchX}
                            x2={tick * stretchX}
                            y1={-margin}
                            y2={height}
                            stroke='#e5e7eb'
                            strokeWidth={1}
                        />
                    ))}
                </g>

                <line
                    x1={0}
                    x2={width}
                    y1={getScreenY(0)}
                    y2={getScreenY(0)}
                    stroke='black'
                    strokeWidth={1}
                />

                {patterns.map((pattern) => {
                    return (
                        <g key={`cell_${pattern.id}`} onContextMenu={forElement(pattern.id)}>
                            <Pattern
                                pattern={pattern}
                                stretchX={stretchX}
                                stretchY={stretchY}
                                getScreenY={getScreenY}
                                signature={msm.timeSignatureAt(pattern.date)}
                                onClick={(e) => {
                                    // Must not reach the plot, which would start a candidate.
                                    e.stopPropagation()
                                    if (e.shiftKey && editable) {
                                        if (selectedPatterns.includes(pattern)) {
                                            setSelectedPatterns(selectedPatterns.filter(p => p !== pattern))
                                        }
                                        else {
                                            setSelectedPatterns([...selectedPatterns, pattern])
                                        }
                                    }
                                    else if (pattern.id !== undefined) {
                                        // `@xml:id` is optional on an instruction.
                                        setActiveElement(pattern.id)
                                    }
                                }}
                                selected={selectedPatterns.includes(pattern) || (pattern.id !== undefined && activeElements.includes(pattern.id))}
                            />
                        </g>
                    )
                })}

                {circles}

                {candidate && (
                    <Preview
                        candidate={candidate}
                        cursor={cursor}
                        height={height}
                        segments={segments}
                        stretchX={stretchX}
                        getScreenY={getScreenY}
                        onClick={(e) => {
                            if (e.shiftKey && e.altKey) {
                                e.stopPropagation()
                                clearCandidate()
                            }
                        }}
                    />
                )}
            </svg>

            {cell && (
                <AccentuationDialog
                    open={insertDialogOpen}
                    onClose={() => setInsertDialogOpen(false)}
                    cell={cell}
                    scaleTolerance={scaleTolerance}
                    onDone={handleInsert}
                />
            )}

            {
                nameDialogOpen && (
                    <NameDialog
                        open={nameDialogOpen}
                        onClose={() => setNameDialogOpen(false)}
                        onDone={handleMerge}
                    />
                )
            }
        </div >
    )
}
