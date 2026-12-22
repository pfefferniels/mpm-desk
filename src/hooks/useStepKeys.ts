import { useHotkeys } from 'react-hotkeys-hook';

/**
 * `[` and `]` as a desk's Previous and Next, by the character typed. Leaves Command and plain
 * Control alone, Command-[ being the browser's Back.
 */
// [knowledge] Leave modifiers to the handler: many layouts put brackets on Alt, AltGr or Shift,
// and AltGr reports Control and Alt together on Windows.
export const useStepKeys = (step: (direction: -1 | 1) => void) => {
    useHotkeys(
        ['[', ']'],
        (event) => {
            if (event.metaKey || (event.ctrlKey && !event.altKey)) return;
            event.preventDefault();
            step(event.key === '[' ? -1 : 1);
        },
        { useKey: true, ignoreModifiers: true },
        [step],
    );
};
