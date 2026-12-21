/** The dynamics desk, editable and read-only; selecting a curve marks its evidence dots. */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { Alignment } from '../../fitting/alignment';
import { createMpm, insertInstruction } from '../../fitting/instructions/index';
import {
    alignedNote,
    dotAt,
    identityScreenMatrix,
    renderDesk,
    velocityScale,
    type DeskOptions,
} from '../../test/desk';
import { DynamicsDesk } from './DynamicsDesk';

/** So that the drag is aimed at `date * STRETCH_X`. */
beforeAll(identityScreenMatrix);

const STRETCH_X = 0.1;

interface MountOptions extends DeskOptions {
    /** The velocities of the four chords, a quarter apart from date 0. */
    velocities?: [number, number, number, number];
}

const mount = ({ velocities = [64, 74, 54, 68], ...options }: MountOptions = {}) =>
    renderDesk(DynamicsDesk, {
        msm: new Alignment(
            (['a', 'b', 'c', 'd'] as const).map((id, i) => alignedNote(id, i * 720, { velocity: velocities[i]! })),
        ),
        ...options,
    });

/** Press on the plot at one date, move to another, and let go. */
const drag = (from: number, to: number) => {
    const plot = dotAt(0).closest('svg')!;
    fireEvent.mouseDown(plot, { clientX: from * STRETCH_X, clientY: 100 });
    fireEvent.mouseMove(plot, { clientX: to * STRETCH_X, clientY: 100 });
    fireEvent.mouseUp(plot, { clientX: to * STRETCH_X, clientY: 100 });
};

describe('drawing a curve', () => {
    it('writes one between the two dots a drag runs between', () => {
        const { addCall } = mount();

        drag(0, 1440);

        const sent = addCall.mock.calls[0]![0];
        expect(sent.name).toBe('InsertDynamics');
        expect(sent.options).toMatchObject({ from: 0, to: 1440, scope: 'global' });
    });
});

describe('in the viewer', () => {
    it('offers no control that writes, and a drag draws nothing', () => {
        const { addCall } = mount({ editable: false });

        expect(screen.queryByRole('button', { name: 'Insert' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Guide' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Clear Guides' })).toBeNull();

        drag(0, 1440);

        expect(addCall).not.toHaveBeenCalled();
        expect(dotAt(0)).not.toHaveStyle({ cursor: 'crosshair' });
    });
});

describe('the curves', () => {
    it('draws one for each <dynamics> something follows, each known to React by its own key', () => {
        const mpm = createMpm();
        insertInstruction(mpm, 'dynamics', 'global', { id: 'd1', date: 0, volume: 64, transitionTo: 54 });
        insertInstruction(mpm, 'dynamics', 'global', { id: 'd2', date: 1440, volume: 54, transitionTo: 68 });
        insertInstruction(mpm, 'dynamics', 'global', { id: 'd3', date: 2160, volume: 68 });

        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            mount({ mpm });
            expect(document.querySelectorAll('g.curveSegment')).toHaveLength(2);
            expect(error.mock.calls.flat().join(' ')).not.toMatch(/unique "key"/);
        } finally {
            error.mockRestore();
        }
    });
});

describe('what a selected curve was fitted to', () => {
    it('marks the chords over its range, and no others', () => {
        mount({
            editable: false,
            outcomes: [
                { id: 'curve', elements: [], range: { from: 720, to: 1440 }, evidence: ['b', 'c'] },
            ],
            active: new Set(['curve']),
        });

        expect(dotAt(720)).toHaveAttribute('data-evidence');
        expect(dotAt(1440)).toHaveAttribute('data-evidence');
        expect(dotAt(0)).not.toHaveAttribute('data-evidence');
        expect(dotAt(2160)).not.toHaveAttribute('data-evidence');
    });
});

describe('what the plot shows', () => {
    /** Corrections take the softest notes down to 8, below the recorded 35 to 62. */
    it('draws every chord inside the plot, the softest and the loudest', () => {
        mount({ editable: false, velocities: [8, 35, 62, 120] });

        const plot = dotAt(0).closest('svg')!;
        const height = Number(plot.getAttribute('height'));
        for (const dot of plot.querySelectorAll('circle')) {
            expect(Number(dot.getAttribute('cy'))).toBeGreaterThan(0);
            expect(Number(dot.getAttribute('cy'))).toBeLessThan(height);
        }

        // And the scale labels what is drawn, rather than a stretch chosen in advance.
        const labelled = [...velocityScale().keys()];
        expect(Math.min(...labelled)).toBeLessThanOrEqual(8);
        expect(Math.max(...labelled)).toBeGreaterThanOrEqual(120);
    });
});

describe('pencilling in a guide', () => {
    it('puts it at the velocity under the pointer, as the scale reads it, and ↑ raises it a step', () => {
        mount();
        fireEvent.click(screen.getByRole('button', { name: 'Guide' }));

        const at = velocityScale();
        const plot = dotAt(0).closest('svg')!;
        fireEvent.click(plot, { clientX: 1440 * STRETCH_X, clientY: at.get(60)! });

        const guide = () => {
            const marks = [...plot.querySelectorAll('text')].filter((text) => text.textContent === 'x');
            expect(marks).toHaveLength(1);
            return Number(marks[0]!.getAttribute('y'));
        };
        expect(guide()).toBeCloseTo(at.get(60)!);

        fireEvent.keyDown(window, { key: 'ArrowUp' });
        expect(guide()).toBeCloseTo(at.get(60)! - (at.get(60)! - at.get(65)!) / 5);

        // Escape lets go of it: the guide stays, and the arrows no longer move it.
        fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
        fireEvent.keyDown(window, { key: 'ArrowUp' });
        expect(guide()).toBeCloseTo(at.get(60)! - (at.get(60)! - at.get(65)!) / 5);
    });

    it('switches between Insert and Guide on G', () => {
        mount();
        const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

        fireEvent.keyDown(document, { key: 'g', code: 'KeyG' });
        expect(pressed('Guide')).toBe('true');

        fireEvent.keyDown(document, { key: 'g', code: 'KeyG' });
        expect(pressed('Insert')).toBe('true');
    });
});
