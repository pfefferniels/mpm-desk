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
 * The editor's keyboard, in one place; the viewer binds only Space and Escape.
 *
 * Escape lets go of the selected calls. Backspace removes them, leaving the key to the browser
 * when nothing is selected.
 */
// [knowledge] Bind `mod+`, not `meta+`: `meta+` alone leaves Ctrl-S and Ctrl-O to the browser on
// Windows and Linux.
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

    // Space is the app bar's Play.
    useSpaceToPlay();

    return null;
};
