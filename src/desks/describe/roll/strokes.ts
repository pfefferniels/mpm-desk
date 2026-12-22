import type { PlacedNote } from './geometry';
import type { About, RollNote } from './types';

/** Reads gestures on the roll, and finds the notes a remark is about. */

/** A stroke of the pointer across the roll, from where it went down to where it is now. */
export interface Stroke {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    /** Begun on the ruler, where every stroke is a passage. */
    ruler: boolean;
}

/** A stroke in progress: what it began on, and what it would be if released now. */
export interface Drag extends Stroke {
    /** The note and the remark the pointer went down on. */
    note: string | null;
    mark: string | null;
    additive: boolean;
    /** A press that can only become a click: a touch (which scrolls), or any when not editable. */
    tap: boolean;
    moved: boolean;
    /** The note a stroke begun on a note has reached: the two make an arrow. */
    aim: string | null;
}

/** The remark an event is on, if it is on one: its words, or the brace over its passage. */
export const remarkAt = (target: EventTarget | null): string | null =>
    target instanceof Element ? (target.closest('[data-remark]')?.getAttribute('data-remark') ?? null) : null;

/** Whether the stroke moved further than a click's tremble. */
export const hasMoved = ({ x0, y0, x1, y1 }: Stroke): boolean => Math.abs(x1 - x0) > 4 || Math.abs(y1 - y0) > 4;

/** A stroke that stays level is a passage; one that goes up or down is a box of notes. */
export const isFlat = ({ y0, y1, ruler }: Stroke): boolean => ruler || Math.abs(y1 - y0) < 16;

/**
 * The notes a stroke takes: those beginning under a flat one, or inside a tall one's box; a box
 * holding every note of its stretch is a span. Null if none.
 */
export const caughtBy = (stroke: Stroke, placed: readonly PlacedNote[]): { kind: 'span' | 'box'; notes: RollNote[] } | null => {
    const [x0, x1] = [Math.min(stroke.x0, stroke.x1), Math.max(stroke.x0, stroke.x1)];
    const [y0, y1] = [Math.min(stroke.y0, stroke.y1), Math.max(stroke.y0, stroke.y1)];
    const flat = isFlat(stroke);
    const within = placed.filter(({ now }) => now.x <= x1 && now.x + Math.min(now.w, 12) >= x0);
    const boxed = flat ? within : within.filter(({ now }) => now.y + now.h >= y0 && now.y <= y1);
    if (boxed.length === 0) return null;
    return { kind: flat || boxed.length === within.length ? 'span' : 'box', notes: boxed.map(({ note }) => note) };
};

/** The whole piece, which is what a remark is about when nothing is in hand. */
export const wholePiece = (end: number): About => ({ kind: 'piece', from: 0, to: end, notes: [] });

/** Where the piece ends, in ticks. */
export const endOf = (notes: readonly RollNote[], bars: readonly { to: number }[]): number => {
    let end = bars.length ? bars[bars.length - 1].to : 0;
    for (const note of notes) end = Math.max(end, note.date + note.duration);
    return end;
};

/**
 * What the picked notes say a remark is about: from the first to the next score date after the
 * last (`to` exclusive). An arrow needs two notes in order; otherwise it is a set of notes.
 */
export const aboutOf = (kind: Exclude<About['kind'], 'piece'>, picked: readonly RollNote[], notes: readonly RollNote[], end: number): About => {
    if (picked.length === 0) return wholePiece(end);
    const sorted = [...picked].sort((a, b) => a.date - b.date || a.pitch - b.pitch);
    const first = sorted[0].date;
    const last = sorted[sorted.length - 1].date;
    let next = Infinity;
    for (const note of notes) if (note.date > last && note.date < next) next = note.date;
    const arrow = sorted.length === 2 && first < last;
    return {
        kind: kind === 'arrow' && !arrow ? 'notes' : kind,
        from: first,
        to: Number.isFinite(next) ? next : Math.max(end, last),
        notes: sorted.map((note) => note.id),
    };
};

/** The notes a remark is about: those in its stretch or those it names; none for the piece. */
export const notesOf = (about: About, notes: readonly RollNote[]): string[] =>
    about.kind === 'piece'
        ? []
        : about.kind === 'span' || about.kind === 'arrow'
          ? notes.filter((note) => note.date >= about.from && note.date < about.to).map((note) => note.id)
          : about.notes;
