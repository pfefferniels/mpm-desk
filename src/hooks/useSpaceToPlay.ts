import { useHotkeys } from 'react-hotkeys-hook';
import { useTransport } from './Transport';

/** Binds Space to the app bar's Play: it stops whatever sounds, or plays the chosen option. */
export const useSpaceToPlay = () => {
    const { toggle } = useTransport();
    useHotkeys(
        'space',
        toggle,
        {
            preventDefault: true,
            // [knowledge] `ignoreEventWhen`, not a guard in the handler: only it runs before
            // `preventDefault`, so a focused `<button>` keeps Space for its own activation.
            ignoreEventWhen: (event) =>
                event.target instanceof Element &&
                event.target.closest(
                    // `[role="combobox"]` is the scope picker, which MUI opens on Space without
                    // stopping propagation.
                    'button, summary, [role="button"], [role="combobox"], [role="listbox"], [contenteditable="true"]',
                ) !== null,
        },
        [toggle],
    );
};
