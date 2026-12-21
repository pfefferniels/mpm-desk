import { useCallback, useMemo, useState } from 'react';
import type { Alignment } from '../../fitting/alignment';
import type { Scope } from '../../fitting/instructions/index';
import type { ModifySelector } from '../../fitting/transformers/modification/Modify';
import { selectNotes, type SelectionModifiers } from '../selection';

/**
 * What was clicked: some notes at one date (a velocity dot can be a whole chord), or a pedal,
 * which has no symbolic date.
 */
export type Clicked =
    | { kind: 'note'; ids: readonly string[]; date: number }
    | { kind: 'pedal'; id: string };

/**
 * Which events a correction is about, as a {@link ModifySelector}: a plain click selects the one
 * event, cmd adds it to a list, and shift reaches from the selection to it as a tick stretch.
 *
 * Pedals only form a list, since a recorded pedal has no place on the score. A plain press inside
 * the selection keeps it, so that a group can be dragged by any member.
 */
export const useEventSelection = (msm: Alignment, part: Scope) => {
    const [selection, setSelection] = useState<ModifySelector>();

    /** Whether a selector already reaches this id. */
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
                        return held.includes(clicked.id) ? current : { pedalIDs: [clicked.id] };
                    // A second click on a pedal already in the list takes it back out.
                    return {
                        pedalIDs: held.includes(clicked.id)
                            ? held.filter((id) => id !== clicked.id)
                            : [...held, clicked.id],
                    };
                }

                if (!current || 'pedalIDs' in current) return { noteIDs: [...clicked.ids] };

                // A plain press on something selected keeps the selection, for a group drag.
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

    /** The ids the selection reaches, resolved once per selection rather than per drawn event. */
    const selected = useMemo(
        () => coveredBy(selection, msm, part),
        [selection, msm, part],
    );

    return { selection, setSelection, select, clear, selected };
};

/** The ids a selector covers, as for a pending call. */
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
