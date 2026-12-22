import { count } from '../utils/utils';
import { rangeCovering, reachedTo, type DateRange } from './dateRange';

/** The two keys that mean something on a plot of events, and nothing else about the event. */
export interface SelectionModifiers {
    metaKey: boolean;
    shiftKey: boolean;
}

/**
 * Notes picked one by one, or the stretch of the tick grid reached over them; structural, so that
 * it matches the selectors of `Modify` and `MakeChoice` alike.
 */
type NoteSelection = { noteIDs: string[] } | DateRange;

/**
 * Where a click on notes leaves the selection: a plain click selects these notes alone; cmd adds
 * them to the list, or takes them out where all are in it already; shift reaches from the
 * selection to here as a stretch of the tick grid.
 *
 * Shift over a list makes the stretch spanning it and the click; over a stretch it moves the
 * nearer end. The ends always come out in the grid's order. Cmd over a stretch starts a new list.
 *
 * @param dateOf where a selected note stands on the tick grid; a list with no dated note has
 *   nothing to reach from, so a shift click over it selects the clicked notes alone.
 */
export const selectNotes = (
    current: NoteSelection | undefined,
    clicked: { ids: readonly string[]; date: number },
    { metaKey, shiftKey }: SelectionModifiers,
    dateOf: (id: string) => number | undefined,
): NoteSelection => {
    const alone = { noteIDs: [...clicked.ids] };
    if (!current) return alone;

    if (metaKey && 'noteIDs' in current) {
        // [knowledge] Always a new array: a consumer comparing references would see no change.
        const held = new Set(current.noteIDs);
        return clicked.ids.every((id) => held.has(id))
            ? { noteIDs: current.noteIDs.filter((id) => !clicked.ids.includes(id)) }
            : { noteIDs: [...current.noteIDs, ...clicked.ids.filter((id) => !held.has(id))] };
    }

    if (shiftKey) {
        if (!('noteIDs' in current)) return reachedTo(current, clicked.date);
        // A cmd click may have emptied the list, leaving no date to reach from.
        const dates = current.noteIDs
            .map((id) => dateOf(id))
            .filter((date): date is number => date !== undefined);
        return dates.length ? rangeCovering(clicked.date, ...dates) : alone;
    }

    return alone;
};

/** Any of the selectors the two desks make, as a saved call's options hold one, or none. */
interface Selector {
    noteIDs?: readonly string[];
    pedalIDs?: readonly string[];
    from?: number;
    to?: number;
}

/**
 * What a selector reaches, in words (`3 notes`, `1 pedal`, `ticks 720–1440`, `tick 720`), or
 * `undefined` where it names nothing.
 */
export const selectorWords = ({ noteIDs, pedalIDs, from, to }: Selector): string | undefined =>
    Array.isArray(noteIDs)
        ? count(noteIDs.length, 'note')
        : Array.isArray(pedalIDs)
          ? count(pedalIDs.length, 'pedal')
          : from !== undefined && to !== undefined
            ? from === to
                ? `tick ${String(from)}`
                : `ticks ${String(from)}–${String(to)}`
            : undefined;
