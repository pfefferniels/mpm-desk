import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';
import type { Call } from '../../../model/Work';
import { deskOfCall } from '../../transformerAliases';
import { remarksOf, type Remark } from '../document';
import { placeOfRemark, type Ground, type Reach } from '../place';
import { TEXT_CALLS, type Side } from '../sides';

/**
 * What the remark lane works out before it changes anything: the remarks already said near the
 * place a selection of calls is about, and what adding calls to a remark does besides.
 */

const overlap = (a: { from: number; to: number }, b: { from: number; to: number }) =>
    Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));

/**
 * The remarks already said near a place, nearest first: those that point to one of the calls,
 * then those within or around the place, then those that only overlap it, by how much. Remarks
 * on the whole piece are near only a place that is the whole piece.
 *
 * @param places where each remark is, by its id (`placesOf`).
 */
export const near = (
    remarks: readonly Remark[],
    places: ReadonlyMap<string, DescribedPlace>,
    place: DescribedPlace,
    ids: ReadonlySet<string>,
): Remark[] =>
    remarks
        .flatMap((remark) => {
            const shared = remark.pointsTo.some((id) => ids.has(id));
            const at = places.get(remark.id);
            if (!at || at.kind === 'piece')
                return place.kind === 'piece' || shared ? [{ remark, score: shared ? 4 : 0.5 }] : [];
            const met = place.kind === 'piece' ? 0 : overlap(place, at);
            if (!shared && met <= 0) return [];
            const union = Math.max(place.to, at.to) - Math.min(place.from, at.from) || 1;
            const nested =
                place.kind !== 'piece' &&
                ((place.from >= at.from && place.to <= at.to) || (at.from >= place.from && at.to <= place.to));
            return [{ remark, score: (shared ? 4 : 0) + (nested ? 2 : 1) + met / union }];
        })
        .sort((a, b) => b.score - a.score)
        .map(({ remark }) => remark);

/** What adding calls to a remark does besides: calls taken from other remarks, the remark moved. */
export interface Effects {
    /** The calls it does not point to yet. */
    fresh: string[];
    /** Of those, what each other remark that pointed to them gives up. */
    moved: ReadonlyMap<string, string[]>;
    /**
     * Where it is once it points to them too, where that is somewhere else: a remark is where its
     * calls are. None for a remark on no place yet, which is only now put somewhere.
     */
    now: DescribedPlace | null;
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
    const before = placeOfRemark(target, reaches, ground);
    const after = placeOfRemark({ about: target.about, pointsTo: [...target.pointsTo, ...fresh] }, reaches, ground);
    const now =
        before.kind !== 'piece' && (after.kind !== before.kind || after.from !== before.from || after.to !== before.to)
            ? after
            : null;
    return { fresh, moved, now };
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
