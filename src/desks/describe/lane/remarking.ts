import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';
import type { Call } from '../../../model/Work';
import { deskOfCall } from '../../transformerAliases';
import { remarksOf, type Remark } from '../document';
import { TEXT_CALLS, type Side } from '../sides';

/**
 * What the remark lane works out before it changes anything: the place a selection of calls is
 * about, the remarks already said near it, and what adding calls to a remark does besides.
 */

/** Where a call acts, as the last fit reported it, in ticks: `to` is null where it names a date. */
export type Reach = { from: number; to: number | null } | null;

/** The onsets of the score, ascending and each once, and where the piece ends. */
export interface Ground {
    onsets: readonly number[];
    end: number;
}

/** The first onset after a date, or the end of the piece. */
export const nextOnset = ({ onsets, end }: Ground, tick: number): number => {
    let lo = 0;
    let hi = onsets.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (onsets[mid] > tick + 1e-6) hi = mid;
        else lo = mid + 1;
    }
    return onsets[lo] ?? end;
};

export const WHOLE_PIECE: DescribedPlace = { kind: 'piece', from: 0, to: 0, notes: [] };

/**
 * The place some calls are about: from the first to the last of them, a call placed at a date
 * reaching to the next onset; the whole piece where none of them names a place.
 */
export const placeOfCalls = (
    ids: Iterable<string>,
    reaches: ReadonlyMap<string, Reach>,
    ground: Ground,
): DescribedPlace => {
    const spans = [...ids].flatMap((id) => {
        const reach = reaches.get(id);
        if (!reach) return [];
        const to = reach.to === null || reach.to <= reach.from ? nextOnset(ground, reach.from) : reach.to;
        return [{ from: reach.from, to }];
    });
    if (spans.length === 0) return WHOLE_PIECE;
    return {
        kind: 'span',
        from: Math.floor(Math.min(...spans.map((span) => span.from))),
        to: Math.ceil(Math.max(...spans.map((span) => span.to))),
        notes: [],
    };
};

const overlap = (a: { from: number; to: number }, b: { from: number; to: number }) =>
    Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));

/**
 * The remarks already said near a place, nearest first: those that point to one of the calls,
 * then those within or around the place, then those that only overlap it, by how much. Remarks
 * on the whole piece are near only a place that is the whole piece.
 */
export const near = (remarks: readonly Remark[], place: DescribedPlace, ids: ReadonlySet<string>): Remark[] =>
    remarks
        .flatMap((remark) => {
            const shared = remark.pointsTo.some((id) => ids.has(id));
            if (remark.about.kind === 'piece')
                return place.kind === 'piece' || shared ? [{ remark, score: shared ? 4 : 0.5 }] : [];
            const met = place.kind === 'piece' ? 0 : overlap(place, remark.about);
            if (!shared && met <= 0) return [];
            const union = Math.max(place.to, remark.about.to) - Math.min(place.from, remark.about.from) || 1;
            const nested =
                place.kind !== 'piece' &&
                ((place.from >= remark.about.from && place.to <= remark.about.to) ||
                    (remark.about.from >= place.from && remark.about.to <= place.to));
            return [{ remark, score: (shared ? 4 : 0) + (nested ? 2 : 1) + met / union }];
        })
        .sort((a, b) => b.score - a.score)
        .map(({ remark }) => remark);

/** What adding calls to a remark does besides: calls taken from other remarks, its passage widened. */
export interface Effects {
    /** The calls it does not point to yet. */
    fresh: string[];
    /** Of those, what each other remark that pointed to them gives up. */
    moved: ReadonlyMap<string, string[]>;
    /** Its passage, where it must widen to take them in. */
    grown: DescribedPlace | null;
}

export const effectsOf = (
    remarks: readonly Remark[],
    target: Pick<Remark, 'id' | 'about' | 'pointsTo'>,
    ids: Iterable<string>,
    reaches: ReadonlyMap<string, Reach>,
    ground: Ground,
): Effects => {
    const fresh = [...ids].filter((id) => !target.pointsTo.includes(id));
    const moved = new Map<string, string[]>();
    for (const remark of remarks) {
        if (remark.id === target.id) continue;
        const given = fresh.filter((id) => remark.pointsTo.includes(id));
        if (given.length > 0) moved.set(remark.id, given);
    }
    const place = placeOfCalls(fresh, reaches, ground);
    const { about } = target;
    const grown =
        about.kind === 'span' && place.kind !== 'piece' && (place.from < about.from || place.to > about.to)
            ? { ...about, from: Math.min(place.from, about.from), to: Math.max(place.to, about.to) }
            : null;
    return { fresh, moved, grown };
};

/**
 * What A does with the selection, for the remark in hand: adds what it does not point to yet;
 * takes out what is selected where that is only some of what it points to; or nothing, where
 * the selection is exactly what it points to (taking a remark in hand selects its calls).
 */
type Gesture = { kind: 'add'; effects: Effects } | { kind: 'take'; ids: string[] } | null;

export const gestureOf = (
    remarks: readonly Remark[],
    target: Remark,
    selection: readonly string[],
    reaches: ReadonlyMap<string, Reach>,
    ground: Ground,
): Gesture => {
    if (selection.length === 0) return null;
    const effects = effectsOf(remarks, target, selection, reaches, ground);
    if (effects.fresh.length > 0) return { kind: 'add', effects };
    return selection.length < target.pointsTo.length ? { kind: 'take', ids: [...selection] } : null;
};

/**
 * Rows for the lane, by where each remark is drawn: each on the first row where it clears what is
 * there already, the longer of two that start together first.
 */
export const rowsOf = (spans: readonly { id: string; x0: number; x1: number }[], gap = 4): Map<string, number> => {
    const ends: number[] = [];
    const rows = new Map<string, number>();
    for (const span of [...spans].sort((a, b) => a.x0 - b.x0 || b.x1 - a.x1)) {
        let row = ends.findIndex((end) => end + gap <= span.x0);
        if (row === -1) row = ends.length;
        ends[row] = span.x1;
        rows.set(span.id, row);
    }
    return rows;
};

/** The desks where the calls a remark points to were made, by the names `deskOfCall` gives. */
export const desksOf = (calls: readonly Call[], id: string | null): ReadonlySet<string> => {
    const remark = id === null ? undefined : remarksOf(calls).find((each) => each.id === id);
    if (!remark) return new Set();
    const byId = new Map(calls.map((call) => [call.id, call]));
    return new Set(remark.pointsTo.flatMap((each) => deskOfCall(byId.get(each)?.name ?? '', true) ?? []));
};

/**
 * The side of the work a desk is on: the base text where the desk makes the calls that settle it
 * (Base Text, the corrections desk), and the interpretation everywhere else.
 */
export const sideOfDesk = (desk: string): Side =>
    [...TEXT_CALLS].some((name) => deskOfCall(name, true) === desk) ? 'text' : 'interpretation';
