import { useCallback, useMemo, useState } from 'react';
import type { Alignment } from '../../fitting/alignment';
import type { Scope } from '../../fitting/instructions/index';
import type { ModifySelector } from '../../fitting/transformers/modification/Modify';
import { selectNotes, type SelectionModifiers } from '../selection';

/**
 * What was clicked. A pedal has no symbolic date, which is why only a note carries one.
 *
 * A mark can stand for several notes: a dot on the velocity plot is every note of a chord struck
 * at its velocity, and pressing it is about all of them. A bar on the roll is one note.
 */
export type Clicked =
    | { kind: 'note'; ids: readonly string[]; date: number }
    | { kind: 'pedal'; id: string };

/**
 * Which events a correction is about, and the three clicks that say so.
 *
 * - plain click — this one, and nothing else
 * - cmd click — add to what is selected, as a list of ids
 * - shift click — reach from what is selected to here, as a stretch of the tick grid
 *
 * The three produce the three arms of {@link ModifySelector} directly, so what the user drew and
 * what the call says are one thing. Over notes they are the clicks Base Text scopes a choice with,
 * and `selectNotes` answers them for both desks.
 *
 * **Pedals only ever form a list.** `from`/`to` is a stretch of the score, and a recorded pedal
 * has no place on the score — so shift over a pedal adds it to the list instead of reaching.
 *
 * ## A plain press means one of two things
 *
 * Outside the selection it replaces it; **inside it, it changes nothing**, that press also being
 * the start of a drag, and a group has to be draggable by any of its members. Both halves are
 * needed: without the first, a plain click with a selection standing falls through every branch,
 * leaving no way to start a new selection short of committing or abandoning the old one.
 */
export const useEventSelection = (msm: Alignment, part: Scope) => {
    const [selection, setSelection] = useState<ModifySelector>();

    /** Whether a selector already reaches this id — asked of `current` inside the updater. */
    const covers = useCallback(
        (selector: ModifySelector, id: string) => coveredBy(selector, msm, part).has(id),
        [msm, part],
    );

    const select = useCallback(
        (clicked: Clicked, modifiers: SelectionModifiers) => {
            setSelection((current) => {
                if (clicked.kind === 'pedal') {
                    const held = current && 'pedalIDs' in current ? current.pedalIDs : undefined;
                    if (!held) return { pedalIDs: [clicked.id] };
                    if (!(modifiers.metaKey || modifiers.shiftKey))
                        // As for notes: a plain press inside the selection keeps it, so the
                        // whole group can be dragged by any one of its lanes.
                        return held.includes(clicked.id) ? current : { pedalIDs: [clicked.id] };
                    // A second click on a pedal already in the list takes it back out, so the
                    // same gesture that added it undoes the addition.
                    return {
                        pedalIDs: held.includes(clicked.id)
                            ? held.filter((id) => id !== clicked.id)
                            : [...held, clicked.id],
                    };
                }

                if (!current || 'pedalIDs' in current) return { noteIDs: [...clicked.ids] };

                // A press on something already selected leaves the selection alone, so that a
                // group can be dragged by any of its members. Without it the press that begins
                // the drag would first throw away everything but the one event under the cursor.
                if (
                    !modifiers.metaKey &&
                    !modifiers.shiftKey &&
                    clicked.ids.every((id) => covers(current, id))
                )
                    return current;

                return selectNotes(current, clicked, modifiers, (id) => msm.getByID(id)?.date);
            });
        },
        [msm, covers],
    );

    const clear = useCallback(() => setSelection(undefined), []);

    /**
     * The ids the selection reaches, resolved once per selection rather than per drawn event.
     *
     * A range names dates, not ids, so answering "is this note in it?" per note is a walk over
     * every note per note — which is the shape that made the dynamics desk's `isNoteAffected`
     * quadratic in the piece.
     */
    const selected = useMemo(
        () => coveredBy(selection, msm, part),
        [selection, msm, part],
    );

    return { selection, setSelection, select, clear, selected };
};

/** The same question about a selector nobody is holding — what a pending call still covers. */
export const coveredBy = (
    selector: ModifySelector | undefined,
    msm: Alignment,
    part: Scope,
): ReadonlySet<string> => {
    if (!selector) return new Set();
    if ('noteIDs' in selector) return new Set(selector.noteIDs);
    if ('pedalIDs' in selector) return new Set(selector.pedalIDs);
    return new Set(msm.in(part).notesInRange(selector.from, selector.to).map((n) => n['xml:id']));
};
