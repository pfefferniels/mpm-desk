import { useEffect, useReducer, useState, type Dispatch, type SetStateAction } from 'react';
import type { SecondaryData } from '../desks/DeskProps';
import type { Call, WorkFile } from '../model/Work';
import {
    initialHistory,
    secondaryOf,
    workHistoryReducer,
    type Secondary,
    type WorkHistoryAction,
} from '../model/workReducer';

/**
 * The work file on screen and its undo history. Every edit reaches it in the editor and none in
 * the viewer. It is dirty from an edit until it is saved or another is opened.
 */
export const useDocument = (editable: boolean) => {
    const [history, dispatch] = useReducer(workHistoryReducer, undefined, () => initialHistory());
    const work = history.present;

    /** The document as last saved or opened. */
    // [knowledge] Dirtiness compares references: the reducer must return its input for a no-op
    // edit, and `load`, undo and redo must hand back objects the history already holds.
    const [saved, setSaved] = useState(work);
    const dirty = work !== saved;

    /** Warns on reload while there are unsaved changes. */
    useEffect(() => {
        if (!dirty) return;

        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            // Safari still wants the legacy assignment.
            event.returnValue = '';
        };

        window.addEventListener('beforeunload', warn);
        return () => {
            window.removeEventListener('beforeunload', warn);
        };
    }, [dirty]);

    /** The document's dispatch, for `WorkDocumentProvider`; the viewer's drops every action. */
    const edit = (action: WorkHistoryAction) => {
        if (editable) dispatch(action);
    };

    /** Per-desk working state. The bag is opaque to the document; these casts are that boundary. */
    const setSecondary: Dispatch<SetStateAction<SecondaryData>> = (update) => {
        edit({
            type: 'set-secondary',
            update:
                typeof update === 'function'
                    ? (previous: Secondary) => update(previous as SecondaryData) as Secondary
                    : (update as Secondary),
        });
    };

    return {
        history,
        work,
        dirty,
        edit,
        secondary: secondaryOf(work) as SecondaryData,
        setSecondary,
        /** Adds a desk's call, in place of the calls `replacing` names, as one edit. */
        addCall: (call: Call, replacing: readonly string[] = []) => {
            edit(
                replacing.length > 0
                    ? { type: 'replace-calls', remove: replacing, add: [call] }
                    : { type: 'add-call', call },
            );
        },
        removeCalls: (ids: readonly string[]) => {
            edit({ type: 'remove-calls', ids });
        },
        /** Puts an opened work file in place of the document, with no history, as saved. */
        load: (opened: WorkFile) => {
            dispatch({ type: 'load', work: opened });
            setSaved(opened);
        },
        /** Records a document as the one last saved. */
        markSaved: setSaved,
    };
};

export type DocumentState = ReturnType<typeof useDocument>;
