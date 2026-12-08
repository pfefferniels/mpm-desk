import type { DescribedPlace } from '../../fitting/transformers/description/Describe';
import type { Remark } from './document';

/**
 * Where a remark is.
 *
 * A remark said of calls made by hand holds no place of its own: it is where those calls act, as
 * the last run placed them, and it moves with them when they are redrawn, added or taken out.
 * Only a remark drawn on the describe desk holds a place, the notes, the passage or the arrow the
 * reader drew it over, which is what the expert is asked about. It is where it was drawn until it
 * points to calls that name a place; on the describe desk it is drawn as it was drawn all the
 * same, an arrow saying more than the stretch its calls cover (`drawnAt`).
 */

/** Where a call acts, as the last run reported it, in ticks: `to` is null where it names a date. */
export type Reach = { from: number; to: number | null } | null;

/** The onsets of the score, ascending and each once, and where the piece ends. */
export interface Ground {
    onsets: readonly number[];
    end: number;
}

/** The ground of some notes of the score. */
export const groundOf = (notes: readonly { date: number; duration: number }[]): Ground => ({
    onsets: [...new Set(notes.map((note) => note.date))].sort((a, b) => a - b),
    end: notes.reduce((end, note) => Math.max(end, note.date + note.duration), 0),
});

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

/** Where one call acts, in ticks. */
interface CallSpan {
    id: string;
    from: number;
    to: number;
}

/**
 * Where each of some calls acts, in the order given: a call placed at a date reaches to the next
 * onset, and one that names no place is left out.
 */
export const spansOfCalls = (ids: Iterable<string>, reaches: ReadonlyMap<string, Reach>, ground: Ground): CallSpan[] =>
    [...ids].flatMap((id) => {
        const reach = reaches.get(id);
        if (!reach) return [];
        const to = reach.to === null || reach.to <= reach.from ? nextOnset(ground, reach.from) : reach.to;
        return [{ id, from: reach.from, to }];
    });

/**
 * The place some calls are about: from the first to the last of them, a call placed at a date
 * reaching to the next onset; the whole piece where none of them names a place.
 */
export const placeOfCalls = (
    ids: Iterable<string>,
    reaches: ReadonlyMap<string, Reach>,
    ground: Ground,
): DescribedPlace => {
    const spans = spansOfCalls(ids, reaches, ground);
    if (spans.length === 0) return WHOLE_PIECE;
    return {
        kind: 'span',
        from: Math.floor(Math.min(...spans.map((span) => span.from))),
        to: Math.ceil(Math.max(...spans.map((span) => span.to))),
        notes: [],
    };
};

/**
 * Where a remark is: where the calls it points to act; where none of them names a place, where
 * it was drawn; and the whole piece where it was drawn nowhere.
 */
export const placeOfRemark = (
    remark: Pick<Remark, 'about' | 'pointsTo'>,
    reaches: ReadonlyMap<string, Reach>,
    ground: Ground,
): DescribedPlace => {
    const pointed = placeOfCalls(remark.pointsTo, reaches, ground);
    return pointed.kind === 'piece' ? (remark.about ?? WHOLE_PIECE) : pointed;
};

/**
 * Where a remark is drawn on the describe desk: as it was drawn, where it was drawn over some
 * place; otherwise where it is. A drawing of the whole piece says nothing of where.
 */
export const drawnAt = (
    remark: Pick<Remark, 'about' | 'pointsTo'>,
    reaches: ReadonlyMap<string, Reach>,
    ground: Ground,
): DescribedPlace => (remark.about && remark.about.kind !== 'piece' ? remark.about : placeOfRemark(remark, reaches, ground));

/** Where each remark is, by its id. */
export const placesOf = (
    remarks: readonly Remark[],
    reaches: ReadonlyMap<string, Reach>,
    ground: Ground,
): Map<string, DescribedPlace> => new Map(remarks.map((remark) => [remark.id, placeOfRemark(remark, reaches, ground)]));
