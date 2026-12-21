import { beforeAll, describe, expect, it } from 'vitest';
import { act, screen } from '@testing-library/react';
import { Alignment } from '../../fitting/alignment';
import {
    alignedNote,
    dotAt,
    identityScreenMatrix,
    renderDesk,
    residualOnScore,
    type DeskOptions,
} from '../../test/desk';
import { AccentuationDesk } from './AccentuationDesk';

beforeAll(identityScreenMatrix);

const STRETCH_X = 0.1;

/**
 * Over a recording louder and softer than the MPM renders it, note by note; a residual of
 * `undefined` would draw no dots.
 */
const mount = (options: DeskOptions = {}) =>
    renderDesk(AccentuationDesk, {
        msm: new Alignment([
            alignedNote('a', 0, { velocity: 64 }),
            alignedNote('b', 720, { velocity: 74 }),
            alignedNote('c', 1440, { velocity: 54 }),
            alignedNote('d', 2160, { velocity: 68 }),
        ]),
        residual: residualOnScore(64),
        ...options,
    });

/** The plot's hit surface, which every gesture below is aimed at rather than at a dot on it. */
const surface = () => {
    const rect = document.querySelector('svg.accentuationPlot rect.pickSurface');
    if (!rect) throw new Error('no pick surface');
    return rect;
};

/** A client x, which under the identity CTM is the user x `date * STRETCH_X`. */
const at = (date: number) => date * STRETCH_X;

const pointAt = (
    clientX: number,
    type: 'click' | 'mousemove',
    { on = surface(), ...modifiers }: MouseEventInit & { on?: Element } = {},
) => {
    act(() => {
        on.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 100, ...modifiers }));
    });
};

const pressEscape = () => {
    act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
};

const pending = () => document.querySelector('g.pendingCandidate');
const closed = () => document.querySelector('polygon.accentuationPreview');
const insertButton = () => screen.getByRole('button', { name: 'Insert' });

/** What the pending candidate says it covers, in ticks. */
const pendingLength = () => document.querySelector('g.pendingCandidate text')?.textContent;

describe('marking a candidate', () => {
    it('opens one at the nearest dot, wherever in its column the click lands', () => {
        mount();

        // Nearer the dot at 1440 than to the one at 720, and nowhere near either vertically.
        pointAt(at(1300), 'click');

        expect(pending()?.querySelector('line')?.getAttribute('x1')).toBe(String(at(1440)));
        expect(insertButton()).toBeDisabled();
    });

    it('follows the cursor until the second click', () => {
        mount();

        pointAt(at(0), 'click');
        pointAt(at(700), 'mousemove');

        expect(pendingLength()).toBe('720');

        pointAt(at(1500), 'mousemove');

        expect(pendingLength()).toBe('1440');
    });

    it('keeps following where the pointer crosses a dot', () => {
        mount();

        pointAt(at(0), 'click');
        pointAt(at(2160), 'mousemove', { on: dotAt(2160) });

        expect(pendingLength()).toBe('2160');
    });

    it('closes on the second click, and stops following', () => {
        mount();

        pointAt(at(0), 'click');
        pointAt(at(720), 'click');
        pointAt(at(2160), 'mousemove');

        expect(pending()).toBeNull();
        expect(closed()).not.toBeNull();
        expect(insertButton()).toBeEnabled();
    });

    it('marks the same stretch drawn backwards', () => {
        const { addCall } = mount();

        pointAt(at(2160), 'click');
        pointAt(at(0), 'click');

        act(() => {
            insertButton().click();
        });
        // The dialog's own Insert; the toolbar's is hidden behind the modal.
        act(() => {
            screen.getByRole('button', { name: 'Insert' }).click();
        });

        const sent = addCall.mock.calls[0][0];
        expect(sent.name).toBe('InsertMetricalAccentuation');
        expect(sent.options).toMatchObject({ scope: 'global', from: 0, to: 2160 });
    });

    it('takes a third click as the start of a new one', () => {
        mount();

        pointAt(at(0), 'click');
        pointAt(at(720), 'click');
        pointAt(at(2160), 'click');

        expect(pending()?.querySelector('line')?.getAttribute('x1')).toBe(String(at(2160)));
        expect(insertButton()).toBeDisabled();
    });

    it('reaches backwards on a shift-click without inverting the range', () => {
        mount();

        pointAt(at(1440), 'click');
        pointAt(at(2160), 'click');
        pointAt(at(0), 'click', { shiftKey: true });

        expect(insertButton()).toBeEnabled();
        // 0 to 2160: the far end held, the near one moved. An inverted range draws nothing.
        expect(closed()?.getAttribute('points')).toContain(`${String(at(0))},`);
    });

    it('drops the candidate on Escape', () => {
        mount();

        pointAt(at(0), 'click');
        pressEscape();

        expect(pending()).toBeNull();
        expect(closed()).toBeNull();
    });
});

describe('in the viewer', () => {
    it('offers no control that writes, and marks no candidate', () => {
        const { addCall } = mount({ editable: false });

        expect(screen.queryByRole('button', { name: 'Insert' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Merge' })).toBeNull();

        pointAt(at(0), 'click');
        pointAt(at(720), 'mousemove');
        pointAt(at(1440), 'click');

        expect(pending()).toBeNull();
        expect(closed()).toBeNull();
        expect(addCall).not.toHaveBeenCalled();
    });
});

describe('what a selected pattern was fitted to', () => {
    it('marks the chords on the beats it sampled, and no others', () => {
        mount({
            editable: false,
            outcomes: [
                { id: 'pattern', elements: [], range: { from: 720, to: 2160 }, evidence: ['b', 'd'] },
            ],
            active: new Set(['pattern']),
        });

        expect(dotAt(720)).toHaveAttribute('data-evidence');
        expect(dotAt(2160)).toHaveAttribute('data-evidence');
        expect(dotAt(0)).not.toHaveAttribute('data-evidence');
        expect(dotAt(1440)).not.toHaveAttribute('data-evidence');
    });

    it('marks nothing while no call is selected', () => {
        mount({
            outcomes: [
                { id: 'pattern', elements: [], range: { from: 720, to: 2160 }, evidence: ['b', 'd'] },
            ],
        });

        expect(document.querySelectorAll('[data-evidence]')).toHaveLength(0);
    });
});
