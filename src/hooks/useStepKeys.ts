import { useHotkeys } from 'react-hotkeys-hook';

/**
 * `[` and `]` as a desk's Previous and Next.
 *
 * Bound by the character typed (`useKey`) rather than the key's place, and so with the
 * modifiers left to the handler: on many layouts a bracket takes Alt, AltGr or Shift. Command
 * and a plain Control are refused there, since Command-[ is the browser's Back; AltGr reports
 * Control and Alt together on Windows, and passes.
 */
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
