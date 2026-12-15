import type { Call } from '../../../model/Work';
import { byHand, type Remark } from '../document';
import { placeOfRemark, spansOfCalls, type Ground, type Reach } from '../place';

/**
 * Where the board puts everything: each remark a box over the stretch it is about, holding its
 * calls as badges; each call made by hand that no remark speaks of a badge of its own, loose, at
 * where it acts.
 *
 * Laid out here rather than by the browser, so that every badge and box has a place a test can
 * read, and so that boxes can be packed against each other: a box is never narrower than two
 * badges, and so often wider than its stretch.
 *
 * Top to bottom: the loose badges, in as many rows as they need; then the boxes. Left to right:
 * a gutter for making a new remark and for the remarks on the whole piece, then the bars, at the
 * desk's scale.
 */

export const BADGE_WIDTH = 84;
export const BADGE_HEIGHT = 20;
const BADGE_GAP = 4;
/** Inside a box, around its words and its badges. */
const PAD = 6;
/** A box's words. */
const HEAD = 18;
/** Between boxes, and between the loose badges and the boxes. */
const GAP = 6;

/** The narrowest box: two badges side by side. */
const NARROWEST = 2 * BADGE_WIDTH + BADGE_GAP + 2 * PAD;
/** Left of the bars, where the remarks on the whole piece are. */
export const GUTTER = NARROWEST + 2 * GAP;
/** The place in the gutter, over those remarks, where calls are dropped to make a new remark. */
const NEW_HEIGHT = 44;

/** A badge in a box, from the box's top left. */
export interface Badge {
    id: string;
    /** Made by the expert from the remark's words, and so not to be moved. */
    owned: boolean;
    x: number;
    y: number;
}

export interface BoardBox {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    /** The stretch the remark is about, from the box's left edge; none for the whole piece. */
    span: { x0: number; x1: number } | null;
    badges: Badge[];
}

/** A call no remark speaks of, from the board's top left. */
interface Loose {
    id: string;
    x: number;
    y: number;
}

interface BoardLayout {
    /** Where calls are dropped to make a new remark, from the board's top left. */
    fresh: { x: number; y: number; width: number; height: number };
    loose: Loose[];
    /** How tall the loose badges are, together: where the boxes start. */
    looseHeight: number;
    boxes: BoardBox[];
    width: number;
    height: number;
}

interface LayoutInput {
    remarks: readonly Remark[];
    /** The document's calls. */
    calls: readonly Call[];
    reaches: ReadonlyMap<string, Reach>;
    ground: Ground;
    /** From ticks to the board's pixels, the gutter included. */
    x: (tick: number) => number;
    /** Which of the calls no remark speaks of are drawn, loose; every one where omitted. */
    free?: (call: Call) => boolean;
}

const ROW = BADGE_HEIGHT + BADGE_GAP;

/** Badges in lines of as many as fit: where each is, and how tall they are together. */
const grid = (count: number, width: number) => {
    const columns = Math.max(1, Math.floor((width - 2 * PAD + BADGE_GAP) / (BADGE_WIDTH + BADGE_GAP)));
    const lines = Math.max(1, Math.ceil(count / columns));
    return {
        at: (n: number) => ({
            x: PAD + (n % columns) * (BADGE_WIDTH + BADGE_GAP),
            y: PAD + HEAD + Math.floor(n / columns) * ROW,
        }),
        height: PAD + HEAD + lines * ROW - BADGE_GAP + PAD,
    };
};

/**
 * The lowest top at which a box clears every box placed already that it would stand beside:
 * at the top, or just under one of them.
 */
const settle = (placed: readonly BoardBox[], x: number, width: number, height: number): number => {
    const beside = placed.filter((box) => box.x < x + width + GAP && x < box.x + box.width + GAP);
    const tops = [0, ...beside.map((box) => box.y + box.height + GAP)].sort((a, b) => a - b);
    return tops.find((top) => beside.every((box) => top + height + GAP <= box.y || box.y + box.height + GAP <= top)) ?? 0;
};

export const layOut = ({ remarks, calls, reaches, ground, x, free: shown = () => true }: LayoutInput): BoardLayout => {
    const held = new Set(calls.map((call) => call.id));
    const madeByHand = byHand(calls);
    const from = (id: string) => reaches.get(id)?.from ?? Infinity;
    const end = x(ground.end);

    // The loose badges, each where its call begins, in rows: a call that names no place is not on
    // a timeline, and is left out.
    const pointed = new Set(remarks.flatMap((remark) => remark.pointsTo));
    const free = spansOfCalls(
        madeByHand.filter((call) => !pointed.has(call.id) && shown(call)).map((call) => call.id),
        reaches,
        ground,
    ).sort((a, b) => a.from - b.from);
    const ends: number[] = [];
    const loose = free.map(({ id, from: tick }): Loose => {
        const left = x(tick);
        let row = ends.findIndex((last) => last + BADGE_GAP <= left);
        if (row === -1) row = ends.length;
        ends[row] = left + BADGE_WIDTH;
        return { id, x: left, y: GAP + row * ROW };
    });
    const looseHeight = GAP + Math.max(1, ends.length) * ROW - BADGE_GAP + GAP;

    // The boxes: each over its place, as wide as that or two badges, whichever is wider.
    const drawn = remarks.map((remark) => {
        const ids = [
            ...remark.pointsTo.filter((id) => held.has(id)).sort((a, b) => from(a) - from(b)),
            ...remark.calls.filter((id) => held.has(id)),
        ];
        const owned = new Set(remark.calls);
        const place = placeOfRemark(remark, reaches, ground);
        if (place.kind === 'piece') return { remark, ids, owned, at: null };
        const x0 = x(place.from);
        return { remark, ids, owned, at: { x0, x1: Math.max(x0 + 2, x(place.to)) } };
    });

    const boxOf = (
        { remark, ids, owned }: (typeof drawn)[number],
        left: number,
        width: number,
        span: BoardBox['span'],
    ): Omit<BoardBox, 'y'> => {
        const { at, height } = grid(ids.length, width);
        return { id: remark.id, x: left, width, height, span, badges: ids.map((id, n) => ({ id, owned: owned.has(id), ...at(n) })) };
    };

    const boxes: BoardBox[] = [];
    // On the whole piece: one under the other in the gutter, under where a new remark is made.
    let gutterTop = NEW_HEIGHT + GAP;
    for (const each of drawn.filter(({ at }) => at === null)) {
        const box = boxOf(each, GAP, NARROWEST, null);
        boxes.push({ ...box, y: gutterTop });
        gutterTop += box.height + GAP;
    }
    // Over the bars: from the left, the wider of two that start together first, each as high as it clears.
    const timed = drawn
        .flatMap((each) => (each.at ? [{ ...each, at: each.at }] : []))
        .sort((a, b) => a.at.x0 - b.at.x0 || b.at.x1 - a.at.x1);
    const placed: BoardBox[] = [];
    for (const each of timed) {
        const width = Math.max(NARROWEST, each.at.x1 - each.at.x0);
        const box = boxOf(each, each.at.x0, width, { x0: 0, x1: each.at.x1 - each.at.x0 });
        const y = settle(placed, box.x, box.width, box.height);
        placed.push({ ...box, y });
    }
    boxes.push(...placed);

    const shifted = boxes.map((box) => ({ ...box, y: box.y + looseHeight + GAP }));
    return {
        fresh: { x: GAP, y: looseHeight + GAP, width: NARROWEST, height: NEW_HEIGHT },
        loose,
        looseHeight,
        boxes: shifted,
        width: Math.max(end, ...shifted.map((box) => box.x + box.width), ...loose.map((badge) => badge.x + BADGE_WIDTH)) + GAP,
        height: Math.max(looseHeight, ...shifted.map((box) => box.y + box.height)) + GAP,
    };
};
