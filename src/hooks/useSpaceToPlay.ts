import { useHotkeys } from 'react-hotkeys-hook';
import { useTransport } from './Transport';

/**
 * Space as the app bar's Play: it stops whatever sounds, or plays what the bar has chosen, which
 * on a desk with something of its own to hear is the desk's (see `Transport.tsx`). No desk binds
 * Space itself.
 *
 * Bound by `EditorHotkeys`, which answers what keys the editor has; a hook of its own so that a
 * test mounting a desk alone binds the same key the same way.
 */
export const useSpaceToPlay = () => {
    const { toggle } = useTransport();
    useHotkeys(
        'space',
        toggle,
        {
            preventDefault: true,
            /**
             * Space is how a focused button is activated, and the library's skip-list covers
             * form tags and widget roles but not `button` — MUI's `ButtonBase` renders a real
             * `<button>` and only sets `role` when it is asked to render something else. So
             * clicking Insert and then pressing Space started playback instead of inserting
             * again, and `preventDefault: true` swallowed the button's own activation on the
             * way past.
             *
             * `ignoreEventWhen` rather than a guard inside the handler, because the library
             * evaluates this *before* it applies `preventDefault` and evaluates `enabled`
             * *after*. It is the only hook of the three that stops the key being eaten.
             * Dropping `preventDefault: true` and calling it by hand in the handler would work
             * too, but then Space scrolls the page every time the guard passes and the handler
             * decides not to act.
             */
            ignoreEventWhen: (event) =>
                event.target instanceof Element &&
                event.target.closest(
                    // `[role="combobox"]` is the scope picker, and it is not covered by any of
                    // the others: MUI renders a `Select`'s display node as a `<div>` with that
                    // role and a `tabindex`, so it is neither a `button` nor on the library's own
                    // skip-list — which matches tag names and roles but knows nothing of
                    // `combobox`. MUI answers Space there by opening the menu and calls
                    // `preventDefault` but never `stopPropagation`, so without this the two fire
                    // together: pick a part, press the Play shortcut the tooltip advertises, and
                    // the dropdown reopens *while* playback starts.
                    'button, summary, [role="button"], [role="combobox"], [role="listbox"], [contenteditable="true"]',
                ) !== null,
        },
        [toggle],
    );
};
