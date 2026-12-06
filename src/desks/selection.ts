import { count } from '../utils/utils';
import { rangeCovering, reachedTo, type DateRange } from './dateRange';

/** The two keys that mean something on a plot of events, and nothing else about the event. */
export interface SelectionModifiers {
    metaKey: boolean;
    shiftKey: boolean;
}

/**
 * Notes picked one by one, or the stretch of the tick grid reached over them.
 *
 * Structural, as {@link DateRange} is: it stands for `Modify`'s selectors of notes and
 * `MakeChoice`'s `NoteChoice` and `RangeChoice` alike, so neither transformer has to know about
 * the other or about the desks.
 */
type NoteSelection = { noteIDs: string[] } | DateRange;

/**
 * Where a click on notes leaves the notes selected, by the three clicks Base Text and the
 * corrections desk share:
 *
 * - plain click — these notes, and nothing else
 * - cmd click — add them to the list, or take them back out where every one is in it already
 * - shift click — reach from what is selected to here, as a stretch of the tick grid
 *
 * A shift click over a list converts it into the stretch spanning that list and the click; over a
 * stretch it moves whichever end is nearer, so the same gesture reaches out or pulls back in.
 * Either way the ends come out in the grid's order: see `dateRange`, and issue #26 for what an
 * inverted pair costs. A cmd click over a stretch starts a list of its own, a stretch having no
 * ids to add to.
 *
 * What either desk does beyond this is its own: the corrections desk keeps the selection under a
 * plain press inside it, that press also being the start of a drag, and Base Text carries the
 * pedals of a stretch of the pedalling along as it reaches.
 *
 * @param dateOf where a selected note stands on the tick grid. A list none of whose notes has a
 *   date has nothing to reach from, so a shift click over it stands on its own.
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
        // A new array, the spread being shallow: pushing into the existing one carries the same
        // reference into the "new" selection, and a consumer comparing references sees no change.
        const held = new Set(current.noteIDs);
        return clicked.ids.every((id) => held.has(id))
            ? { noteIDs: current.noteIDs.filter((id) => !clicked.ids.includes(id)) }
            : { noteIDs: [...current.noteIDs, ...clicked.ids.filter((id) => !held.has(id))] };
    }

    if (shiftKey) {
        if (!('noteIDs' in current)) return reachedTo(current, clicked.date);
        // A cmd click can take the last id back out, leaving nothing to reach from, and
        // `Math.min` over no dates is `Infinity`.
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
 * What a selector reaches, in words: `3 notes`, `1 pedal`, `ticks 720–1440`, `tick 720`; or
 * `undefined` where it names nothing, which each caller says in its own way.
 *
 * One spelling for the toolbar of either desk and for the lists that name their calls, so that a
 * scope reads the same while it is being made and once it has been.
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
