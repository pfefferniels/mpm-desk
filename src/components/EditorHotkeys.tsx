import { useHotkeys } from 'react-hotkeys-hook';
import { useSpaceToPlay } from '../hooks/useSpaceToPlay';
import { useWorkDocument } from '../hooks/WorkDocument';
import { useCallSelection } from '../hooks/CallSelection';
import { useEditable } from '../hooks/Editing';

interface EditorHotkeysProps {
    onSave: () => void;
    onOpen: () => void;
}

/**
 * The editor's keyboard, in one place.
 *
 * A component rather than a few `useHotkeys` calls in `App`, because most of these need
 * `usePlayback`, `useWorkDocument` or `useCallSelection`, and `App` *renders* those providers so
 * cannot read them. This sits inside them, beside `PinchZoomHandler` and `FollowPlayback`, which
 * are render-null components for the same reason.
 *
 * One file so that something answers "what keys does the editor have", and so that no binding
 * exists only while a toolbar happens to be mounted. In the viewer only Space and Escape are
 * bound: the rest edit, save or open, and the viewer does none of the three. A desk binds keys of
 * its own beside these, Escape among them for whatever it has in hand.
 *
 * ## Escape
 *
 * Lets go of the selected calls, in either mode. A menu or dialog answers Escape first and stops
 * it, so closing one keeps the selection it was opened over.
 *
 * ## Backspace
 *
 * Removes the selected calls, on whichever desk selected them. The library leaves the key to a
 * focused text field on its own, and the skyline, whose Backspace deletes selected boxes, stops
 * the press once it has acted on one — so one key never takes a box and a call together. The
 * default is cancelled only when there is something to remove; an idle Backspace stays the
 * browser's.
 *
 * ## `mod+`, not `meta+`
 *
 * `mod+` is meta on a Mac and ctrl elsewhere. Bound to `meta+` alone, Ctrl-S on Windows and
 * Linux saves the browser's copy of the page and Ctrl-O opens a file into the browser rather
 * than into the editor. `src/utils/shortcut.ts` makes the same test the library makes, so a
 * tooltip hint cannot drift from its binding.
 */
export const EditorHotkeys = ({ onSave, onOpen }: EditorHotkeysProps) => {
    const { undo, redo } = useWorkDocument();
    const { activeCallIds, setActiveCallIds, removeActiveCalls } = useCallSelection();
    const editable = useEditable();
    const editing = { preventDefault: true, enabled: editable };

    useHotkeys('mod+z', undo, editing, [undo]);
    useHotkeys('mod+shift+z', redo, editing, [redo]);
    useHotkeys('mod+s', onSave, editing, [onSave]);
    useHotkeys('mod+o', onOpen, editing, [onOpen]);

    useHotkeys(
        ['backspace', 'delete'],
        (event) => {
            if (activeCallIds.size === 0) return;
            event.preventDefault();
            removeActiveCalls();
        },
        { enabled: editable },
        [activeCallIds, removeActiveCalls],
    );

    useHotkeys('escape', () => setActiveCallIds(new Set()), { enabled: activeCallIds.size > 0 }, [
        setActiveCallIds,
    ]);

    // Space is the app bar's Play: see the hook, which tests that mount a desk alone bind too.
    useSpaceToPlay();

    return null;
};
