import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react';
import { Box } from '@mui/material';
import { keyframes } from '@mui/material/styles';
import { usePhysicalZoom } from '../../../hooks/ZoomProvider';
import { useScrollRegistration } from '../../../hooks/useScrollRegistration';
import { svgPoint } from '../../../utils/svgPoint';
import { clamp, gutterOf, nameOf, writtenOf, yOf } from '../../pitch/rows';
import {
    barLinesOf,
    beatLinesOf,
    clockOf,
    datingOf,
    describedOf,
    frameOf,
    lastMs,
    msOf,
    notationOf,
    noteAt,
    pedalRowsOf,
    placeNotes,
    scaleOf,
    stepAt,
    TOP,
    xOf,
} from './geometry';
import { Apart, Bars, Graces, Gutter, Notes, Pedals, PitchName, Playhead, Ruler, Shadows, type Dimming } from './layers';
import { Held, Pencil, Preview, Remarks, Said } from './marks';
import { LANE, lanesOf, markOf, markPath, measurer, seatAll, widthOfWords, type Pinned, type Seated } from './shapes';
import { aboutOf, caughtBy, endOf, hasMoved, notesOf, remarkAt, type Drag } from './strokes';
import { useTones, WORDS_FONT } from './tones';
import type { About, RollGrace, RollNote, RollPedals, RollRemark, RollView, WrittenAt } from './types';

export interface DescribeRollProps {
    notes: readonly RollNote[];
    graces: readonly RollGrace[];
    pedals: RollPedals;
    /** The score's beats on the recording's clock, as the tempo so far places them. */
    beats: readonly { date: number; ms: number }[];
    /** In ticks. */
    bars: readonly { n: number; from: number; to: number }[];
    /** Ticks over which the tempo is only assumed: the bar lines are dashed there. */
    assumed: readonly { from: number; to: number }[];
    remarks: readonly RollRemark[];
    /** The selection being described: drawn like a remark without words, the rest dimmed. */
    draft?: About | null;
    /** Where a whole-piece draft is written, holding the pen; without one, `onPlace` gives one. */
    draftAt?: WrittenAt | null;
    /** The remark that is lit (pointed at or called up): its notes stand out, the rest dim. */
    lit?: string | null;
    /** Notes the lit remark was fitted to, where known; otherwise its `about` decides. */
    evidence?: ReadonlySet<string>;
    playheadMs?: number | null;
    view: RollView;
    /** When false, no strokes or picking; clicks still open remarks and the ruler still seeks. */
    editable: boolean;
    /** A note was clicked; `additive` with shift, ctrl or cmd held. */
    onPick?: (noteId: string, additive: boolean) => void;
    /** A passage, a box of notes or an arrow was drawn. */
    onStroke?: (about: About, additive: boolean) => void;
    onRemark?: (id: string) => void;
    /** The pointer came to rest on a remark, or left it. */
    onHover?: (id: string | null) => void;
    /** A click on the ruler, which sets the playhead. */
    onSeek?: (ms: number) => void;
    /** A click on empty paper under the ruler, with its place. */
    onBlank?: (at: WrittenAt) => void;
    /** Gives a whole-piece draft without a place one, at the left of the view over the notes. */
    onPlace?: (at: WrittenAt) => void;
    /** Rendered by the roll at the draft's place: the pen. */
    pen?: ReactNode;
    /** Rendered by the roll at the lit remark's words: its popover. */
    popover?: ReactNode;
}

/** Past the last sound, so that its words have somewhere to be. */
const MARGIN = 60;
/** The size taken where nothing lays the page out, as in a test. */
const UNMEASURED = { width: 1100, height: 560 };
const LEAST_HEIGHT = 240;
/** How far a held pen or popover may reach along the roll from its mark: a popover's width. */
const REACH = 340;
/** How wide a pen is taken to be, to stand centred over its mark. */
const PEN = 150;
/** A popover goes over its remark where less than this is left under it. */
const POPOVER_ROOM = 220;
/** Where words about the whole piece written at no place stand: under the ruler, over the notes. */
const UNPLACED = 14;
/** How far a pen's words stand under its top edge. */
const PEN_LINE = 12;

interface Size {
    width: number;
    height: number;
}

/** Measures remark words; renewed when a font loads, since fallback-face widths differ. */
let measure: ((text: string) => number) | null = null;
const currentMeasure = () => (measure ??= measurer(WORDS_FONT));
const watchFonts = (notify: () => void) => {
    if (typeof document === 'undefined' || !document.fonts) return () => undefined;
    const fonts = document.fonts;
    const loaded = () => {
        measure = measurer(WORDS_FONT);
        notify();
    };
    fonts.addEventListener('loadingdone', loaded);
    return () => fonts.removeEventListener('loadingdone', loaded);
};

const pulse = keyframes({ from: { opacity: 0.15 }, to: { opacity: 0.75 } });

/**
 * The piano roll of a recorded performance with the reader's remarks over their passages. A
 * gesture is reported as what it would be about, and shows once handed back as `draft`.
 */
export const DescribeRoll = ({
    notes,
    graces,
    pedals,
    beats,
    bars,
    assumed,
    remarks,
    draft = null,
    draftAt = null,
    lit = null,
    evidence,
    playheadMs = null,
    view,
    editable,
    onPick,
    onStroke,
    onRemark,
    onHover,
    onSeek,
    onBlank,
    onPlace,
    pen,
    popover,
}: DescribeRollProps) => {
    const pxPerSecond = usePhysicalZoom();
    const tones = useTones();
    const measureWords = useSyncExternalStore(watchFonts, currentMeasure, currentMeasure);

    // The roll lays out in the scroller's client size, which excludes the scrollbar.
    const joinScroll = useScrollRegistration('describe-roll', 'physical');
    const [viewport, setViewport] = useState<Size | null>(typeof ResizeObserver === 'undefined' ? UNMEASURED : null);
    /** The scroller itself, to know what of the roll is in view. */
    const shown = useRef<HTMLDivElement | null>(null);
    const scroller = useCallback(
        (element: HTMLDivElement | null) => {
            if (!element) return;
            shown.current = element;
            const quit = joinScroll(element);
            if (typeof ResizeObserver === 'undefined') return quit;
            const observer = new ResizeObserver(() => {
                const { clientWidth: width, clientHeight: height } = element;
                setViewport((known) => (known && known.width === width && known.height === height ? known : { width, height }));
            });
            observer.observe(element);
            return () => {
                observer.disconnect();
                quit?.();
            };
        },
        [joinScroll],
    );

    const [drag, setDrag] = useState<Drag | null>(null);
    /** Whether Shift, Cmd or Ctrl is held; the pen then lets clicks through to the notes. */
    const [adding, setAdding] = useState(false);
    useEffect(() => {
        const track = (event: KeyboardEvent) => setAdding(event.shiftKey || event.metaKey || event.ctrlKey);
        const release = () => setAdding(false);
        window.addEventListener('keydown', track);
        window.addEventListener('keyup', track);
        window.addEventListener('blur', release);
        return () => {
            window.removeEventListener('keydown', track);
            window.removeEventListener('keyup', track);
            window.removeEventListener('blur', release);
        };
    }, []);
    const [pointed, setPointed] = useState<string | null>(null);
    const [hovered, setHovered] = useState<string | null>(null);

    const size = viewport ?? UNMEASURED;
    const height = Math.max(size.height, LEAST_HEIGHT);

    const notation = useMemo(() => notationOf(notes, graces), [notes, graces]);
    const scale = useMemo(() => scaleOf(notes.map((note) => note.played.velocity)), [notes]);
    const end = useMemo(() => endOf(notes, bars), [notes, bars]);
    const pedalRows = useMemo(() => pedalRowsOf(pedals), [pedals]);
    const gutter = gutterOf(notation.signature);

    const widths = useMemo(
        () => new Map(remarks.map((remark) => [remark.id, widthOfWords(measureWords, remark)])),
        [remarks, measureWords],
    );

    const frame = useMemo(
        () => frameOf({ height, pedalRows: pedalRows.length, reach: notation.reach }),
        [height, pedalRows.length, notation.reach],
    );
    const total = useMemo(() => lastMs(notes, beats, pedals), [notes, beats, pedals]);
    const width = Math.max(size.width, Math.ceil(xOf(total, pxPerSecond) + MARGIN));
    const placed = useMemo(
        () => placeNotes(notes, notation, { frame, scale, gain: view.loudnessGain, pxPerSecond }),
        [notes, notation, frame, scale, view.loudnessGain, pxPerSecond],
    );
    const byId = useMemo(() => new Map(placed.map((entry) => [entry.note.id, entry])), [placed]);

    const ruled = useMemo(() => {
        const clock = clockOf(beats);
        const dating = datingOf(beats);
        const xAt = (date: number) => xOf(clock(date), pxPerSecond);
        return {
            xAt,
            dateAt: (x: number) => dating(msOf(x, pxPerSecond)),
            lines: barLinesOf(bars, assumed, xAt),
            beats: beatLinesOf(bars, beats, assumed, xAt),
            described: describedOf(assumed, end).map(([from, to]) => [Math.max(0, xAt(from)), xAt(to)] as const),
        };
    }, [beats, bars, assumed, end, pxPerSecond]);

    /** Where whole-piece words written at `at` go (left end, middle), kept inside the roll. */
    const writtenAt = useCallback(
        (at: WrittenAt, wide: number) => ({
            x: clamp(ruled.xAt(at.date), 6, width - wide - 8),
            y: clamp(yOf(frame, at.step), frame.top + LANE / 2, frame.bottom - LANE / 2),
        }),
        [ruled, width, frame],
    );
    const pinned = useMemo(() => {
        const whole = remarks.filter((remark) => remark.about.kind === 'piece');
        const unplaced = whole.filter((remark) => !remark.at);
        const start = Math.max(6, ruled.xAt(0));
        const laid = lanesOf(
            unplaced.map((remark) => widths.get(remark.id) ?? 0),
            start,
            width - 8,
        );
        return whole.map((remark): Pinned<RollRemark> => {
            const wide = widths.get(remark.id) ?? 0;
            if (remark.at) return { item: remark, width: wide, ...writtenAt(remark.at, wide) };
            const { x, row } = laid.places[unplaced.indexOf(remark)];
            return { item: remark, width: wide, x, y: frame.top + UNPLACED + row * LANE };
        });
    }, [remarks, widths, ruled, width, frame.top, writtenAt]);

    const seated = useMemo(() => {
        const written: { item: RollRemark | null; about: About; width: number | null }[] = remarks
            .filter((remark) => remark.about.kind !== 'piece')
            .map((remark) => ({ item: remark, about: remark.about, width: widths.get(remark.id) ?? 0 }));
        if (draft && draft.kind !== 'piece') written.push({ item: null, about: draft, width: null });
        return seatAll(written, { notes: placed, byId, xAt: ruled.xAt }, { top: frame.top, left: 0, right: width }, pinned);
    }, [remarks, widths, draft, placed, byId, ruled.xAt, frame.top, width, pinned]);
    const said = seated.filter((seat): seat is Seated<RollRemark> => seat.item !== null);
    const drafted = seated.find((seat) => seat.item === null);

    const whole = editable && draft?.kind === 'piece';
    const penAt = whole && draftAt ? writtenAt(draftAt, PEN) : null;

    // Placed before paint on the first free line at the view's left, so the pen shows in place.
    useLayoutEffect(() => {
        if (!whole || draftAt || !onPlace) return;
        const x = Math.max((shown.current?.scrollLeft ?? 0) + 12, ruled.xAt(0));
        const meets = (y: number) =>
            pinned.some((pin) => pin.x - 4 < x + PEN && pin.x + pin.width + 4 > x && Math.abs(pin.y - y) < LANE);
        let y = frame.top + UNPLACED;
        while (meets(y) && y + LANE < frame.bottom) y += LANE;
        onPlace({ date: Math.round(ruled.dateAt(x)), step: Math.round(stepAt(frame, y) * 10) / 10 });
    }, [whole, draftAt, onPlace, ruled, pinned, frame]);

    // Which notes stand out: those the lit remark was fitted to or is about; else those in hand.
    const litRemark = lit === null ? undefined : remarks.find((remark) => remark.id === lit);
    const dimming = useMemo((): Dimming | null => {
        if (litRemark) {
            const keep = evidence && evidence.size > 0 ? evidence : new Set(notesOf(litRemark.about, notes));
            return keep.size > 0 ? { keep, left: 0.22 } : null;
        }
        return draft && draft.kind !== 'piece' ? { keep: new Set(notesOf(draft, notes)), left: 0.4 } : null;
    }, [litRemark, evidence, draft, notes]);

    const hover = (id: string | null) => {
        if (id === hovered) return;
        setHovered(id);
        onHover?.(id);
    };

    const onRuler = (y: number) => y < TOP - 5;

    /** Extends the stroke to `at`, noting whether it has moved and which other note it aims at. */
    const reached = (stroke: Drag, at: { x: number; y: number }): Drag => {
        const next = { ...stroke, x1: at.x, y1: at.y };
        const moved = stroke.moved || hasMoved(next);
        const from = stroke.note === null ? undefined : byId.get(stroke.note);
        const over = from && moved ? noteAt(placed, at.x, at.y) : null;
        return { ...next, moved, aim: from && over && over.note.date !== from.note.date ? over.note.id : null };
    };

    const press = (event: PointerEvent<SVGSVGElement>) => {
        if (event.button > 0) return;
        const at = svgPoint(event.currentTarget, event.clientX, event.clientY);
        if (!at) return;
        const mark = remarkAt(event.target);
        const ruler = onRuler(at.y);
        const note = mark !== null || ruler || !editable ? null : (noteAt(placed, at.x, at.y)?.note.id ?? null);
        // A finger scrolls the roll, so it only taps; and a reader who may not write only clicks.
        const tap = event.pointerType === 'touch' || !editable;
        if (!tap) {
            try {
                event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
                // Capture is optional; without it the stroke ends at the edge of the roll.
            }
        }
        setDrag({
            x0: at.x,
            y0: at.y,
            x1: at.x,
            y1: at.y,
            ruler,
            note,
            mark,
            additive: event.shiftKey || event.metaKey || event.ctrlKey,
            tap,
            moved: false,
            aim: null,
        });
    };

    const move = (event: PointerEvent<SVGSVGElement>) => {
        const at = svgPoint(event.currentTarget, event.clientX, event.clientY);
        if (!at) return;
        if (drag) {
            if (!drag.tap) setDrag(reached(drag, at));
            return;
        }
        if (event.pointerType === 'touch') return;
        const mark = remarkAt(event.target);
        hover(mark);
        setPointed(mark !== null || onRuler(at.y) ? null : (noteAt(placed, at.x, at.y)?.note.id ?? null));
    };

    const release = (event: PointerEvent<SVGSVGElement>) => {
        if (!drag) return;
        setDrag(null);
        const at = svgPoint(event.currentTarget, event.clientX, event.clientY);
        if (!at) return;
        if (drag.tap && Math.hypot(at.x - drag.x0, at.y - drag.y0) >= 8) return;
        // Read the stroke at the release point, which the last move may not have reported.
        const done = drag.tap ? drag : reached(drag, at);
        if (done.tap || !done.moved) {
            if (done.mark !== null) onRemark?.(done.mark);
            else if (done.note !== null) onPick?.(done.note, done.additive);
            else if (done.ruler) onSeek?.(Math.max(0, msOf(done.x0, pxPerSecond)));
            else onBlank?.({ date: Math.round(ruled.dateAt(done.x0)), step: Math.round(stepAt(frame, done.y0) * 10) / 10 });
            return;
        }
        const from = done.note === null ? undefined : byId.get(done.note);
        const aim = done.aim === null ? undefined : byId.get(done.aim);
        if (from && aim) {
            onStroke?.(aboutOf('arrow', [from.note, aim.note], notes, end), false);
            return;
        }
        const caught = caughtBy(done, placed);
        if (caught) onStroke?.(aboutOf(caught.kind, caught.notes, notes, end), done.additive);
    };

    const leave = () => {
        hover(null);
        setPointed(null);
    };

    const stroke = drag && !drag.tap && drag.moved ? drag : null;
    const strokeFrom = stroke && stroke.note !== null ? byId.get(stroke.note) : undefined;
    const strokeAim = stroke && stroke.aim !== null ? byId.get(stroke.aim) : undefined;
    const arrowMark =
        strokeFrom && strokeAim
            ? markOf(aboutOf('arrow', [strokeFrom.note, strokeAim.note], notes, end), { notes: placed, byId, xAt: ruled.xAt })
            : null;

    // Anyone sees a note's distance from its shadow; only a writer gets the pick cursor.
    const pointedNote = pointed !== null && !drag ? byId.get(pointed) : undefined;
    const cursor = hovered !== null || (editable && pointedNote) ? 'pointer' : editable ? 'crosshair' : 'default';

    const litSeat = litRemark ? said.find((seat) => seat.item.id === litRemark.id) : undefined;
    const litWords = litSeat?.spot.words;
    const popoverBelow = litSeat && litWords ? litWords.y + 18 : 0;
    const popoverUnder = popoverBelow + POPOVER_ROOM <= height;
    const stretchOf = (xa: number, xb: number) => ({ from: Math.max(0, xa - REACH), to: Math.min(width, xb + REACH) });

    const draftSpan = draft && draft.kind === 'span' ? { xa: Math.max(0, ruled.xAt(draft.from)), xb: Math.min(width, ruled.xAt(draft.to)) } : null;

    return (
        <Box
            data-describe-roll
            sx={{
                position: 'relative',
                display: 'flex',
                width: '100%',
                height: '100%',
                minHeight: LEAST_HEIGHT + 20,
                bgcolor: 'background.paper',
                userSelect: 'none',
                '& .describe-roll-pending': {
                    animation: `${pulse} 820ms ease-in-out infinite alternate`,
                    '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.5 },
                },
            }}
        >
            {/* [knowledge] The gutter stays outside the scroller, whose left edge is x = 0. */}
            <div style={{ flex: '0 0 auto', width: gutter }}>
                {viewport && <Gutter frame={frame} width={gutter} height={height} signature={notation.signature} pedalRows={pedalRows} tones={tones} />}
            </div>

            <div ref={scroller} style={{ flex: 1, minWidth: 0, overflowX: 'auto', overflowY: 'hidden', position: 'relative' }}>
                {viewport && (
                    <>
                        <svg
                            data-layer="roll"
                            aria-label="Piano roll"
                            width={width}
                            height={height}
                            viewBox={[0, 0, width, height].join(' ')}
                            style={{ display: 'block', cursor, touchAction: 'pan-x' }}
                            onPointerDown={press}
                            onPointerMove={move}
                            onPointerUp={release}
                            onPointerCancel={() => setDrag(null)}
                            onPointerLeave={leave}
                        >
                            {draftSpan && draftSpan.xb > draftSpan.xa && (
                                <rect
                                    data-draft-span
                                    x={draftSpan.xa}
                                    y={frame.top}
                                    width={draftSpan.xb - draftSpan.xa}
                                    height={frame.bottom - frame.top}
                                    fill={tones.pencil}
                                    fillOpacity={0.05}
                                    pointerEvents="none"
                                />
                            )}
                            <Bars lines={ruled.lines} beats={ruled.beats} frame={frame} tones={tones} />
                            <Shadows placed={placed} dimming={dimming} tones={tones} />
                            <Notes placed={placed} frame={frame} dimming={dimming} />
                            {pointedNote && <Apart entry={pointedNote} tones={tones} />}
                            <Pedals pedals={pedals} rows={pedalRows} frame={frame} pxPerSecond={pxPerSecond} end={total} tones={tones} />
                            <Graces graces={graces} notation={notation} frame={frame} pxPerSecond={pxPerSecond} dimmed={litRemark !== undefined && dimming !== null} />
                            {pointedNote && <PitchName entry={pointedNote} name={nameOf(writtenOf(notation, pointedNote.note))} frame={frame} tones={tones} />}
                            <Remarks seated={said} lit={lit} tones={tones} />
                            {drafted && draft && (
                                <g data-draft={draft.kind}>
                                    <Pencil seat={drafted} alpha={0.6} tones={tones} />
                                </g>
                            )}
                            {stroke && <Preview drag={stroke} arrow={arrowMark ? markPath(arrowMark, arrowMark) : null} frame={frame} tones={tones} />}
                            <Ruler lines={ruled.lines} described={ruled.described} width={width} tones={tones} />
                            {playheadMs !== null && <Playhead x={xOf(playheadMs, pxPerSecond)} frame={frame} tones={tones} />}
                        </svg>

                        {said.map((seat) => (
                            <Said
                                key={seat.item.id}
                                seat={seat}
                                width={widths.get(seat.item.id) ?? 0}
                                lit={lit === seat.item.id}
                                tones={tones}
                                onHover={hover}
                                onRemark={(id) => onRemark?.(id)}
                            />
                        ))}

                        {pen !== undefined && drafted && (
                            <Held
                                name="pen"
                                {...stretchOf(drafted.spot.xa, drafted.spot.xb)}
                                at={(drafted.spot.xa + drafted.spot.xb) / 2 - PEN / 2}
                                top={2}
                                bottom={drafted.spot.point - 2}
                                grows="up"
                                through={adding}
                            >
                                {pen}
                            </Held>
                        )}
                        {/* At the draft's place, reaching no further than a popover. */}
                        {pen !== undefined && penAt && (
                            <Held name="pen" from={penAt.x - 4} to={Math.min(width, penAt.x + REACH)} at={penAt.x - 4} top={penAt.y - PEN_LINE} bottom={height - 8} grows="down">
                                {pen}
                            </Held>
                        )}
                        {popover !== undefined && litSeat && litWords && (
                            <Held
                                name="popover"
                                {...stretchOf(Math.min(litSeat.spot.xa, litWords.x), Math.max(litSeat.spot.xb, litWords.x + (widths.get(litSeat.item.id) ?? 0)))}
                                at={litWords.x - 4}
                                top={popoverUnder ? popoverBelow : 8}
                                bottom={popoverUnder ? height - 8 : litWords.y - 18}
                                grows={popoverUnder ? 'down' : 'up'}
                            >
                                {popover}
                            </Held>
                        )}
                    </>
                )}
            </div>
        </Box>
    );
};
