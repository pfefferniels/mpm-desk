import { DeleteOutline } from '@mui/icons-material';
import { Box, Button, ButtonBase, IconButton, InputBase, Paper, Snackbar, Tooltip, Typography } from '@mui/material';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import type { Alignment } from '../../../fitting/alignment';
import type { CallOutcome } from '../../../fitting/fit';
import { PULSES_PER_WHOLE } from '../../../fitting/ppq';
import { bars as barsOfScore } from '../../../fitting/timeSignature';
import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';
import { useCallSelection } from '../../../hooks/CallSelection';
import { useWorkDocument } from '../../../hooks/WorkDocument';
import { usePhysicalZoom, useSymbolicZoom } from '../../../hooks/ZoomProvider';
import { deskOfCall } from '../../transformerAliases';
import { byHand, merged, migrated, pointed, remarkCall, remarksOf, removed, retold, saidOf, type Remark } from '../document';
import { groundOf, placeOfCalls, placeOfRemark, placesOf, spansOfCalls, WHOLE_PIECE, type Reach } from '../place';
import { WORDS_FAMILY } from '../roll/tones';
import { passes, sidesOf } from '../sides';
import { countedOf, placeOf } from '../words';
import { effectsOf, gestureOf, near, rowsOf, sideOfDesk, type Effects } from './remarking';

/**
 * The remarks of the document, written in a line along the foot of the window under whichever
 * desk is open, each under the place it is about: the margin of the score, at the desk's own time
 * scale. The page keeps room for it under the desk, so that nothing of the desk stays behind it.
 *
 * A remark's brace points up to each call it speaks of: a bracket over the stretch each acts on,
 * joined by a dotted line where they are apart, and faint where the call is on another desk.
 * Pointed at, or in hand, a remark raises a band over the desk at each of its calls on it; a call
 * selected on the desk thickens its bracket and darkens the remark that speaks of it.
 *
 * One gesture, made from any desk: select some calls and press D, and say in a line what they
 * are. The words become a remark pointing to them; or they go to a remark already said there,
 * which the pen offers. A remark clicked in the lane is taken in hand: A adds what is selected to
 * it, or takes it out, Enter rewords it, and dropped on another remark the two become one.
 *
 * A remark said of calls holds no place of its own: it is under the place they act on, as the last
 * fit reported it (`place.ts`), and moves when they are redrawn, added or taken out.
 *
 * It finds the desk by what the desk's scroller says of itself (`useScrollRegistration`): the
 * domain of its axis, and where on it tick zero is. A desk with no such scroller has no lane.
 * The lane is not a scroller of its own: it follows the desk's.
 *
 * Remarks the expert made into calls are shown, and calls can be pointed to them, but their
 * words and whether they stand are changed on the describe desk, where what was made of them is.
 *
 * Over Base Text and the corrections desk it shows the remarks on the base text, over every other
 * desk those on the interpretation (`sides.ts`). The remark in hand is shown wherever it is on.
 */

/** The height of a row of remarks. */
const ROW = 22;
/** How far a remark is pulled before it is being dragged rather than clicked. */
const PULL = 6;

/** The desk's scroller, and where it is drawn relative to the lane. */
interface DeskAxis {
    element: HTMLElement;
    domain: 'symbolic' | 'physical';
    /** Pixels from the scroller's left edge to tick zero, when scrolled to the start. */
    origin: number;
    /** The scroller's left edge, and its width, against the lane's. */
    left: number;
    width: number;
    /** From the scroller's top to the lane's bottom, the window's: how far a band over the desk rises. */
    rise: number;
    /** How far the desk scrolls. */
    span: number;
}

/** What holds the lane and the desk's scroller both. */
const aroundOf = (lane: HTMLElement): HTMLElement | null => {
    let around = lane.parentElement;
    while (around && !around.querySelector('[data-scroll-domain]')) around = around.parentElement;
    return around ?? lane.parentElement;
};

const axisOf = (lane: HTMLElement): DeskAxis | null => {
    const element = aroundOf(lane)?.querySelector<HTMLElement>('[data-scroll-domain]');
    if (!element || element.clientWidth === 0) return null;
    const own = lane.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    // A drawing whose zero moves with what it draws marks it, and is measured; the others say it.
    const zero = element.querySelector('[data-axis-zero]');
    const origin = zero
        ? Math.round(zero.getBoundingClientRect().left - box.left - element.clientLeft + element.scrollLeft)
        : Number(element.dataset.scrollOrigin) || 0;
    return {
        element,
        domain: element.dataset.scrollDomain === 'physical' ? 'physical' : 'symbolic',
        origin,
        left: Math.round(box.left + element.clientLeft - own.left),
        width: element.clientWidth,
        rise: Math.round(own.bottom - box.top),
        span: element.scrollWidth,
    };
};

const sameAxis = (a: DeskAxis | null, b: DeskAxis | null): boolean =>
    a === b ||
    (a !== null &&
        b !== null &&
        a.element === b.element &&
        a.domain === b.domain &&
        a.origin === b.origin &&
        a.left === b.left &&
        a.width === b.width &&
        a.rise === b.rise &&
        a.span === b.span);

/**
 * The scroller of the desk over the lane, measured again whenever what is over it changes: a desk
 * opened, a plot switched, the window resized or scrolled, the zoom.
 */
const useDeskAxis = (lane: HTMLElement | null, zoom: number): DeskAxis | null => {
    const [axis, setAxis] = useState<DeskAxis | null>(null);
    useEffect(() => {
        const parent = lane && aroundOf(lane);
        if (!lane || !parent) return;
        let frame = 0;
        const measure = () => {
            frame = 0;
            const next = axisOf(lane);
            setAxis((previous) => (sameAxis(previous, next) ? previous : next));
        };
        const soon = () => {
            if (frame === 0) frame = requestAnimationFrame(measure);
        };
        const mutations = new MutationObserver(soon);
        mutations.observe(parent, { childList: true, subtree: true });
        // Not in every environment the editor is mounted in: jsdom has none.
        const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon);
        sizes?.observe(parent);
        window.addEventListener('resize', soon);
        // The lane stays at the foot of the window as the page scrolls; the desk does not.
        window.addEventListener('scroll', soon, { passive: true });
        soon();
        return () => {
            cancelAnimationFrame(frame);
            mutations.disconnect();
            sizes?.disconnect();
            window.removeEventListener('resize', soon);
            window.removeEventListener('scroll', soon);
        };
    }, [lane, zoom]);
    return axis;
};

interface Pen {
    mode: 'new' | 'edit';
    place: DescribedPlace;
    text: string;
    /** Where it opens in the lane, and how wide. */
    left: number;
    width: number;
}

interface Press {
    id: string;
    x: number;
    y: number;
    moving: boolean;
}

interface Toast {
    text: string;
    undo: boolean;
    /** Counts the toasts, so that each one is shown for its own four seconds. */
    n: number;
}

/** A stretch of the lane, in its pixels. */
interface Stretch {
    x0: number;
    x1: number;
}

/** Where a call a remark speaks of acts, in the lane, and whether the open desk is where it is made. */
interface Mark extends Stretch {
    id: string;
    here: boolean;
}

const sameSet = (a: ReadonlySet<string>, b: readonly string[]) => a.size === b.length && b.every((id) => a.has(id));

/** Has the expert made calls of it: then the describe desk is where it is changed. */
const answered = (remark: Remark) => remark.steps.length > 0;

const ANSWERED = 'The expert made calls of this remark: change it on the Describe desk';

interface RemarkLaneProps {
    /** The remark in hand, by id, and how it is taken up and let go. */
    inHand: string | null;
    setInHand: (id: string | null) => void;
    /** The open desk, by the name `deskOfCall` gives: a remark pointing to its calls is darker. */
    desk: string;
    /** Per call, where it acts: the last fit's report. */
    outcomes: readonly CallOutcome[];
    alignment: Alignment;
    tickToSeconds: ((tick: number) => number) | null;
    secondsToTick: ((seconds: number) => number) | null;
}

export const RemarkLane = ({ inHand, setInHand, desk, outcomes, alignment, tickToSeconds, secondsToTick }: RemarkLaneProps) => {
    const { calls, replaceCalls, undo } = useWorkDocument();
    const { activeCallIds, setActiveCallIds } = useCallSelection();
    const symbolic = useSymbolicZoom();
    const physical = usePhysicalZoom();

    const [lane, setLane] = useState<HTMLDivElement | null>(null);
    const axis = useDeskAxis(lane, physical);
    const content = useRef<HTMLDivElement>(null);
    const rowsLayer = useRef<HTMLDivElement>(null);

    const [pen, setPen] = useState<Pen | null>(null);
    const [press, setPress] = useState<Press | null>(null);
    const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
    const [drop, setDrop] = useState<string | null>(null);
    const [toast, setToast] = useState<Toast | null>(null);
    /** The remark the pointer is on, which shows over the desk where its calls are. */
    const [over, setOver] = useState<string | null>(null);
    /** A click that ends a drag is not a click. */
    const quietUntil = useRef(0);

    // A pen left open on another desk is put away.
    const [penDesk, setPenDesk] = useState(desk);
    if (penDesk !== desk) {
        setPenDesk(desk);
        setPen(null);
    }

    // The lane follows the desk's scroller, without a render: as the desks themselves scroll.
    useEffect(() => {
        const layer = content.current;
        const rowsOn = rowsLayer.current;
        if (!axis || !layer || !rowsOn) return;
        const follow = () => {
            layer.style.transform = `translateX(${String(-axis.element.scrollLeft)}px)`;
            rowsOn.scrollLeft = axis.element.scrollLeft;
        };
        follow();
        axis.element.addEventListener('scroll', follow, { passive: true });
        return () => axis.element.removeEventListener('scroll', follow);
    }, [axis]);

    const ground = useMemo(() => groundOf(alignment.allNotes), [alignment]);
    const bars = useMemo(
        () =>
            barsOfScore(alignment.timeSignatures, ground.end, PULSES_PER_WHOLE).map(({ date, ticks, number }) => ({
                n: number,
                from: date,
                to: Math.min(date + ticks, ground.end),
            })),
        [alignment, ground.end],
    );
    const reaches = useMemo(() => new Map<string, Reach>(outcomes.map((outcome) => [outcome.id, outcome.range])), [outcomes]);

    const remarks = useMemo(() => remarksOf(calls), [calls]);
    /** Where each remark is: where the calls it points to act. */
    const places = useMemo(() => placesOf(remarks, reaches, ground), [remarks, reaches, ground]);
    const placeOfId = (id: string) => places.get(id) ?? WHOLE_PIECE;
    const madeByHand = useMemo(() => new Map(byHand(calls).map((call) => [call.id, call])), [calls]);
    const hand = remarks.find((remark) => remark.id === inHand) ?? null;

    const side = sideOfDesk(desk);
    /** The remarks drawn: the desk's, and the one in hand. */
    const shown = useMemo(() => {
        const sides = (remark: Remark) => sidesOf(remark, (id) => madeByHand.get(id)?.name);
        return remarks.filter((remark) => passes(side, sides(remark)) || remark.id === inHand);
    }, [remarks, madeByHand, side, inHand]);
    /** What is selected that a remark can point to: calls made by hand, not remarks nor what they own. */
    const selection = useMemo(() => [...activeCallIds].filter((id) => madeByHand.has(id)), [activeCallIds, madeByHand]);
    const counted = (ids: readonly string[]) => countedOf(ids.flatMap((id) => madeByHand.get(id) ?? []));

    const scale = useMemo(() => {
        if (!axis) return null;
        const { origin } = axis;
        if (axis.domain === 'symbolic')
            return { x: (tick: number) => origin + tick * symbolic, tick: (x: number) => (x - origin) / symbolic };
        if (!tickToSeconds || !secondsToTick) return null;
        return {
            x: (tick: number) => origin + tickToSeconds(tick) * physical,
            tick: (x: number) => secondsToTick((x - origin) / physical),
        };
    }, [axis, symbolic, physical, tickToSeconds, secondsToTick]);

    /** Whether a call, by its id, is made on the open desk. */
    const onDesk = useMemo(() => {
        const ids = new Set(calls.filter((call) => deskOfCall(call.name, true) === desk).map((call) => call.id));
        return (id: string) => ids.has(id);
    }, [calls, desk]);
    /** Remarks that point to a call of the open desk. */
    const here = useMemo(
        () => new Set(remarks.filter((remark) => remark.pointsTo.some(onDesk)).map((remark) => remark.id)),
        [remarks, onDesk],
    );

    // Where each remark is drawn: over its place, at the desk's scale; and over each of its calls,
    // where that call acts.
    const drawn = useMemo(() => {
        if (!scale) return [];
        return shown.flatMap((remark) => {
            const place = places.get(remark.id);
            if (!place || place.kind === 'piece') return [];
            const x0 = scale.x(place.from);
            const x1 = Math.max(x0 + 6, scale.x(place.to));
            const marks = spansOfCalls(remark.pointsTo, reaches, ground).map(({ id, from, to }): Mark => {
                const at = scale.x(from);
                return { id, x0: at, x1: Math.max(at + 4, scale.x(to)), here: onDesk(id) };
            });
            return [{ remark, x0, x1, marks }];
        });
    }, [shown, places, scale, reaches, ground, onDesk]);
    const rows = useMemo(() => rowsOf(drawn.map(({ remark, x0, x1 }) => ({ id: remark.id, x0, x1 }))), [drawn]);
    const rowCount = Math.max(1, ...[...rows.values()].map((row) => row + 1));
    const height = rowCount * ROW + 6;

    // ---- what is done, each one edit and one step of undo ----

    const show = (text: string, canUndo: boolean) => setToast((last) => ({ text, undo: canUndo, n: (last?.n ?? 0) + 1 }));

    const besides = (effects: Effects) => [
        ...[...effects.moved.keys()].map((id) => `taken from “${remarks.find((remark) => remark.id === id)?.text ?? '?'}”`),
        ...(effects.now ? [`now ${placeOf(effects.now, bars)}`] : []),
    ];

    /** Take a remark in hand: its calls are selected, unless something else is. */
    const take = (remark: Remark) => {
        const selectedFor = activeCallIds.size === 0 || (hand !== null && sameSet(activeCallIds, hand.pointsTo));
        setInHand(remark.id);
        if (selectedFor) setActiveCallIds(new Set(remark.pointsTo));
    };

    const say = (text: string) => {
        const place = placeOfCalls(selection, reaches, ground);
        const id = `r-${crypto.randomUUID().slice(0, 8)}`;
        const effects = effectsOf(remarks, { id, about: null, pointsTo: [] }, selection, reaches, ground);
        // Drawn nowhere: it is where the calls it is said of are.
        const edit = saidOf(migrated(calls), remarkCall(id, text, null, new Date().toISOString()), selection);
        replaceCalls(edit.remove, edit.add);
        show([`Said of ${placeOf(place, bars)}`, ...besides(effects)].join(' · '), true);
        setInHand(id);
    };

    const addTo = (id: string) => {
        const target = remarks.find((remark) => remark.id === id);
        if (!target || selection.length === 0) return;
        const effects = effectsOf(remarks, target, selection, reaches, ground);
        if (effects.fresh.length === 0) return;
        const edit = pointed(migrated(calls), id, { add: effects.fresh });
        replaceCalls(edit.remove, edit.add);
        show([`Added ${counted(effects.fresh)} to “${target.text}”`, ...besides(effects)].join(' · '), true);
        setInHand(id);
    };

    const takeOut = (target: Remark, ids: readonly string[]) => {
        const edit = pointed(migrated(calls), target.id, { take: ids });
        replaceCalls(edit.remove, edit.add);
        show(`Took ${counted(ids)} out of “${target.text}”`, true);
        setActiveCallIds(new Set(target.pointsTo.filter((id) => !ids.includes(id))));
    };

    const reword = (target: Remark, text: string) => {
        if (text === target.text) return;
        if (answered(target)) return show(ANSWERED, false);
        const edit = retold(migrated(calls), target.id, text);
        replaceCalls(edit.remove, edit.add);
        show('Reworded', true);
    };

    const remove = (target: Remark) => {
        if (answered(target)) return show(ANSWERED, false);
        const edit = removed(migrated(calls), target.id);
        replaceCalls(edit.remove, edit.add);
        setInHand(null);
        show(`Deleted “${target.text}” · its calls stay`, true);
    };

    const merge = (a: string, b: string) => {
        const done = merged(migrated(calls), a, b);
        if (!done) return show(ANSWERED, false);
        replaceCalls(done.edit.remove, done.edit.add);
        setInHand(done.into);
        const [into] = remarksOf(done.edit.add.filter((call) => call.id === done.into));
        const place = into ? placeOfRemark(into, reaches, ground) : WHOLE_PIECE;
        show(`Merged into one remark over ${placeOf(place, bars)} · Enter to reword it`, true);
    };

    // ---- the pen ----

    /** Scroll the desk so that a place is in view, and say where in the lane the view now starts. */
    const reveal = (place: DescribedPlace): number => {
        if (!axis || !scale) return 0;
        const { element } = axis;
        if (place.kind !== 'piece') {
            const x0 = scale.x(place.from);
            const x1 = scale.x(place.to);
            const start = element.scrollLeft;
            if (x0 < start || x1 > start + axis.width) {
                element.scrollTo({ left: Math.max(0, x0 - Math.max(40, (axis.width - (x1 - x0)) / 3)), behavior: 'instant' });
            }
        }
        return element.scrollLeft;
    };

    const open = (mode: Pen['mode'], target: Remark | null = hand) => {
        if (!axis || !scale) return;
        if (mode === 'edit' && !target) return;
        if (mode === 'edit' && target && answered(target)) return show(ANSWERED, false);
        const place = mode === 'edit' && target ? placeOfId(target.id) : placeOfCalls(selection, reaches, ground);
        const start = reveal(place);
        const x0 = place.kind === 'piece' ? start + 8 : scale.x(place.from);
        const words = mode === 'edit' && target ? target.text.length * 9 + 60 : 0;
        const width = Math.min(560, Math.max(300, words, place.kind === 'piece' ? 0 : scale.x(place.to) - x0), axis.width - 16);
        const left = Math.max(start + 8, Math.min(x0, start + axis.width - width - 8));
        setPen({ mode, place, text: mode === 'edit' && target ? target.text : '', left, width });
    };

    const nearby = pen?.mode === 'new' ? near(shown, places, pen.place, new Set(selection)) : [];
    const suggestions = (hand && pen?.mode === 'new' ? [hand, ...nearby.filter((remark) => remark.id !== hand.id)] : nearby).slice(0, 3);

    const write = (event: KeyboardEvent<HTMLInputElement>) => {
        if (!pen) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setPen(null);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            const text = pen.text.trim();
            setPen(null);
            if (text === '') return;
            if (pen.mode === 'edit' && hand) reword(hand, text);
            else say(text);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            lane?.querySelector<HTMLElement>('[data-suggestion]:not(:disabled)')?.focus();
        }
    };

    // ---- the keys ----

    const active = scale !== null && pen === null;
    const gesture = hand ? gestureOf(remarks, hand, selection, reaches, ground) : null;
    const notOnAButton = (event: globalThis.KeyboardEvent) =>
        event.target instanceof Element && event.target.closest('button, [role="button"], [role="combobox"]') !== null;

    useHotkeys('d', () => open('new'), { enabled: active, preventDefault: true });
    useHotkeys(
        'a',
        () => {
            if (!hand || !gesture) return;
            if (gesture.kind === 'take') takeOut(hand, gesture.ids);
            else addTo(hand.id);
        },
        { enabled: active && hand !== null, preventDefault: true },
    );
    useHotkeys('enter', () => open('edit'), {
        enabled: active && hand !== null,
        preventDefault: true,
        ignoreEventWhen: notOnAButton,
    });
    useHotkeys('escape', () => setInHand(null), { enabled: active && hand !== null });

    // ---- pointing and dragging in the lane ----

    const pressOn = (event: PointerEvent, remark: Remark) => {
        if (event.button !== 0) return;
        event.preventDefault();
        setPress({ id: remark.id, x: event.clientX, y: event.clientY, moving: false });
    };

    const pointerMove = (event: PointerEvent) => {
        if (!press) return;
        if (!press.moving) {
            if (Math.hypot(event.clientX - press.x, event.clientY - press.y) <= PULL) return;
            // Captured only now: captured on the press, the click that ends it would be the lane's.
            lane?.setPointerCapture(event.pointerId);
            setPress({ ...press, moving: true });
        }
        setGhost({ x: event.clientX, y: event.clientY });
        const under = document
            .elementsFromPoint(event.clientX, event.clientY)
            .map((element) => element.closest<HTMLElement>('[data-remark]')?.dataset.remark)
            .find((id) => id !== undefined && id !== press.id);
        setDrop(under ?? null);
    };

    const release = () => {
        if (press) {
            setPress(null);
            setGhost(null);
            setDrop(null);
            if (press.moving) {
                quietUntil.current = performance.now() + 300;
                if (drop) merge(press.id, drop);
            }
        }
    };

    const pressed = press?.moving ? remarks.find((remark) => remark.id === press.id) : undefined;

    /**
     * Where a remark rises over the desk: over each of its calls made here, or, where none of them
     * is, over the whole of it.
     */
    const bandsOf = (id: string | null): Stretch[] => {
        const at = drawn.find(({ remark }) => remark.id === id);
        if (!at) return [];
        const marks = at.marks.filter((mark) => mark.here);
        return marks.length > 0 ? marks : [at];
    };
    const bands = [
        ...bandsOf(hand?.id ?? null).map((stretch) => ({ ...stretch, of: hand?.id ?? '', opacity: 0.06 })),
        ...(over === hand?.id ? [] : bandsOf(over).map((stretch) => ({ ...stretch, of: over ?? '', opacity: 0.04 }))),
    ];

    /** The room the lane takes at the foot of the window: none where it has no desk to follow. */
    const room = axis && scale ? height + 1 : 0;

    return (
        <>
            {/* In the page, the room the lane takes, so that the end of the desk can be scrolled
                out from behind it. */}
            <Box data-remark-room sx={{ height: room }} />
            <Box
                ref={setLane}
                data-remark-lane
                onPointerMove={pointerMove}
                onPointerUp={release}
                onPointerCancel={release}
                sx={{
                    position: 'fixed',
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: room,
                    // Over the desk's own overlays, under the aspect menu.
                    zIndex: 6,
                    bgcolor: 'background.paper',
                    borderTop: room > 0 ? 1 : 0,
                    borderColor: 'divider',
                    userSelect: 'none',
                    cursor: press?.moving ? 'grabbing' : undefined,
                }}
            >
                {/* The remarks, in a scroller of their own kept where the desk's is: a scroller, so
                    that the words of a remark that runs past the left edge stay in view. */}
                <Box
                    ref={rowsLayer}
                    sx={{
                        position: 'absolute',
                        top: 0,
                        left: axis?.left ?? 0,
                        width: axis?.width ?? 0,
                        height,
                        overflow: 'hidden',
                        display: axis && scale ? undefined : 'none',
                    }}
                >
                    <Box
                        onClick={(event) => {
                            if (event.target === event.currentTarget && performance.now() >= quietUntil.current) setInHand(null);
                        }}
                        sx={{ position: 'relative', width: (axis?.span ?? 0) + (axis?.width ?? 0), height: '100%' }}
                    >
                        {drawn.map(({ remark, x0, x1, marks }) => {
                            const top = 3 + (rows.get(remark.id) ?? 0) * ROW;
                            const on = remark.id === hand?.id;
                            const target = remark.id === drop;
                            /** Of a call selected on the desk: the remark that speaks of it. */
                            const picked = marks.some((mark) => activeCallIds.has(mark.id));
                            const dark = on || target || picked || here.has(remark.id);
                            const of = counted(remark.pointsTo);
                            return (
                                <Box
                                    key={remark.id}
                                    data-remark={remark.id}
                                    title={[remark.text, placeOf(placeOfId(remark.id), bars), ...(of ? [`said of ${of}`] : [])].join('\n')}
                                    onPointerEnter={() => setOver(remark.id)}
                                    onPointerLeave={() => setOver((was) => (was === remark.id ? null : was))}
                                    onPointerDown={(event) => pressOn(event, remark)}
                                    onClick={() => {
                                        if (performance.now() < quietUntil.current) return;
                                        if (on) setInHand(null);
                                        else take(remark);
                                    }}
                                    onDoubleClick={() => {
                                        take(remark);
                                        open('edit', remark);
                                    }}
                                    sx={{
                                        position: 'absolute',
                                        left: x0,
                                        width: x1 - x0,
                                        top,
                                        height: ROW - 1,
                                        cursor: 'pointer',
                                        borderRadius: '2px',
                                        bgcolor: on ? 'action.selected' : target ? 'action.hover' : 'transparent',
                                        color: dark ? 'text.primary' : 'text.disabled',
                                        '&:hover': { color: 'text.primary' },
                                    }}
                                >
                                    {/* Too narrow for a word, a brace alone: its words are in its title. */}
                                    <Box
                                        component="span"
                                        sx={{
                                            // Held at the lane's left edge while the remark runs past it.
                                            position: 'sticky',
                                            left: 0,
                                            display: x1 - x0 < 28 ? 'none' : 'inline-block',
                                            maxWidth: '100%',
                                            boxSizing: 'border-box',
                                            verticalAlign: 'top',
                                            // Under the brace.
                                            mt: '5px',
                                            px: '3px',
                                            fontFamily: WORDS_FAMILY,
                                            fontSize: 15,
                                            lineHeight: `${String(ROW - 7)}px`,
                                            whiteSpace: 'nowrap',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            fontStyle: answered(remark) ? 'italic' : undefined,
                                        }}
                                    >
                                        {remark.text}
                                    </Box>
                                    {/* The brace over the words, pointing up to the stretch it is about:
                                        where it speaks of calls, a bracket over each, joined by a
                                        dotted line. */}
                                    {marks.length === 0 ? (
                                        <Box
                                            aria-hidden
                                            sx={{
                                                position: 'absolute',
                                                left: 0,
                                                right: 0,
                                                top: 1,
                                                height: 4,
                                                border: on ? '1.5px solid' : '1px solid',
                                                borderBottom: 'none',
                                                opacity: dark ? 1 : 0.6,
                                            }}
                                        />
                                    ) : (
                                        <>
                                            {marks.length > 1 && (
                                                <Box
                                                    aria-hidden
                                                    sx={{
                                                        position: 'absolute',
                                                        left: 0,
                                                        right: 0,
                                                        top: 1,
                                                        borderTop: '1px dotted',
                                                        opacity: dark ? 0.7 : 0.4,
                                                    }}
                                                />
                                            )}
                                            {marks.map((mark) => {
                                                const selected = activeCallIds.has(mark.id);
                                                return (
                                                    <Box
                                                        key={mark.id}
                                                        aria-hidden
                                                        data-call-mark={mark.id}
                                                        data-here={mark.here || undefined}
                                                        data-selected={selected || undefined}
                                                        sx={{
                                                            position: 'absolute',
                                                            left: mark.x0 - x0,
                                                            width: mark.x1 - mark.x0,
                                                            top: 1,
                                                            height: 4,
                                                            boxSizing: 'border-box',
                                                            border: `${selected ? '2px' : on ? '1.5px' : '1px'} solid`,
                                                            borderBottom: 'none',
                                                            // A call made on another desk is only where it is.
                                                            opacity: (dark ? 1 : 0.6) * (mark.here ? 1 : 0.45),
                                                        }}
                                                    />
                                                );
                                            })}
                                        </>
                                    )}
                                </Box>
                            );
                        })}
                    </Box>
                </Box>

                {/* What rises over the desk, the bands and the pen: clipped at the desk's edges and
                    nowhere else, and moved with it. `clip` and not `hidden`, which would make this a
                    scroller that cuts the pen off. */}
                <Box
                    sx={{
                        position: 'absolute',
                        top: 0,
                        left: axis?.left ?? 0,
                        width: axis?.width ?? 0,
                        height,
                        overflowX: 'clip',
                        overflowY: 'visible',
                        pointerEvents: 'none',
                        display: axis && scale ? undefined : 'none',
                    }}
                >
                    <Box ref={content} sx={{ position: 'absolute', inset: 0, willChange: 'transform' }}>
                        {/* The remark in hand and the one pointed at, over each of their calls here. */}
                        {axis &&
                            bands.map((band, n) => (
                                <Box
                                    // Two calls of one remark can start at one place.
                                    key={`${band.of} ${String(n)}`}
                                    aria-hidden
                                    data-band={band.of}
                                    sx={{
                                        position: 'absolute',
                                        left: band.x0,
                                        width: Math.max(2, band.x1 - band.x0),
                                        bottom: 0,
                                        height: Math.max(0, axis.rise),
                                        bgcolor: 'text.primary',
                                        opacity: band.opacity,
                                        pointerEvents: 'none',
                                    }}
                                />
                            ))}
                        {pen?.mode === 'new' && pen.place.kind !== 'piece' && scale && axis && (
                            <Box
                                aria-hidden
                                sx={{
                                    position: 'absolute',
                                    left: scale.x(pen.place.from),
                                    width: Math.max(2, scale.x(pen.place.to) - scale.x(pen.place.from)),
                                    bottom: 0,
                                    height: axis.rise,
                                    bgcolor: 'text.primary',
                                    opacity: 0.04,
                                    borderLeft: '1px dashed',
                                    borderRight: '1px dashed',
                                    pointerEvents: 'none',
                                }}
                            />
                        )}
                        {pen && (
                            <Paper
                                elevation={6}
                                onPointerDown={(event) => event.stopPropagation()}
                                sx={{ position: 'absolute', left: pen.left, bottom: 2, width: pen.width, overflow: 'hidden', pointerEvents: 'auto' }}
                            >
                                <Box sx={{ display: 'flex', alignItems: 'center' }}>
                                    <InputBase
                                        autoFocus
                                        fullWidth
                                        value={pen.text}
                                        placeholder={pen.mode === 'new' ? `about ${placeOf(pen.place, bars)}…` : ''}
                                        onChange={(event) => setPen({ ...pen, text: event.target.value })}
                                        onKeyDown={write}
                                        inputProps={{ 'aria-label': pen.mode === 'new' ? 'A new remark' : 'The remark', spellCheck: false }}
                                        sx={{ px: 1.5, py: 0.5, fontFamily: WORDS_FAMILY, fontSize: 18 }}
                                    />
                                    {pen.mode === 'edit' && hand && (
                                        <Tooltip title="Delete the remark; its calls stay">
                                            <IconButton
                                                size="small"
                                                aria-label="Delete the remark"
                                                sx={{ mr: 0.5 }}
                                                onClick={() => {
                                                    setPen(null);
                                                    remove(hand);
                                                }}
                                            >
                                                <DeleteOutline fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                </Box>
                                {suggestions.length > 0 && selection.length > 0 && (
                                    <Box sx={{ borderTop: 1, borderColor: 'divider', pb: 0.5 }}>
                                        <Typography variant="caption" color="text.disabled" sx={{ display: 'block', px: 1.5, pt: 0.5 }}>
                                            or add {counted(selection)} to
                                        </Typography>
                                        {suggestions.map((remark) => {
                                            const has = selection.every((id) => remark.pointsTo.includes(id));
                                            return (
                                                <ButtonBase
                                                    key={remark.id}
                                                    data-suggestion
                                                    disabled={has}
                                                    onClick={() => {
                                                        setPen(null);
                                                        addTo(remark.id);
                                                    }}
                                                    onKeyDown={(event) => {
                                                        const all = [...(lane?.querySelectorAll<HTMLElement>('[data-suggestion]:not(:disabled)') ?? [])];
                                                        const at = all.indexOf(event.currentTarget);
                                                        if (event.key === 'ArrowDown') all[Math.min(all.length - 1, at + 1)]?.focus();
                                                        else if (event.key === 'ArrowUp')
                                                            (at <= 0 ? lane?.querySelector<HTMLElement>('input') : all[at - 1])?.focus();
                                                        else if (event.key === 'Escape') setPen(null);
                                                        else return;
                                                        event.preventDefault();
                                                    }}
                                                    sx={{
                                                        display: 'flex',
                                                        width: '100%',
                                                        justifyContent: 'space-between',
                                                        alignItems: 'baseline',
                                                        gap: 1.5,
                                                        px: 1.5,
                                                        py: 0.5,
                                                        textAlign: 'left',
                                                        '&:hover, &.Mui-focusVisible': { bgcolor: 'action.hover' },
                                                        '&.Mui-disabled': { opacity: 0.5 },
                                                    }}
                                                >
                                                    <Box
                                                        component="span"
                                                        sx={{
                                                            fontFamily: WORDS_FAMILY,
                                                            fontSize: 16,
                                                            whiteSpace: 'nowrap',
                                                            overflow: 'hidden',
                                                            textOverflow: 'ellipsis',
                                                            color: 'text.primary',
                                                        }}
                                                    >
                                                        {remark.text}
                                                    </Box>
                                                    <Typography variant="caption" color="text.disabled" noWrap sx={{ flex: 'none' }}>
                                                        {has ? 'has it' : placeOf(placeOfId(remark.id), bars)}
                                                    </Typography>
                                                </ButtonBase>
                                            );
                                        })}
                                    </Box>
                                )}
                            </Paper>
                        )}
                    </Box>
                </Box>

                {ghost && pressed && (
                    <Box
                        aria-hidden
                        sx={{
                            position: 'fixed',
                            left: ghost.x + 10,
                            top: ghost.y + 10,
                            zIndex: 'tooltip',
                            pointerEvents: 'none',
                            maxWidth: 260,
                            px: 1,
                            py: 0.25,
                            bgcolor: 'background.paper',
                            border: 1,
                            borderColor: 'text.secondary',
                            borderRadius: 1,
                            boxShadow: 3,
                            color: 'text.primary',
                            fontFamily: WORDS_FAMILY,
                            fontSize: 16,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {pressed.text}
                    </Box>
                )}
            </Box>

            <Snackbar
                key={toast?.n}
                open={toast !== null}
                autoHideDuration={4000}
                onClose={(_, reason) => {
                    if (reason !== 'clickaway') setToast(null);
                }}
                message={toast?.text}
                // Over the lane, not over the remark it speaks of.
                sx={{ bottom: { xs: room + 8, sm: room + 16 } }}
                action={
                    toast?.undo && (
                        <Button
                            color="inherit"
                            size="small"
                            onClick={() => {
                                undo();
                                setToast(null);
                            }}
                        >
                            Undo
                        </Button>
                    )
                }
            />
        </>
    );
};

