import { beforeAll, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { Alignment } from '../../fitting/alignment';
import {
    alignedNote,
    identityScreenMatrix,
    renderDesk,
    residualOnScore,
    type DeskOptions,
} from '../../test/desk';
import { RubatoDesk } from './RubatoDesk';

beforeAll(identityScreenMatrix);

const STRETCH_X = 0.1;

/**
 * Over quarters, so the eighth-note grid rules a line between every pair of them, recorded
 * exactly on the score grid; an `undefined` residual would draw nothing.
 */
const mount = (options: DeskOptions = {}) =>
    renderDesk(RubatoDesk, {
        msm: new Alignment(['a', 'b', 'c', 'd'].map((id, i) => alignedNote(id, i * 720))),
        residual: residualOnScore(),
        ...options,
    });

/** The row's hit surface, which every gesture below is aimed at rather than at a mark on it. */
const surface = () => {
    const rect = document.querySelector('rect.pickSurface');
    if (!rect) throw new Error('no pick surface');
    return rect;
};

/** A client x, which under the identity CTM is the user x `date * STRETCH_X`. */
const at = (date: number) => date * STRETCH_X;

const pointAt = (clientX: number, type: 'click' | 'mousemove') => {
    act(() => {
        surface().dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 20 }));
    });
};

const pendingBox = () => document.querySelector('g.pendingFrame rect');

const insertButton = () => screen.getByRole('button', { name: 'Insert' });

describe('marking a frame', () => {
    it('picks the nearest grid date where no note sounds', () => {
        mount();

        // Between the notes at 0 and 720, nearer the grid line at 360 than to either of them.
        pointAt(at(400), 'click');

        expect(pendingBox()).toBeNull();
        expect(document.querySelector('g.pendingFrame line')?.getAttribute('x1'))
            .toBe(String(at(360)));
    });

    it('follows the cursor between the two clicks', () => {
        mount();

        pointAt(at(400), 'click');
        pointAt(at(1120), 'mousemove');

        const box = pendingBox();
        expect(box?.getAttribute('x')).toBe(String(at(360)));
        // 1120 is nearest the grid line at 1080, which is 720 ticks past the anchor.
        expect(box?.getAttribute('width')).toBe(String(at(720)));
    });

    it('sends the frame the preview drew', () => {
        const { addCall } = mount();

        pointAt(at(400), 'click');
        pointAt(at(1120), 'mousemove');
        pointAt(at(1120), 'click');

        act(() => {
            insertButton().click();
        });

        expect(addCall).toHaveBeenCalledTimes(1);
        const sent = addCall.mock.calls[0][0];
        expect(sent.name).toBe('InsertRubato');
        expect(sent.options).toMatchObject({ scope: 'global', date: 360, length: 720 });
    });

    it('reads a second click before the first as the frame’s start', () => {
        const { addCall } = mount();

        pointAt(at(1120), 'click');
        pointAt(at(400), 'click');

        act(() => {
            insertButton().click();
        });

        expect(addCall.mock.calls[0][0].options).toMatchObject({ date: 360, length: 720 });
    });

    it('takes a third click as the start of a new frame', () => {
        mount();

        pointAt(at(0), 'click');
        pointAt(at(720), 'click');
        pointAt(at(1440), 'click');

        expect(insertButton()).toBeDisabled();
        expect(document.querySelector('g.pendingFrame line')?.getAttribute('x1'))
            .toBe(String(at(1440)));
    });

    it('lets go of the frame on Escape', () => {
        mount();

        pointAt(at(400), 'click');
        pointAt(at(1120), 'click');
        fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });

        expect(document.querySelector('g.pendingFrame')).toBeNull();
        expect(insertButton()).toBeDisabled();
    });
});

describe('the desk in the viewer', () => {
    it('has no toolbar, and a click on the row marks no frame', () => {
        const { addCall, bar } = mount({ editable: false });
        expect(bar.childElementCount).toBe(0);

        pointAt(at(400), 'click');
        pointAt(at(1120), 'mousemove');
        pointAt(at(1120), 'click');

        expect(document.querySelector('g.pendingFrame')).toBeNull();
        expect(addCall).not.toHaveBeenCalled();
    });

    it('still reads the date under the pointer', () => {
        mount({ editable: false });
        pointAt(at(700), 'mousemove');
        expect(document.querySelector('g.cursorDate text')?.textContent).toBe('720');
    });
});

describe('what a selected call was fitted to', () => {
    /** A frame over the second and third quarters, and the chords it reads. */
    const fitted = {
        outcomes: [
            {
                id: 'rubato call',
                elements: [],
                range: { from: 720, to: 2160 },
                evidence: ['b', 'c'],
            },
        ],
        active: new Set(['rubato call']),
    };

    const marked = () =>
        [...document.querySelectorAll('path.shouldTick[data-evidence]')].map((path) =>
            Number(path.getAttribute('data-date')),
        );

    it('marks the dates it read, in the editor and the viewer', () => {
        for (const editable of [true, false]) {
            mount({ editable, ...fitted });
            expect(marked()).toEqual([720, 1440]);
            cleanup();
        }
    });

    it('marks nothing with no call selected', () => {
        mount();
        expect(marked()).toEqual([]);
    });
});
