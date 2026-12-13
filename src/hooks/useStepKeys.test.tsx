/**
 * `[` and `]` as a desk's Previous and Next, by the character typed.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { act } from 'react';
import { useStepKeys } from './useStepKeys';

const Stepper = ({ step }: { step: (direction: -1 | 1) => void }) => {
    useStepKeys(step);
    return null;
};

const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    act(() => {
        document.dispatchEvent(event);
    });
    return event;
};

describe('useStepKeys', () => {
    it('steps back on [ and on on ]', () => {
        const step = vi.fn();
        render(<Stepper step={step} />);

        press({ key: '[', code: 'BracketLeft' });
        press({ key: ']', code: 'BracketRight' });

        expect(step.mock.calls).toEqual([[-1], [1]]);
    });

    it('answers the character, wherever a layout puts it', () => {
        // German: `[` is AltGr-8, which Windows reports as Control and Alt together.
        const step = vi.fn();
        render(<Stepper step={step} />);

        press({ key: '[', code: 'Digit8', ctrlKey: true, altKey: true });

        expect(step).toHaveBeenCalledWith(-1);
    });

    it('leaves Command-[ and Control-[ to the browser', () => {
        const step = vi.fn();
        render(<Stepper step={step} />);

        const back = press({ key: '[', code: 'BracketLeft', metaKey: true });
        press({ key: ']', code: 'BracketRight', ctrlKey: true });

        expect(step).not.toHaveBeenCalled();
        expect(back.defaultPrevented).toBe(false);
    });
});
