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
    /** How far the selected dots are displaced right now — a live drag, or a sent call. */
    preview: number;
    previewIds: ReadonlySet<string>;
    /** What the chain has already corrected, keyed by note id. */
    ghosts: ReadonlyMap<string, number>;
    /** The stretch a range selection covers, so the user can see what shift-click reached. */
    range?: { from: number; to?: number };
    /**
     * False in the viewer: a dot sounds and plays on, and is neither selected nor dragged, so
     * nothing about it says it can be.
     */
    editable?: boolean;
    /** What the selected calls corrected, by note id — see `../evidence.ts`. */
    evidence?: ReadonlySet<string>;
    /** The corrections already made, drawn in a lane under the dots they reach. */
    lane?: CorrectionLaneProps;
}

const MARGIN = 20;
const CHART_HEIGHT = 300 + MARGIN;
/** Wide enough for the tick, its gap and a three-digit velocity at font size 8. */
const SCALE_WIDTH = 34;
/**
 * The axis line sits on x = 0 and is 1.5 wide, so the gutter's viewBox has to reach a hair past
 * it — an outermost <svg> clips to its viewport, and half the stroke would go missing.
 */
const AXIS_BLEED = 1;
/**
 * How long the pointer rests on a dot of several notes before it opens into them: long enough
 * that a pointer passing over the plot leaves the dots it crosses as they are.
 */
const OPEN_AFTER = 200;

/** Whether `set` holds some of `ids` and not the others. */
const divides = (set: ReadonlySet<string>, ids: readonly string[]) => {
    const held = ids.filter((id) => set.has(id)).length;
    return held > 0 && held < ids.length;
};

/**
 * The recording's velocities, one dot per chord, and nothing drawn over them.
 *
 * The same plot the dynamics desk draws, minus the curves — because here the dots *are* the
 * subject rather than the evidence a curve is fitted to. Dragging one up or down states that the
 * roll scan read it wrong.
 *
 * A dot a selected call corrected is ringed in the evidence colour. A dot stands for every note of
 * its chord struck at its velocity, so it is ringed where any of them was corrected.
 *
 * ## A dot of several notes
 *
 * Pressed, it is about all of them. Rested on, it opens into its notes (see `ExplodedDot`), each of
 * which can then be pressed, selected and dragged on its own. It stays open for as long as the
 * pointer is over it, and for as long as the selection or the preview holds some of its notes and
 * not the others, since closed it could not show which.
 *
 * ## Under the dots, the corrections
 *
 * The corrections already made, each as a mark under the stretch it reaches, in the scroller with
 * the dots so that the two scroll and zoom together — see `CorrectionLane`.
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
    const scrollContainerRef = useScrollRegistration('corrections-desk', 'symbolic', MARGIN);

    const segments = useMemo(() => extractDynamicsSegments(msm, part), [msm, part]);

    /**
     * The velocities the plot shows: those of the dots, and of the ghosts at what the roll scan
     * read before the chain corrected it — the range the dynamics desk reads off the same two,
     * so a dot sits at the same height whichever desk is showing it.
     *
     * Not the drag. The range moving under the pointer would move the scale a drag is measured
     * on, so a drag stays inside it instead (see `handleMouseMove`), and the range catches up
     * once the fit has the corrected velocity in `msm`.
     */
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

    /**
     * The notes behind each dot, by `date:velocity`: every note of the chord struck at that
     * velocity, lowest first. Pressed, a dot is all of them; opened, each of them.
     */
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

    /** Play the notes from `from` to `to`, or only those of them among `only`. */
    const handlePlay = (from: number, to?: number, only?: readonly string[]) => {
        let notes = slice(from, to).map((n) => {
            // Play off the score grid, not off the recording: the recording states itself in
            // `milliseconds.date` / `milliseconds.date.end`, so dropping those two leaves
            // `asMIDI` to fall back to the symbolic date.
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
        // No selected dot may leave the scale, which ends at 0 and 127 or sooner. Clamped over the
        // whole selection rather than per dot, so a group keeps its internal differences instead
        // of flattening against the ends, and rounded inwards, so a corrected velocity that is
        // not a whole number still moves by whole steps.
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

    /**
     * The press on a dot or on a slot of an opened one: it selects the notes it stands for and
     * opens the drag that says how far they move.
     */
    const startDrag = (ids: readonly string[], date: number, e: React.MouseEvent) => {
        clearTimeout(dwell.current);
        if (ids.length === 0) return;
        // Selecting comes first and is not conditional on the rest: the same press says what the
        // correction is about and opens the drag that says how much, and only the second half
        // needs the element's screen matrix.
        onSelect({ kind: 'note', ids, date }, { metaKey: e.metaKey, shiftKey: e.shiftKey });

        const svg = svgRef.current;
        if (!svg) return;
        // Where the drag starts is what every later delta is measured against, so without it
        // there is no drag to begin.
        const pt = svgPoint(svg, 0, e.clientY);
        if (!pt) return;
        setDragStartY(pt.y);
    };

    /**
     * The end of a drag, and of the opened dot with it where the pointer is no longer over it — a
     * drag holds a dot open, since the pointer leaving it on the way is not the user leaving it.
     */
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
                // The date in `data-evidence` itself: `data-date` names the dot, and a ring
                // stamped with it would be found in its place.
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
                // Resting on it opens it, unless a drag is under way: the pointer crossing a dot
                // on the way is not resting on it.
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
        // The scale in a column of its own beside the scroller, as on the dynamics desk: the
        // chart starts where the scale ends, so nothing can be drawn behind it and a dot scrolls
        // past the axis rather than under it. The two plots share their height and read their
        // range off the same velocities, so a dot sits at the same height whichever desk is
        // showing it.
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
                    // A block, so the lane under it starts where the chart ends rather than a
                    // line's descent further down.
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
