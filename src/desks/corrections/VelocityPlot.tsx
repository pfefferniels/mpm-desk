import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { usePiano } from '../../performance/piano';
import type { Alignment, AlignedNote } from '../../fitting/alignment';
import type { Scope } from '../TransformerViewProps';
import { useNotes } from '../../hooks/NotesProvider';
import { useSymbolicZoom } from '../../hooks/ZoomProvider';
import { useScrollRegistration } from '../../hooks/useScrollRegistration';
import { asMIDI } from '../../utils/utils';
import { svgPoint } from '../../utils/svgPoint';
import { DynamicsCircle } from '../dynamics/DynamicsCircle';
import { VerticalScale } from '../dynamics/VerticalScale';
import { MarkedRegion } from '../dynamics/MarkedRegion';
import { extractDynamicsSegments } from '../dynamics/segments';
import { COMMITTED_GHOST, DeltaGhost, PENDING_GHOST } from './DeltaGhost';
import { ExplodedDot } from './ExplodedDot';
import type { Clicked } from './useEventSelection';
import type { SelectionModifiers } from '../selection';
import { EVIDENCE_COLOUR } from '../evidence';
import { velocityAxis } from '../velocityAxis';
import { CorrectionLane, type CorrectionLaneProps } from './CorrectionLane';

interface VelocityPlotProps {
    msm: Alignment;
    part: Scope;
    /** The ids the user is holding, resolved by the selection hook. */
    selected: ReadonlySet<string>;
    onSelect: (clicked: Clicked, modifiers: SelectionModifiers) => void;
    /** Velocity steps, reported continuously while a dot is dragged. */
    onDrag: (change: number) => void;
    /** How far the selected dots are displaced right now, by a live drag or a sent call. */
    preview: number;
    previewIds: ReadonlySet<string>;
    /** What the chain has already corrected, keyed by note id. */
    ghosts: ReadonlyMap<string, number>;
    /** The stretch a range selection covers. */
    range?: { from: number; to?: number };
    /** False in the viewer, where a dot sounds but is neither selected nor dragged. */
    editable?: boolean;
    /** What the selected calls corrected, by note id (see `../evidence.ts`). */
    evidence?: ReadonlySet<string>;
    /** The corrections already made, drawn in a lane under the dots they reach. */
    lane?: CorrectionLaneProps;
}

const MARGIN = 20;
const CHART_HEIGHT = 300 + MARGIN;
/** Wide enough for the tick, its gap and a three-digit velocity at font size 8. */
const SCALE_WIDTH = 34;
/** How far the scale's viewBox reaches past the axis line, so its stroke is not clipped. */
const AXIS_BLEED = 1;
/** How long the pointer rests on a dot of several notes before it opens into them, in ms. */
const OPEN_AFTER = 200;

/** Whether `set` holds some of `ids` and not the others. */
const divides = (set: ReadonlySet<string>, ids: readonly string[]) => {
    const held = ids.filter((id) => set.has(id)).length;
    return held > 0 && held < ids.length;
};

/**
 * The recording's velocities, one dot per chord struck at one velocity, to drag up or down.
 *
 * A dot of several notes opens into its notes (see `ExplodedDot`) while the pointer rests on it,
 * or while the selection or preview holds some of them and not the others.
 */
export const VelocityPlot = ({
    msm,
    part,
    selected,
    onSelect,
    onDrag,
    preview,
    previewIds,
    ghosts,
    range,
    editable = true,
    evidence,
    lane,
}: VelocityPlotProps) => {
    const stretchX = useSymbolicZoom();
    const svgRef = useRef<SVGSVGElement>(null);
    const [dragStartY, setDragStartY] = useState<number>();
    const [datePlayed, setDatePlayed] = useState<number>();
    // The dot the pointer has opened, by `date:velocity`, and the wait before it does.
    const [opened, setOpened] = useState<string>();
    const dwell = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(dwell.current), []);

    const { play, stop } = usePiano();
    const { slice } = useNotes();
    const scrollContainerRef = useScrollRegistration('corrections-desk', 'symbolic');

    const segments = useMemo(() => extractDynamicsSegments(msm, part), [msm, part]);

    // [knowledge] Not over the drag: a scale moving under the pointer would move what the drag
    // is measured on.
    /** The velocity scale, over the dots and their ghosts, as on the dynamics desk. */
    const axis = useMemo(
        () =>
            velocityAxis(
                segments.flatMap((segment) => {
                    const committed = segment.noteID ? ghosts.get(segment.noteID) : undefined;
                    return committed ? [segment.velocity, segment.velocity - committed] : [segment.velocity];
                }),
                CHART_HEIGHT,
            ),
        [segments, ghosts],
    );
    const screenY = axis.y;

    /** The notes behind each dot, by `date:velocity`, lowest first. */
    const notesOfDot = useMemo(() => {
        const notes = new Map<string, AlignedNote[]>();
        for (const note of msm.in(part).notes()) {
            const key = `${String(note.date)}:${String(note.velocity)}`;
            const held = notes.get(key);
            if (held) held.push(note);
            else notes.set(key, [note]);
        }
        for (const held of notes.values()) held.sort((a, b) => a['midi.pitch'] - b['midi.pitch']);
        return notes;
    }, [msm, part]);

    /** `date:velocity` of every dot a corrected note is drawn as. */
    const evidenced = useMemo(() => {
        const dots = new Set<string>();
        if (!evidence || evidence.size === 0) return dots;
        for (const note of msm.in(part).notes())
            if (evidence.has(note['xml:id'])) dots.add(`${String(note.date)}:${String(note.velocity)}`);
        return dots;
    }, [msm, part, evidence]);

    /** Plays the notes from `from` to `to`, or only those of them among `only`. */
    const handlePlay = (from: number, to?: number, only?: readonly string[]) => {
        let notes = slice(from, to).map((n) => {
            // Off the score grid: without the milliseconds, `asMIDI` falls back to the date.
            const partial: Partial<AlignedNote> = { ...n };
            delete partial['milliseconds.date'];
            delete partial['milliseconds.date.end'];
            return partial as Omit<AlignedNote, 'milliseconds.date' | 'milliseconds.date.end'>;
        });

        if (typeof part === 'number') notes = notes.filter((n) => n.part - 1 === part);
        if (only) notes = notes.filter((n) => only.includes(n['xml:id']));
        const midi = asMIDI(notes);
        if (!midi) return;
        stop();
        play(midi, (e) => {
            if (e.type === 'meta' && e.subtype === 'text') setDatePlayed(+e.text);
        });
    };

    const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
        if (dragStartY === undefined) return;
        const pt = svgPoint(e.currentTarget, e.clientX, e.clientY);
        if (!pt) return;

        let delta = Math.round((dragStartY - pt.y) / axis.perStep);
        // No selected dot may leave the scale. Clamped over the whole selection, so a group keeps
        // its differences, and rounded inwards, so a fractional velocity moves by whole steps.
        for (const segment of segments) {
            if (!segment.noteID) continue;
            const dot = `${String(segment.date.start)}:${String(segment.velocity)}`;
            const ids = notesOfDot.get(dot)?.map((note) => note['xml:id']) ?? [segment.noteID];
            if (!ids.some((id) => selected.has(id))) continue;
            if (segment.velocity + delta > axis.max) delta = Math.floor(axis.max - segment.velocity);
            if (segment.velocity + delta < axis.min) delta = Math.ceil(axis.min - segment.velocity);
        }
        onDrag(delta);
    };

    /** Selects the notes a pressed dot or slot stands for, and starts the drag that moves them. */
    const startDrag = (ids: readonly string[], date: number, e: React.MouseEvent) => {
        clearTimeout(dwell.current);
        if (ids.length === 0) return;
        // Selects first, regardless: only the drag needs the element's screen matrix.
        onSelect({ kind: 'note', ids, date }, { metaKey: e.metaKey, shiftKey: e.shiftKey });

        const svg = svgRef.current;
        if (!svg) return;
        const pt = svgPoint(svg, 0, e.clientY);
        if (!pt) return;
        setDragStartY(pt.y);
    };

    /** Ends a drag, closing the opened dot unless the pointer is still over it. */
    const endDrag = (e: React.MouseEvent) => {
        setDragStartY(undefined);
        const over = e.target instanceof Element ? e.target.closest('[data-chord]') : null;
        if (over?.getAttribute('data-chord') !== opened) setOpened(undefined);
    };

    const marks: JSX.Element[] = [];
    const circles: JSX.Element[] = [];
    const exploded: JSX.Element[] = [];

    for (const [i, segment] of segments.entries()) {
        const x = segment.date.start * stretchX;
        const dot = `${String(segment.date.start)}:${String(segment.velocity)}`;
        const notes = notesOfDot.get(dot) ?? [];
        const ids = notes.length ? notes.map((note) => note['xml:id']) : segment.noteID ? [segment.noteID] : [];

        if (
            notes.length > 1 &&
            (opened === dot || divides(selected, ids) || (preview !== 0 && divides(previewIds, ids)))
        ) {
            exploded.push(
                <ExplodedDot
                    key={`exploded_${dot}`}
                    dot={dot}
                    x={x}
                    y={screenY(segment.velocity)}
                    velocity={segment.velocity}
                    members={notes.map((note) => {
                        const id = note['xml:id'];
                        const committed = ghosts.get(id);
                        return {
                            note,
                            selected: selected.has(id),
                            offset: preview !== 0 && previewIds.has(id) ? -preview * axis.perStep : 0,
                            committedY: committed ? screenY(segment.velocity - committed) : undefined,
                            evidence: evidence?.has(id) ?? false,
                        };
                    })}
                    right={msm.end * stretchX}
                    playing={datePlayed === segment.date.start}
                    onPress={editable ? (pressed, e) => startDrag(pressed, segment.date.start, e) : undefined}
                    onAudition={(heard) => handlePlay(segment.date.start, segment.date.start + 1, heard)}
                    onListen={() => handlePlay(segment.date.start)}
                    onLeave={() => {
                        if (dragStartY === undefined) setOpened(undefined);
                    }}
                />,
            );
            continue;
        }

        const committed = segment.noteID ? ghosts.get(segment.noteID) : undefined;
        if (committed) {
            marks.push(
                <DeltaGhost
                    key={`committed_${segment.date.start}_${i}`}
                    x1={x}
                    y1={screenY(segment.velocity - committed)}
                    x2={x}
                    y2={screenY(segment.velocity)}
                    color={COMMITTED_GHOST}
                    opacity={0.6}
                />,
            );
        }

        const displaced = preview !== 0 && ids.some((id) => previewIds.has(id));
        if (displaced) {
            marks.push(
                <DeltaGhost
                    key={`pending_${segment.date.start}_${i}`}
                    x1={x}
                    y1={screenY(segment.velocity)}
                    x2={x}
                    y2={screenY(segment.velocity + preview)}
                    color={PENDING_GHOST}
                    opacity={0.7}
                />,
            );
        }

        if (evidenced.has(dot)) {
            marks.push(
                // The date in `data-evidence`: a ring stamped with `data-date` would be found in
                // the dot's place.
                <circle
                    key={`evidence_${segment.date.start}_${i}`}
                    data-evidence={segment.date.start}
                    cx={x}
                    cy={screenY(segment.velocity + (displaced ? preview : 0))}
                    r={6}
                    fill="none"
                    stroke={EVIDENCE_COLOUR}
                    strokeWidth={1.5}
                    pointerEvents="none"
                />,
            );
        }

        const circle = (
            <DynamicsCircle
                key={`velocity_${segment.date.start}_${i}`}
                segment={{
                    ...segment,
                    active: ids.some((id) => selected.has(id)),
                }}
                datePlayed={datePlayed}
                stretchX={stretchX}
                screenY={screenY}
                handlePlay={handlePlay}
                cursor={editable ? 'ns-resize' : undefined}
                onDragStart={editable ? (_, e) => startDrag(ids, segment.date.start, e) : undefined}
                yOffset={displaced ? -preview * axis.perStep : 0}
            />
        );
        circles.push(
            notes.length > 1 ? (
                // Resting on it opens it, unless a drag is under way.
                <g
                    key={`velocity_${segment.date.start}_${i}`}
                    onMouseEnter={() => {
                        clearTimeout(dwell.current);
                        if (dragStartY !== undefined) return;
                        dwell.current = setTimeout(() => setOpened(dot), OPEN_AFTER);
                    }}
                    onMouseLeave={() => clearTimeout(dwell.current)}
                >
                    {circle}
                </g>
            ) : (
                circle
            ),
        );
    }

    return (
        // The scale in a column of its own beside the scroller, so a dot scrolls past the axis.
        <div style={{ display: 'flex', alignItems: 'flex-start' }}>
            <svg
                style={{ flex: '0 0 auto' }}
                width={SCALE_WIDTH}
                height={CHART_HEIGHT}
                viewBox={`${String(-SCALE_WIDTH + AXIS_BLEED)} 0 ${String(SCALE_WIDTH)} ${String(CHART_HEIGHT)}`}
            >
                <VerticalScale axis={axis} />
            </svg>

            <div
                ref={scrollContainerRef}
                style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden' }}
            >
                <svg
                    ref={svgRef}
                    // A block, so the lane under it starts where the chart ends.
                    style={{ display: 'block' }}
                    width={msm.end * stretchX + MARGIN}
                    height={CHART_HEIGHT}
                    viewBox={[-MARGIN, 0, msm.end * stretchX + MARGIN, CHART_HEIGHT].join(' ')}
                    onMouseMove={handleMouseMove}
                    onMouseUp={endDrag}
                    onMouseLeave={endDrag}
                >
                    {marks}
                    {circles}
                    {exploded}
                    <MarkedRegion from={range?.from} to={range?.to} svgRef={svgRef} />
                </svg>
                {lane && (
                    <CorrectionLane
                        {...lane}
                        msm={msm}
                        origin={MARGIN}
                        width={msm.end * stretchX + MARGIN}
                        chartHeight={CHART_HEIGHT}
                    />
                )}
            </div>
        </div>
    );
};
