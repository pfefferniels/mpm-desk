import { DeleteOutline } from '@mui/icons-material';
import { Box, Button, ButtonBase, IconButton, InputBase, Paper, Snackbar, Tooltip, Typography } from '@mui/material';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useHotkeys } from 'react-hotkeys-hook';
import type { Alignment } from '../../../fitting/alignment';
import type { CallOutcome } from '../../../fitting/fit';
import { PULSES_PER_QUARTER, PULSES_PER_WHOLE } from '../../../fitting/ppq';
import { bars as barsOfScore } from '../../../fitting/timeSignature';
import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';
import { useCallSelection } from '../../../hooks/CallSelection';
import { useWorkDocument } from '../../../hooks/WorkDocument';
import { usePhysicalZoom, useSymbolicZoom } from '../../../hooks/ZoomProvider';
import { deskOfCall } from '../../transformerAliases';
import {
    byHand,
    merged,
    migrated,
    placed,
    pointed,
    remarkCall,
    remarksOf,
    removed,
    retold,
    saidOf,
    type Remark,
} from '../document';
import { DESCRIBED, WORDS_FAMILY } from '../roll/tones';
import { passes, SIDE_NAMES, sidesOf, type Side } from '../sides';
import { countedOf, placeOf } from '../words';
import {
    effectsOf,
    gestureOf,
    near,
    placeOfCalls,
    rowsOf,
    sideOfDesk,
    WHOLE_PIECE,
    type Effects,
    type Ground,
    type Reach,
} from './remarking';

/**
 * The remarks of the document, written in a line above whichever desk is open, each over the
 * place it is about: the margin of the score, at the desk's own time scale.
 *
 * One gesture, made from any desk: select some calls and press D, and say in a line what they
 * are. The words become a remark over the place those calls act on, pointing to them; or they
 * go to a remark already said there, which the pen offers. A remark clicked in the lane is
 * taken in hand: A adds what is selected to it, or takes it out, Enter rewords it, its ends are
 * dragged, and dropped on another remark the two become one.
 *
 * It finds the desk by what the desk's scroller says of itself (`useScrollRegistration`): the
 * domain of its axis, and where on it tick zero is. A desk with no such scroller has no lane.
 * The lane is not a scroller of its own: it follows the desk's.
 *
 * Remarks the expert made into calls are shown, and calls can be pointed to them, but their
 * words, their place and whether they stand are changed on the describe desk, where what was
 * made of them is.
 *
 * Over Base Text and the corrections desk it shows the remarks on the base text, over every other
 * desk those on the interpretation (`sides.ts`); a switch at the end of its last line shows the
 * others as well, until another desk is opened. The remark in hand is shown wherever it is on.
 */

/** The height of a row of remarks, and of the line that says what the keys do. */
const ROW = 22;
const HINT = 18;
/** A remark's ends move by half a beat. */
const SNAP = PULSES_PER_QUARTER / 2;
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
    /** From the lane's top to the scroller's bottom: how far a band below the lane reaches. */
    depth: number;
    /** How far the desk scrolls. */
    span: number;
}

const axisOf = (lane: HTMLElement): DeskAxis | null => {
    const element = lane.parentElement?.querySelector<HTMLElement>('[data-scroll-domain]');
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
        depth: Math.round(box.bottom - own.top),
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
        a.depth === b.depth &&
        a.span === b.span);

/**
 * The scroller of the desk below the lane, measured again whenever what is below changes: a desk
 * opened, a plot switched, the window resized, the zoom.
 */
const useDeskAxis = (lane: HTMLElement | null, zoom: number): DeskAxis | null => {
    const [axis, setAxis] = useState<DeskAxis | null>(null);
    useEffect(() => {
        const parent = lane?.parentElement;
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
        soon();
        return () => {
            cancelAnimationFrame(frame);
            mutations.disconnect();
            sizes?.disconnect();
            window.removeEventListener('resize', soon);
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

interface Drag {
    id: string;
    which: 'from' | 'to';
    about: DescribedPlace;
    moved: boolean;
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

const remarksCounted = (n: number) => `${String(n)} ${n === 1 ? 'remark' : 'remarks'}`;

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
    const [drag, setDrag] = useState<Drag | null>(null);
    const [press, setPress] = useState<Press | null>(null);
    const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
    const [drop, setDrop] = useState<string | null>(null);
    const [toast, setToast] = useState<Toast | null>(null);
    /** A click that ends a drag is not a click. */
    const quietUntil = useRef(0);

    /** The remarks on the other side of the work are shown as well. */
    const [everything, setEverything] = useState(false);

    // A pen left open on another desk is put away, and the remarks are those of the desk opened.
    const [penDesk, setPenDesk] = useState(desk);
    if (penDesk !== desk) {
        setPenDesk(desk);
        setPen(null);
        setEverything(false);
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

    const ground = useMemo<Ground>(
        () => ({ onsets: [...new Set(alignment.allNotes.map((note) => note.date))].sort((a, b) => a - b), end: alignment.end }),
        [alignment],
    );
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
    const madeByHand = useMemo(() => new Map(byHand(calls).map((call) => [call.id, call])), [calls]);
    const hand = remarks.find((remark) => remark.id === inHand) ?? null;

    const side = sideOfDesk(desk);
    const other: Side = side === 'text' ? 'interpretation' : 'text';
    /** The remarks on the other side of the work alone, which the desk leaves out unless asked. */
    const aside = useMemo(() => {
        const sides = (remark: Remark) => sidesOf(remark, (id) => madeByHand.get(id)?.name);
        return new Set(remarks.filter((remark) => !passes(side, sides(remark))).map((remark) => remark.id));
    }, [remarks, madeByHand, side]);
    /** The remarks drawn: the desk's, the others where asked for, and the one in hand. */
    const shown = useMemo(
        () => (everything ? remarks : remarks.filter((remark) => !aside.has(remark.id) || remark.id === inHand)),
        [remarks, aside, everything, inHand],
    );
    /** How many of those the switch at the end of the last line shows or hides. */
    const asideCount = [...aside].filter((id) => id !== inHand).length;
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

    /** Remarks that point to a call of the open desk. */
    const here = useMemo(() => {
        const byId = new Map(calls.map((call) => [call.id, call]));
        return new Set(
            remarks
                .filter((remark) =>
                    remark.pointsTo.some((id) => {
                        const call = byId.get(id);
                        return call !== undefined && deskOfCall(call.name, true) === desk;
                    }),
                )
                .map((remark) => remark.id),
        );
    }, [calls, remarks, desk]);

    // Where each remark is drawn, the one whose end is being dragged where it is being dragged.
    const drawn = useMemo(() => {
        if (!scale) return [];
        return shown.flatMap((remark) => {
            const about = drag?.id === remark.id ? drag.about : remark.about;
            if (about.kind === 'piece') return [];
            const x0 = scale.x(about.from);
            const x1 = Math.max(x0 + 6, scale.x(about.to));
            return [{ remark, about, x0, x1 }];
        });
    }, [shown, scale, drag]);
    const rows = useMemo(() => rowsOf(drawn.map(({ remark, x0, x1 }) => ({ id: remark.id, x0, x1 }))), [drawn]);
    const rowCount = Math.max(1, ...[...rows.values()].map((row) => row + 1));
    const height = rowCount * ROW + 6 + HINT;

    // ---- what is done, each one edit and one step of undo ----

    const show = (text: string, canUndo: boolean) => setToast((last) => ({ text, undo: canUndo, n: (last?.n ?? 0) + 1 }));

    const besides = (effects: Effects) => [
        ...[...effects.moved.keys()].map((id) => `taken from “${remarks.find((remark) => remark.id === id)?.text ?? '?'}”`),
        ...(effects.grown ? [`now ${placeOf(effects.grown, bars)}`] : []),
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
        const effects = effectsOf(remarks, { id, about: WHOLE_PIECE, pointsTo: [] }, selection, reaches, ground);
        const edit = saidOf(migrated(calls), remarkCall(id, text, place, new Date().toISOString()), selection);
        replaceCalls(edit.remove, edit.add);
        show([`Said of ${placeOf(place, bars)}`, ...besides(effects)].join(' · '), true);
        setInHand(id);
    };

    const addTo = (id: string) => {
        const target = remarks.find((remark) => remark.id === id);
        if (!target || selection.length === 0) return;
        const effects = effectsOf(remarks, target, selection, reaches, ground);
        if (effects.fresh.length === 0) return;
        const edit = pointed(migrated(calls), id, { add: effects.fresh, ...(effects.grown && { about: effects.grown }) });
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

    const move = (target: Remark, about: DescribedPlace) => {
        if (answered(target)) return show(ANSWERED, false);
        const edit = placed(migrated(calls), target.id, about);
        replaceCalls(edit.remove, edit.add);
        show(`Moved to ${placeOf(about, bars)}`, true);
    };

    const merge = (a: string, b: string) => {
        const done = merged(migrated(calls), a, b);
        if (!done) return show(ANSWERED, false);
        replaceCalls(done.edit.remove, done.edit.add);
        setInHand(done.into);
        const [into] = remarksOf(done.edit.add.filter((call) => call.id === done.into));
        show(`Merged into one remark over ${placeOf(into?.about ?? WHOLE_PIECE, bars)} · Enter to reword it`, true);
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
        const place = mode === 'edit' && target ? target.about : placeOfCalls(selection, reaches, ground);
        const start = reveal(place);
        const x0 = place.kind === 'piece' ? start + 8 : scale.x(place.from);
        const words = mode === 'edit' && target ? target.text.length * 9 + 60 : 0;
        const width = Math.min(560, Math.max(300, words, place.kind === 'piece' ? 0 : scale.x(place.to) - x0), axis.width - 16);
        const left = Math.max(start + 8, Math.min(x0, start + axis.width - width - 8));
        setPen({ mode, place, text: mode === 'edit' && target ? target.text : '', left, width });
    };

    const nearby = pen?.mode === 'new' ? near(shown, pen.place, new Set(selection)) : [];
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

    const tickAt = (clientX: number) => {
        const layer = content.current;
        if (!layer || !scale) return 0;
        return scale.tick(clientX - layer.getBoundingClientRect().left);
    };

    const grab = (event: PointerEvent, which: Drag['which']) => {
        if (!hand || hand.about.kind === 'piece' || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        lane?.setPointerCapture(event.pointerId);
        setDrag({ id: hand.id, which, about: hand.about, moved: false });
    };

    const pressOn = (event: PointerEvent, remark: Remark) => {
        if (event.button !== 0) return;
        event.preventDefault();
        setPress({ id: remark.id, x: event.clientX, y: event.clientY, moving: false });
    };

    const pointerMove = (event: PointerEvent) => {
        if (drag) {
            const tick = Math.round(tickAt(event.clientX) / SNAP) * SNAP;
            const about =
                drag.which === 'from'
                    ? { ...drag.about, from: Math.max(0, Math.min(tick, drag.about.to - SNAP)) }
                    : { ...drag.about, to: Math.min(ground.end, Math.max(tick, drag.about.from + SNAP)) };
            if (about.from !== drag.about.from || about.to !== drag.about.to) setDrag({ ...drag, about, moved: true });
            return;
        }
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
        if (drag) {
            setDrag(null);
            const target = remarks.find((remark) => remark.id === drag.id);
            if (drag.moved && target) {
                quietUntil.current = performance.now() + 300;
                move(target, { ...drag.about, kind: 'span', notes: [] });
            }
        }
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

    // ---- what the keys do now, in one line ----

    const hint = (() => {
        if (pen?.mode === 'new')
            return suggestions.length > 0 && selection.length > 0
                ? 'Enter say it · or pick a remark below to add to it · Esc cancel'
                : 'Enter say it · Esc cancel';
        if (pen) return 'Enter keep the new words · Esc cancel';
        if (hand) {
            const a =
                gesture?.kind === 'add'
                    ? `A add ${counted(gesture.effects.fresh)} to it`
                    : gesture?.kind === 'take'
                      ? `A take ${counted(gesture.ids)} out of it`
                      : 'select calls on any desk, then A adds them';
            const which = hand.about.kind === 'piece' ? `“${hand.text}”, on the whole piece: ` : '';
            if (answered(hand)) return `${which}${a} · its words are the Describe desk’s · Esc let go`;
            return `${which}${a} · Enter reword · drag its ends · drop it on another remark to merge · Esc let go`;
        }
        if (selection.length > 0) return `D describe ${counted(selection)} · or click a remark to work on it`;
        return 'Select calls, then D to describe them · click a remark to work on it';
    })();

    const handAbout = hand && (drag?.id === hand.id ? drag.about : hand.about);

    return (
        <Box
            ref={setLane}
            data-remark-lane
            onPointerMove={pointerMove}
            onPointerUp={release}
            onPointerCancel={release}
            sx={{
                position: 'relative',
                height: axis && scale ? height : 0,
                // Over the desk's own overlays, under the aspect menu.
                zIndex: 6,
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
                    height: height - HINT,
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
                    {drawn.map(({ remark, x0, x1 }) => {
                        const top = 3 + (rows.get(remark.id) ?? 0) * ROW;
                        const on = remark.id === hand?.id;
                        const target = remark.id === drop;
                        const ink = on || target ? DESCRIBED : here.has(remark.id) ? 'text.primary' : 'text.disabled';
                        return (
                            <Box
                                key={remark.id}
                                data-remark={remark.id}
                                title={`${remark.text}\n${placeOf(remark.about, bars)}`}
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
                                    bgcolor: on ? 'rgba(11, 117, 102, 0.1)' : target ? 'action.hover' : 'transparent',
                                    color: ink,
                                    '&:hover': { color: on ? DESCRIBED : 'text.primary' },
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
                                {/* The brace under the words: the stretch it is about. */}
                                <Box
                                    aria-hidden
                                    sx={{
                                        position: 'absolute',
                                        left: 0,
                                        right: 0,
                                        bottom: 2,
                                        height: 4,
                                        border: on ? '1.5px solid' : '1px solid',
                                        borderTop: 'none',
                                        opacity: on || target || here.has(remark.id) ? 1 : 0.6,
                                    }}
                                />
                                {on && remark.about.kind === 'span' && !answered(remark) &&
                                    (['from', 'to'] as const).map((which) => (
                                        <Box
                                            key={which}
                                            data-end={which}
                                            aria-label={which === 'from' ? 'Drag where it begins' : 'Drag where it ends'}
                                            onPointerDown={(event) => grab(event, which)}
                                            onClick={(event) => event.stopPropagation()}
                                            sx={{
                                                position: 'absolute',
                                                top: -2,
                                                bottom: -2,
                                                width: 14,
                                                [which === 'from' ? 'left' : 'right']: -7,
                                                cursor: 'ew-resize',
                                                '&::after': {
                                                    content: '""',
                                                    position: 'absolute',
                                                    left: 5.5,
                                                    top: 4,
                                                    bottom: 4,
                                                    width: 3,
                                                    borderRadius: 1.5,
                                                    bgcolor: DESCRIBED,
                                                },
                                            }}
                                        />
                                    ))}
                            </Box>
                        );
                    })}
                </Box>
            </Box>

            {/* What hangs down over the desk, the bands and the pen: clipped at the desk's edges and
                nowhere else, and moved with it. `clip` and not `hidden`, which would make this a
                scroller that cuts the pen off. */}
            <Box
                sx={{
                    position: 'absolute',
                    top: 0,
                    left: axis?.left ?? 0,
                    width: axis?.width ?? 0,
                    height: height - HINT,
                    overflowX: 'clip',
                    overflowY: 'visible',
                    pointerEvents: 'none',
                    display: axis && scale ? undefined : 'none',
                }}
            >
                <Box ref={content} sx={{ position: 'absolute', inset: 0, willChange: 'transform' }}>
                    {handAbout && handAbout.kind !== 'piece' && scale && axis && (
                        <Box
                            aria-hidden
                            sx={{
                                position: 'absolute',
                                left: scale.x(handAbout.from),
                                width: Math.max(2, scale.x(handAbout.to) - scale.x(handAbout.from)),
                                top: 0,
                                height: axis.depth,
                                bgcolor: DESCRIBED,
                                opacity: 0.06,
                                pointerEvents: 'none',
                            }}
                        />
                    )}
                    {pen?.mode === 'new' && pen.place.kind !== 'piece' && scale && axis && (
                        <Box
                            aria-hidden
                            sx={{
                                position: 'absolute',
                                left: scale.x(pen.place.from),
                                width: Math.max(2, scale.x(pen.place.to) - scale.x(pen.place.from)),
                                top: 0,
                                height: axis.depth,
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
                            sx={{ position: 'absolute', left: pen.left, top: 2, width: pen.width, overflow: 'hidden', pointerEvents: 'auto' }}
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
                                                        color: remark.id === hand?.id ? DESCRIBED : 'text.primary',
                                                    }}
                                                >
                                                    {remark.text}
                                                </Box>
                                                <Typography variant="caption" color="text.disabled" noWrap sx={{ flex: 'none' }}>
                                                    {has ? 'has it' : placeOf(remark.about, bars)}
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

            {axis && scale && (
                <Box
                    sx={{
                        position: 'absolute',
                        left: axis.left + 6,
                        width: Math.max(0, axis.width - 12),
                        bottom: 0,
                        height: HINT,
                        display: 'flex',
                        typography: 'caption',
                        lineHeight: `${String(HINT)}px`,
                        color: 'text.secondary',
                    }}
                >
                    {/* First, where the aspect menu that floats over the desk's right edge never is. */}
                    {asideCount > 0 && (
                        <>
                            <ButtonBase
                                data-sides
                                aria-pressed={everything}
                                title={
                                    everything
                                        ? `Show only the remarks on ${SIDE_NAMES[side]} over this desk`
                                        : `Show the remarks on ${SIDE_NAMES[other]} over this desk as well`
                                }
                                onClick={() => setEverything(!everything)}
                                sx={{
                                    flex: 'none',
                                    font: 'inherit',
                                    color: 'inherit',
                                    textDecoration: 'underline dotted',
                                    textUnderlineOffset: 2,
                                    '&:hover, &.Mui-focusVisible': { color: 'text.primary', textDecoration: 'underline' },
                                }}
                            >
                                {`${everything ? 'hide' : 'show'} ${remarksCounted(asideCount)} on ${SIDE_NAMES[other]}`}
                            </ButtonBase>
                            <Box component="span" aria-hidden sx={{ flex: 'none', px: 0.75 }}>
                                ·
                            </Box>
                        </>
                    )}
                    <Typography variant="caption" noWrap sx={{ flex: '1 1 auto', minWidth: 0, lineHeight: 'inherit', color: 'inherit' }}>
                        {hint}
                    </Typography>
                </Box>
            )}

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
                        border: `1px solid ${DESCRIBED}`,
                        borderRadius: 1,
                        boxShadow: 3,
                        color: DESCRIBED,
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

            <Snackbar
                key={toast?.n}
                open={toast !== null}
                autoHideDuration={4000}
                onClose={(_, reason) => {
                    if (reason !== 'clickaway') setToast(null);
                }}
                message={toast?.text}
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
        </Box>
    );
};

