import { type JSX, useEffect, useMemo, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useScrollRegistration } from "../../hooks/useScrollRegistration";
import { usePiano } from "../../performance/piano";
import { useNotes } from "../../hooks/NotesProvider";
import { asMIDI } from "../../utils/utils";
import { ScopedTransformerViewProps } from "../TransformerViewProps";
import { DynamicsWithEndDate, InsertDynamics } from "../../fitting/transformers/dynamics/InsertDynamics";
import { AlignedNote } from "../../fitting/alignment";
import { performedInstructions } from "../../fitting/instructions/index";
import { Box, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { CurveSegment } from "./CurveSegment";
import { DynamicsCircle } from "./DynamicsCircle";
import { VerticalScale } from "./VerticalScale";
import { evidenceDates, extractDynamicsSegments } from "./segments";
import { useSymbolicZoom } from "../../hooks/ZoomProvider";
import { useCallSelection } from "../../hooks/CallSelection";
import { useCallMenu } from "../../components/CallMenu";
import { useEditable } from "../../hooks/Editing";
import { DeskToolbar } from "../../components/DeskToolbar";
import { ToolGroup } from "../../components/toolbar/ToolGroup";
import { ToolbarButton } from "../../components/toolbar/ToolbarButton";
import { Clear } from "@mui/icons-material";
import { COMMITTED_GHOST, DeltaGhost } from "../corrections/DeltaGhost";
import { useCorrectionDeltas } from "../corrections/useCorrectionDeltas";
import { svgPoint, svgUnitsPerPixel } from "../../utils/svgPoint";
import { velocityAxis } from "../velocityAxis";
import { clamp } from "../../fitting/utils";
import { anchorsOf, nearestAnchor, type DynamicsAnchor } from "./anchors";
import {
    DEFAULT_GUIDE_GRID,
    GUIDE_GRIDS,
    gridDates,
    gridLabel,
    gridTicks,
    snapGuide,
    type GuideGrid,
} from "./guideGrid";

export type { DynamicsSegment } from "./segments";

/** How far from an anchor, in screen pixels, a press still catches it. */
const SNAP_REACH = 20;

/** Below this, in screen pixels, the grid reads as a grey wash; snapping goes on regardless. */
const MIN_GRID_SPACING = 4;

/**
 * Where dynamics curves are drawn over what the recording played.
 *
 * A velocity corrected by hand is marked by a grey ghost at the value the roll scan read. A
 * guide is an anchor the curve passes through at a grid date, whether or not a note sounds
 * there. Selecting a curve marks the dots it was fitted over.
 */
export const DynamicsDesk = ({ part, msm, mpm, addTransformer }: ScopedTransformerViewProps<
    InsertDynamics
>) => {
    const { activeElements, activeEvidence, setActiveElement } = useCallSelection();
    const { forElement } = useCallMenu();
    const editable = useEditable()
    const [datePlayed, setDatePlayed] = useState<number>()
    const [currentGuideDate, setCurrentGuideDate] = useState<number>()
    const [mode, setMode] = useState<'insert' | 'guide'>('insert')
    const [grid, setGrid] = useState<GuideGrid>(DEFAULT_GUIDE_GRID)

    const [guides, setGuides] = useState<Map<number, number>>(new Map())
    const [dragFrom, setDragFrom] = useState<DynamicsAnchor>()
    const [dragTo, setDragTo] = useState<DynamicsAnchor>()
    const [dragMouse, setDragMouse] = useState<{ x: number, y: number }>()
    const [pendingInsert, setPendingInsert] = useState<{ from: number, to: number }>()

    const { play, stop } = usePiano()
    const { slice } = useNotes()
    const stretchX = useSymbolicZoom()

    const scrollContainerRef = useScrollRegistration('dynamics-desk', 'symbolic');

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            // Before `preventDefault`, so unhandled arrows pass; a guide at date 0 is valid.
            if (currentGuideDate === undefined) return

            e.preventDefault()
            setGuides(prev => {
                const entry = prev.get(currentGuideDate)
                if (entry === undefined) return prev

                const next = new Map(prev)
                next.set(currentGuideDate, clamp(entry + (e.key === 'ArrowUp' ? 1 : -1), 0, 127))
                return next
            })
        }

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [currentGuideDate]);

    const instructions = useMemo(() => {
        const dynamics = performedInstructions(mpm, 'dynamics', part)
        const withEndDate: DynamicsWithEndDate[] = []
        for (let i = 0; i < dynamics.length; i++) {
            // A curve ends at the next `<dynamics>`; one that nothing follows is skipped.
            const endDate = dynamics[i + 1]?.date
            if (endDate === undefined) continue

            withEndDate.push({
                ...dynamics[i],
                endDate
            })
        }
        return withEndDate
    }, [mpm, part])

    const segments = useMemo(() => extractDynamicsSegments(msm, part), [msm, part])
    const marked = evidenceDates(msm.in(part).notes(), activeEvidence)

    const inserting = editable && mode === 'insert'
    const pencilling = editable && mode === 'guide'

    // The optimistic preview is cleared once the next fit arrives, during render rather than in
    // an effect, which would show the stale preview over the new fit for a frame.
    const [lastFit, setLastFit] = useState({ mpm, part })
    if (lastFit.mpm !== mpm || lastFit.part !== part) {
        setPendingInsert(undefined)
        setLastFit({ mpm, part })
    }

    const margin = 20
    const chartHeight = 300 + margin
    // Wide enough for the tick, its gap and a three-digit velocity at font size 8.
    const scaleWidth = 34
    // The axis line, 1.5 wide on x = 0, must not be clipped by the gutter's viewBox.
    const axisBleed = 1

    /** Which velocities were corrected, by hand or by an expansion, and by how much. */
    const modifyDeltas = useCorrectionDeltas(msm, part, 'velocity')

    /**
     * The velocities the plot shows: the dots, the ghosts, the guides and both ends of every
     * curve. The corrections desk reads the same dots and ghosts, so both draw them alike.
     */
    const axis = useMemo(() => velocityAxis([
        ...segments.flatMap(segment => {
            const delta = segment.noteID ? modifyDeltas.get(segment.noteID) : undefined
            return delta ? [segment.velocity, segment.velocity - delta] : [segment.velocity]
        }),
        ...guides.values(),
        ...instructions.flatMap(i => [+i.volume, +(i.transitionTo ?? i.volume)]),
    ], chartHeight), [segments, modifyDeltas, guides, instructions, chartHeight])

    const screenY = axis.y

    const anchors = useMemo(
        () => anchorsOf(segments, guides),
        [segments, guides]
    )

    const gridLines = useMemo(() => {
        if (gridTicks(grid) * stretchX < MIN_GRID_SPACING) return null
        return (
            <g stroke='#e5e7eb' strokeWidth={0.5} pointerEvents='none'>
                {gridDates(grid, msm.end).map(date => (
                    <line
                        key={`grid_${date}`}
                        x1={date * stretchX}
                        x2={date * stretchX}
                        y1={0}
                        y2={chartHeight}
                    />
                ))}
            </g>
        )
    }, [grid, stretchX, msm.end, chartHeight])

    /** The anchor a press at `svgX` catches, in the SVG's own units. */
    const anchorNear = (svg: SVGSVGElement, svgX: number) =>
        nearestAnchor(anchors, svgX / stretchX, (SNAP_REACH * svgUnitsPerPixel(svg)) / stretchX)

    const pencilIn = (guide: DynamicsAnchor) => {
        setGuides(prev => new Map(prev).set(guide.date, guide.velocity))
        setCurrentGuideDate(guide.date)
    }

    const cancelDrag = () => {
        setDragFrom(undefined)
        setDragMouse(undefined)
        setDragTo(undefined)
    }

    // Escape lets go of the curve being drawn and of the guide the arrows nudge.
    useHotkeys('escape', () => {
        cancelDrag()
        setCurrentGuideDate(undefined)
    }, { enabled: dragFrom !== undefined || currentGuideDate !== undefined })
    useHotkeys('g', () => setMode(mode === 'insert' ? 'guide' : 'insert'), { enabled: editable }, [mode])

    const handlePlay = (from: number, to?: number) => {
        let notes =
            slice(from, to).map(n => {
                // Without its `milliseconds.*`, `asMIDI` plays a note at its score date.
                const partial: Partial<AlignedNote> = { ...n }
                delete partial['milliseconds.date']
                delete partial['milliseconds.date.end']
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

    const circles: JSX.Element[] = []

    guides.forEach((velocity, date) => {
        circles.push(
            <text
                key={`guide_${date}`}
                x={date * stretchX}
                y={screenY(velocity)}
                fill='darkred'
                fontWeight={date === currentGuideDate ? 'bold' : 'normal'}
                textAnchor='middle'
                dominantBaseline='middle'
                style={{ cursor: 'pointer' }}
                onClick={(e) => {
                    // A click on a guide must not reach the plot, which would place another.
                    e.stopPropagation()
                    if (e.altKey && e.shiftKey) {
                        setGuides(prev => {
                            const next = new Map(prev)
                            next.delete(date)
                            return next
                        })
                        if (currentGuideDate === date) setCurrentGuideDate(undefined)
                        return
                    }
                    setCurrentGuideDate(date)
                }}
            >
                x
            </text>
        )
    })

    segments.forEach((segment, i) => {
        const committedDelta = segment.noteID ? modifyDeltas.get(segment.noteID) : undefined
        if (committedDelta) {
            const x = segment.date.start * stretchX
            circles.push(
                <DeltaGhost
                    key={`ghost_${segment.date.start}_${i}`}
                    x1={x}
                    y1={screenY(segment.velocity - committedDelta)}
                    x2={x}
                    y2={screenY(segment.velocity)}
                    color={COMMITTED_GHOST}
                />
            )
        }

        circles.push(
            <DynamicsCircle
                key={`velocity_segment_${segment.date.start}_${i}`}
                segment={segment}
                datePlayed={datePlayed}
                stretchX={stretchX}
                screenY={screenY}
                handlePlay={handlePlay}
                handleClick={(e) => {
                    if (!pencilling) return
                    e.stopPropagation()
                    pencilIn({ date: segment.date.start, velocity: segment.velocity })
                }}
                cursor={inserting ? 'crosshair' : undefined}
                evidence={marked.has(segment.date.start)}
            />
        )
    })

    // A curve without an `@xml:id` cannot be selected. It is keyed by date, which is unique
    // within one map.
    const curves = instructions.map(i => {
        return (
            <g key={i.id ?? `dynamics_${i.date}`} onContextMenu={forElement(i.id)}>
            <CurveSegment
                active={i.id !== undefined && activeElements.includes(i.id)}
                instruction={i}
                stretchX={stretchX}
                axis={axis}
                onClick={() => {
                    if (i.id !== undefined) setActiveElement(i.id)
                }}
            />
            </g>
        )
    })

    return (
        <div>
            <Box sx={{ m: 1 }}>{part !== 'global' && `Part ${part + 1}`}</Box>
            {editable && <DeskToolbar>
                <ToolGroup label='Mode'>
                    <ToggleButtonGroup
                        value={mode}
                        exclusive
                        // The group answers a click on the pressed button with `null`; ignoring it
                        // keeps the mode, as a two-way switch should.
                        onChange={(_, newMode) => {
                            if (newMode !== null) {
                                setMode(newMode)
                            }
                        }}
                        size='small'
                    >
                        <ToggleButton value='insert'>Insert</ToggleButton>
                        <ToggleButton value='guide'>Guide</ToggleButton>
                    </ToggleButtonGroup>
                </ToolGroup>

                <ToolGroup label='Grid'>
                    <ToggleButtonGroup
                        value={grid}
                        exclusive
                        disabled={mode !== 'guide'}
                        onChange={(_, newGrid: GuideGrid | null) => {
                            if (newGrid !== null) {
                                setGrid(newGrid)
                            }
                        }}
                        size='small'
                    >
                        {GUIDE_GRIDS.map(candidate => (
                            <ToggleButton key={candidate} value={candidate}>
                                {gridLabel(candidate)}
                            </ToggleButton>
                        ))}
                    </ToggleButtonGroup>
                </ToolGroup>

                <ToolGroup>
                    <ToolbarButton
                        icon={<Clear />}
                        label='Clear Guides'
                        tooltip={guides.size === 0 ? 'No guides' : ''}
                        disabled={guides.size === 0}
                        onClick={() => {
                            setGuides(new Map())
                            setCurrentGuideDate(undefined)
                        }}
                    >
                        Clear Guides
                    </ToolbarButton>
                </ToolGroup>
            </DeskToolbar>}

            {/* The scale has a column of its own beside the scroller. Both are `chartHeight` tall
                with viewBoxes of the same extent, so a tick meets the velocity it names. */}
            <div style={{ display: 'flex', alignItems: 'flex-start' }}>
                <svg
                    style={{ flex: '0 0 auto' }}
                    width={scaleWidth}
                    height={chartHeight}
                    viewBox={`${-scaleWidth + axisBleed} 0 ${scaleWidth} ${chartHeight}`}
                >
                    <VerticalScale axis={axis} />
                </svg>

                <div
                    ref={scrollContainerRef}
                    style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden' }}
                >
                    <svg
                        width={msm.end * stretchX + margin}
                        height={chartHeight}
                        viewBox={
                            [
                                -margin,
                                0,
                                msm.end * stretchX + margin,
                                chartHeight
                            ].join(' ')
                        }
                        onMouseDown={inserting ? (e) => {
                            const svg = e.currentTarget
                            const pt = svgPoint(svg, e.clientX, e.clientY)
                            if (!pt) return
                            setDragFrom(anchorNear(svg, pt.x))
                        } : undefined}
                        onMouseMove={inserting ? (e) => {
                            if (!dragFrom) return
                            const svg = e.currentTarget
                            const pt = svgPoint(svg, e.clientX, e.clientY)
                            if (!pt) return
                            setDragMouse(pt)
                            const to = anchorNear(svg, pt.x)
                            setDragTo(to && to.date > dragFrom.date ? to : undefined)
                        } : undefined}
                        onMouseUp={inserting ? () => {
                            if (dragFrom && dragTo) {
                                setPendingInsert({ from: dragFrom.date, to: dragTo.date })
                                addTransformer(new InsertDynamics({
                                    from: dragFrom.date,
                                    to: dragTo.date,
                                    guides,
                                    scope: part
                                }))
                            }
                            cancelDrag()
                        } : undefined}
                        onMouseLeave={inserting ? () => cancelDrag() : undefined}
                        onClick={pencilling ? (e) => {
                            const pt = svgPoint(e.currentTarget, e.clientX, e.clientY)
                            if (!pt) return
                            const guide = snapGuide(
                                { date: pt.x / stretchX, velocity: axis.velocityAt(pt.y) },
                                grid,
                                msm.end
                            )
                            if (guide) pencilIn(guide)
                        } : undefined}
                    >
                        {pencilling && gridLines}
                        {/* Curves cover most of the surface, so they take no pointer while a
                            guide is pencilled in. */}
                        <g pointerEvents={pencilling ? 'none' : undefined}>
                            {curves}
                        </g>
                        {circles}

                        {/* Drag preview line, between the two anchors the fit will run between */}
                        {dragFrom && dragMouse && (
                            <line
                                x1={dragFrom.date * stretchX}
                                y1={screenY(dragFrom.velocity)}
                                x2={dragTo ? dragTo.date * stretchX : dragMouse.x}
                                y2={dragTo ? screenY(dragTo.velocity) : dragMouse.y}
                                stroke="gold"
                                strokeWidth={2}
                                strokeDasharray="6 4"
                                pointerEvents="none"
                            />
                        )}

                        {dragFrom && (
                            <circle
                                cx={dragFrom.date * stretchX} cy={screenY(dragFrom.velocity)} r={4}
                                fill="gold" stroke="gold" strokeWidth={1}
                                pointerEvents="none"
                            />
                        )}
                        {dragTo && (
                            <circle
                                cx={dragTo.date * stretchX} cy={screenY(dragTo.velocity)} r={4}
                                fill="gold" stroke="gold" strokeWidth={1}
                                pointerEvents="none"
                            />
                        )}

                        {/* Optimistic preview while transformer processes */}
                        {pendingInsert && (() => {
                            const pts = anchors
                                .filter(a => a.date >= pendingInsert.from && a.date <= pendingInsert.to)
                            if (pts.length === 0) return null
                            const baselineY = screenY(axis.min)
                            let path = `M ${pts[0].date * stretchX} ${baselineY} `
                            for (const p of pts) {
                                path += `L ${p.date * stretchX} ${screenY(p.velocity)} `
                            }
                            path += `L ${pts[pts.length - 1].date * stretchX} ${baselineY} Z`
                            return (
                                <path
                                    d={path}
                                    fill="gray"
                                    fillOpacity={0.2}
                                    stroke="gray"
                                    strokeWidth={1}
                                    pointerEvents="none"
                                >
                                    <animate attributeName="fill-opacity" values="0.2;0.08;0.2" dur="1s" repeatCount="indefinite" />
                                </path>
                            )
                        })()}
                    </svg>
                </div>
            </div>

        </div>
    )
}
