import type { Alignment } from '../../fitting/alignment';
import { isCallOf } from '../../fitting/calls';
import type { Call } from '../../model/Work';

/**
 * Where on the tick grid a correction's mark goes, read off its selector.
 *
 * - `everything`: no selector; the whole width of the plot.
 * - `stretch`: a tick range, or the dates of the notes it names; `dates` lists them when several.
 * - `nothing`: notes the recording no longer holds, presses, or a call that is not a `Modify`.
 *   The mark still stands, at the start of the plot.
 */
export type Reach =
    | { kind: 'everything' }
    | { kind: 'stretch'; from: number; to: number; dates?: readonly number[] }
    | { kind: 'nothing' };

export const reachOf = (call: Call, msm: Alignment): Reach => {
    if (!isCallOf('Modify')(call)) return { kind: 'nothing' };
    const options: { noteIDs?: readonly string[]; pedalIDs?: readonly string[]; from?: number; to?: number } =
        call.options;
    const { noteIDs, pedalIDs, from, to } = options;
    if (Array.isArray(noteIDs)) {
        const dates = [...new Set(noteIDs.flatMap((id) => msm.getByID(id)?.date ?? []))].sort((a, b) => a - b);
        const first = dates[0];
        const last = dates[dates.length - 1];
        if (first === undefined || last === undefined) return { kind: 'nothing' };
        return { kind: 'stretch', from: first, to: last, ...(dates.length > 1 && { dates }) };
    }
    if (Array.isArray(pedalIDs)) return { kind: 'nothing' };
    if (from !== undefined) return { kind: 'stretch', from, to: to ?? from };
    return { kind: 'everything' };
};

/** One mark to be given a row: what it reaches, in ticks, and the room it takes, in pixels. */
interface Stacked {
    /** The ticks its call reaches, ends included. */
    reach: readonly [number, number];
    /** Where its mark and its label start and end on the lane. */
    span: readonly [number, number];
}

/** Room left between two marks on one row, so two labels do not read as one. */
const GAP = 6;

// [knowledge] Overlapping calls stay in run order down the lane: their order can matter.
/**
 * A row for each mark, given in the order the chain runs the calls: lower rows run later.
 *
 * A mark goes below every earlier mark whose reach overlaps its own, and otherwise takes the
 * highest row where its span collides with no other.
 */
export const stack = (marks: readonly Stacked[]): number[] => {
    const rows: number[] = [];
    marks.forEach((mark, i) => {
        let row = 0;
        for (let j = 0; j < i; j++) {
            const earlier = marks[j]!;
            if (earlier.reach[0] <= mark.reach[1] && mark.reach[0] <= earlier.reach[1])
                row = Math.max(row, rows[j]! + 1);
        }
        const collides = (r: number) =>
            marks.some(
                (earlier, j) =>
                    j < i &&
                    rows[j] === r &&
                    earlier.span[0] < mark.span[1] + GAP &&
                    mark.span[0] < earlier.span[1] + GAP,
            );
        while (collides(row)) row++;
        rows.push(row);
    });
    return rows;
};
