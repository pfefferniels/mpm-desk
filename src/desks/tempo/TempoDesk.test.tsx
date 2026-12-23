import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { Alignment } from '../../fitting/alignment';
import { scopeData } from './secondary';
import { createMpm, insertInstruction } from '../../fitting/instructions/index';
import type { Mpm } from '../../fitting/instructions/index';
import { deriveResidual } from '../../fitting/residual';
import type { Scope } from '../../fitting/instructions/index';
import type { SecondaryData } from '../DeskProps';
import { alignedNote, renderDesk, type DeskOptions } from '../../test/desk';
import { TempoDesk } from './TempoDesk';
import type { Followed } from '../../hooks/FollowBack';
import { VERTICAL_SLIDER_WIDTH } from '../../components/ZoomControls';

/** A note of `part`, on its own staff, struck `seconds` into the recording. */
const note = (id: string, date: number, part: number, seconds: number) =>
    alignedNote(id, date, { part, staff: String(part), 'milliseconds.date': seconds * 1000 });

/** Part one on every quarter, part two on every half (a subset of part one's dates). */
const alignment = () =>
    new Alignment([
        note('a1', 0, 1, 0),
        note('a2', 720, 1, 0.5),
        note('a3', 1440, 1, 1),
        note('a4', 2160, 1, 1.5),
        note('b1', 0, 2, 0),
        note('b2', 1440, 2, 1),
    ]);

/** The desk over `alignment()`, starting from `secondary`, with the residual `mpm` leaves. */
const mount = (
    part: Scope,
    secondary: SecondaryData = {},
    mpm: Mpm = createMpm(),
    options: DeskOptions = {},
) => {
    const msm = alignment();
    const desk = renderDesk(TempoDesk, {
        msm,
        mpm,
        residual: deriveResidual(msm, mpm),
        part,
        secondary,
        ...options,
    });
    const held = () => scopeData(desk.secondary().tempo, part);
    return {
        ...desk,
        /** The curves the skyline is drawing, against the ones the work file still holds. */
        drawn: () => document.querySelectorAll('g.drawnLine'),
        drawnLines: () => held().drawnLines?.length ?? 0,
        /** How many boxes the work file holds, against the ones the skyline is drawing. */
        storedBoxes: () => held().tempoCluster?.length ?? 0,
        /** The next fit landing: the chain's answer is a new document every time. */
        fit: (next: Mpm) => desk.rerender({ mpm: next, residual: deriveResidual(msm, next) }),
    };
};

const extentsOf = (selector: string) =>
    [...document.querySelectorAll(selector)]
        .map((box) => ({
            start: Number(box.getAttribute('data-start')),
            length: Number(box.getAttribute('data-length')),
        }))
        .sort((a, b) => a.start - b.start || a.length - b.length);

/** The measured boxes alone; the metre's have their own tests below. */
const measured = (part: Scope, secondary: SecondaryData = {}) => {
    const { unmount } = mount(part, secondary);
    const boxes = extentsOf('polygon.box:not([data-derived])');
    unmount();
    return boxes;
};

describe('the skyline follows the scope', () => {
    it('seeds its boxes from the selected part alone', () => {
        expect(measured(0)).toEqual([
            { start: 0, length: 720 },
            { start: 720, length: 720 },
            { start: 1440, length: 720 },
            { start: 2160, length: 720 },
        ]);

        // Two boxes: the last chord is bounded by its own longest note.
        expect(measured(1)).toEqual([
            { start: 0, length: 1440 },
            { start: 1440, length: 720 },
        ]);
    });

    it('does not hand a part the boxes a pre-scope file stored', () => {
        // The shape `latest/work.json` carries: one undivided bag, written under Global.
        const stored: SecondaryData = {
            tempo: { tempoCluster: [{ date: { start: 0, end: 2880 }, selected: false, silent: false }] },
        };

        expect(measured('global', stored)).toEqual([{ start: 0, length: 2880 }]);
        expect(measured(1, stored)).toEqual([
            { start: 0, length: 1440 },
            { start: 1440, length: 720 },
        ]);
    });
});

describe('the boxes the metre adds', () => {
    it('draws the levels the signature implies over the measured boxes', () => {
        // Four quarters and no time signature, so common time: two halves and the bar over them.
        const { bar } = mount(0);
        expect(extentsOf('polygon.box[data-derived]')).toEqual([
            { start: 0, length: 1440 },
            { start: 0, length: 2880 },
            { start: 1440, length: 1440 },
        ]);

        fireEvent.click(within(bar).getByRole('checkbox', { name: 'Metre' }));
        expect(extentsOf('polygon.box[data-derived]')).toEqual([]);
    });

    it('keeps them out of the work file', () => {
        const { storedBoxes } = mount(0);
        expect(storedBoxes()).toBe(0);

        // Selecting a box stores the four measured boxes, not the seven shown.
        fireEvent.click(document.querySelector('polygon.box:not([data-derived])')!);
        expect(storedBoxes()).toBe(4);
    });
});

const withOneTempo = () => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 0, { date: 0, bpm: 90, beatLength: 0.25, id: 't1' });
    return mpm;
};

const oneDrawnLine: SecondaryData = {
    tempo: {
        byScope: {
            '0': {
                drawnLines: [
                    {
                        from: { seconds: 0.5, bpm: 90 },
                        to: { seconds: 1, bpm: 120 },
                        meanTempoAt: 0.5,
                        beatLength: 0.25,
                        startTick: 720,
                        endTick: 1440,
                    },
                ],
            },
        },
    },
};

describe('what the skyline draws in draw mode', () => {
    it('keeps the written tempo curves on screen', () => {
        const { bar } = mount(0, {}, withOneTempo());
        expect(document.querySelectorAll('g.tempoLine')).toHaveLength(1);

        fireEvent.click(within(bar).getByRole('button', { name: 'Draw' }));
        expect(document.querySelectorAll('g.tempoLine')).toHaveLength(1);
    });

    it('does not restate a drawn curve as a tempo line', () => {
        const { bar } = mount(0, oneDrawnLine, withOneTempo());
        fireEvent.click(within(bar).getByRole('button', { name: 'Draw' }));

        expect(document.querySelectorAll('g.tempoLine')).toHaveLength(1);
    });
});

describe('a written curve', () => {
    /** A document with two written curves. */
    const withTwoTempos = () => {
        const mpm = withOneTempo();
        insertInstruction(mpm, 'tempo', 0, {
            date: 720,
            bpm: 90,
            transitionTo: 120,
            meanTempoAt: 0.5,
            beatLength: 0.25,
            id: 't2',
        });
        return mpm;
    };

    it('meets the pointer across a band much wider than the line it draws', () => {
        mount(0, {}, withTwoTempos());
        const curves = document.querySelectorAll('g.tempoLine');
        expect(curves).toHaveLength(2);

        for (const curve of curves) {
            const line = curve.querySelector('polyline:not(.tempoLineHit)')!;
            const hit = curve.querySelector('polyline.tempoLineHit')!;
            expect(hit.getAttribute('points')).toBe(line.getAttribute('points'));
            expect(Number(hit.getAttribute('stroke-width'))).toBeGreaterThanOrEqual(
                4 * Number(line.getAttribute('stroke-width')),
            );
            // Its own `pointer-events` would override the group's `none` under Draw.
            expect(hit).not.toHaveAttribute('pointer-events');
        }
    });

    it('states its flash once for the whole skyline, not once per curve', () => {
        mount(0, {}, withTwoTempos());
        const rules = [...document.querySelectorAll('style')].filter((style) =>
            style.textContent?.includes('@keyframes tempo-highlight-fade'),
        );
        expect(rules).toHaveLength(1);
    });
});

describe('the left edge of the desk', () => {
    it('stands the BPM scale beside the stretch slider, not under it', () => {
        mount(0, {}, withOneTempo());
        const slider = screen.getByRole('slider', { name: 'Vertical Stretch' });
        // The box the slider is positioned in, against the desk's left edge.
        const column = slider.closest('.MuiSlider-root')!.parentElement!;
        const scale = document.querySelector('line.verticalScale')!.closest('svg')!;

        expect(getComputedStyle(column).left).toBe('0px');
        expect(getComputedStyle(column).width).toBe(`${String(VERTICAL_SLIDER_WIDTH)}px`);
        expect(scale.style.left).toBe(`${String(VERTICAL_SLIDER_WIDTH)}px`);
    });
});

describe('the keys the skyline answers', () => {
    const skyline = () => document.querySelector('svg.skyline')!;
    const splitButton = (bar: HTMLElement) => within(bar).getByRole('button', { name: 'Split' });

    /** Two boxes selected, which is what `c` needs to have anything to combine. */
    const selectTwoBoxes = () => {
        fireEvent.click(document.querySelectorAll('polygon.box:not([data-derived])')[0]);
        fireEvent.click(document.querySelectorAll('polygon.box:not([data-derived])')[1], {
            shiftKey: true,
        });
    };

    it('combines on c and toggles Split on s', () => {
        const { bar, storedBoxes } = mount(0);
        selectTwoBoxes();
        expect(storedBoxes()).toBe(4);

        fireEvent.keyDown(skyline(), { key: 'c' });
        expect(storedBoxes()).toBe(5);

        fireEvent.keyDown(skyline(), { key: 's' });
        expect(splitButton(bar)).toHaveAttribute('aria-pressed', 'true');
    });

    it('lets a modified key past', () => {
        // ⌘S is the reflex that saves, and ⌘C copies; neither is the desk's to answer.
        const { bar, storedBoxes } = mount(0);
        selectTwoBoxes();

        fireEvent.keyDown(skyline(), { key: 'c', metaKey: true });
        fireEvent.keyDown(skyline(), { key: 's', metaKey: true });
        expect(storedBoxes()).toBe(4);
        expect(splitButton(bar)).toHaveAttribute('aria-pressed', 'false');
    });

    it('answers neither away from the skyline', () => {
        const { bar, storedBoxes } = mount(0);
        selectTwoBoxes();

        fireEvent.keyDown(document.body, { key: 'c' });
        fireEvent.keyDown(document.body, { key: 's' });
        expect(storedBoxes()).toBe(4);
        expect(splitButton(bar)).toHaveAttribute('aria-pressed', 'false');
    });

    it('keeps a Backspace that deleted boxes from the editor, and passes an idle one on', () => {
        // The editor removes the selected call on Backspace; a press that took boxes must stop.
        const { storedBoxes } = mount(0);
        const reachedEditor = vi.fn();
        document.addEventListener('keydown', reachedEditor);
        selectTwoBoxes();

        fireEvent.keyDown(skyline(), { key: 'Backspace' });
        expect(storedBoxes()).toBe(2);
        expect(reachedEditor).not.toHaveBeenCalled();

        fireEvent.keyDown(skyline(), { key: 'Backspace' });
        expect(storedBoxes()).toBe(2);
        expect(reachedEditor).toHaveBeenCalledTimes(1);

        document.removeEventListener('keydown', reachedEditor);
    });
});

describe('inserting the drawn curves', () => {
    /** The fit the click asks for: the drawn curve, as the chain writes it. */
    const withTheDrawnTempo = () => {
        const mpm = withOneTempo();
        insertInstruction(mpm, 'tempo', 0, {
            date: 720,
            bpm: 90,
            transitionTo: 120,
            meanTempoAt: 0.5,
            beatLength: 0.25,
            id: 't2',
        });
        return mpm;
    };

    it('keeps the curve on the skyline until the fit carrying it lands', () => {
        const { bar, addCall, drawn, drawnLines, fit } = mount(
            0,
            oneDrawnLine,
            withOneTempo(),
        );
        expect(drawn()).toHaveLength(1);

        fireEvent.click(within(bar).getByRole('button', { name: 'Insert' }));
        expect(addCall).toHaveBeenCalledTimes(1);
        expect(addCall.mock.calls[0][0].name).toBe('InsertTempo');

        // The chain owns the curve now, but the skyline shows it until the fit lands.
        expect(drawnLines()).toBe(0);
        expect(drawn()).toHaveLength(1);

        fit(withTheDrawnTempo());
        expect(drawn()).toHaveLength(0);
        expect(document.querySelectorAll('g.tempoLine')).toHaveLength(2);
    });

    it('keeps it where the chain answers nothing', () => {
        const mpm = withOneTempo();
        const { bar, drawn, fit } = mount(0, oneDrawnLine, mpm);

        fireEvent.click(within(bar).getByRole('button', { name: 'Insert' }));
        // A refused chain hands back no new document, and a curve that was not written stays.
        fit(mpm);
        expect(drawn()).toHaveLength(1);
    });
});

describe('the desk in the viewer', () => {
    const viewer = { editable: false };

    it('offers nothing to draw, split, insert or combine with, and keeps the Metre toggle', () => {
        const { bar } = mount(0, oneDrawnLine, withOneTempo(), viewer);

        for (const name of ['Draw', 'Split', 'Insert', 'Combine'])
            expect(within(bar).queryByRole('button', { name })).toBeNull();
        expect(within(bar).getByRole('checkbox', { name: 'Metre' })).toBeInTheDocument();
    });

    it('draws a part the tempo it performs: the global one, where it has none of its own', () => {
        // Every map of the published reconstruction is global.
        const mpm = createMpm();
        insertInstruction(mpm, 'tempo', 'global', { date: 0, bpm: 60, beatLength: 0.25, id: 'g0' });
        insertInstruction(mpm, 'tempo', 'global', { date: 720, bpm: 60, beatLength: 0.25, id: 'g1' });
        const inherited = mount(1, {}, mpm, viewer);
        const lines = document.querySelectorAll('g.tempoLine polyline:not(.tempoLineHit)');
        expect(lines).toHaveLength(2);
        // Placed by part two's own onsets, half way from 0 s to 1 s, rather than at zero.
        const startX = Number(lines[1].getAttribute('points')?.split(',')[0]);
        expect(startX).toBeCloseTo(0.5 * 20);
        inherited.unmount();

        // A part that has a map of its own performs that alone, so the global curve goes.
        insertInstruction(mpm, 'tempo', 0, { date: 0, bpm: 90, beatLength: 0.25, id: 'p0' });
        insertInstruction(mpm, 'tempo', 0, { date: 1440, bpm: 100, beatLength: 0.25, id: 'p1' });
        mount(0, {}, mpm, viewer);
        expect(document.querySelectorAll('g.tempoLine')).toHaveLength(2);
    });

    it('neither selects, combines nor splits a box, and writes nothing back', () => {
        const { storedBoxes, addCall } = mount(0, {}, createMpm(), viewer);
        const boxes = document.querySelectorAll('polygon.box:not([data-derived])');

        fireEvent.click(boxes[0]);
        fireEvent.click(boxes[1], { shiftKey: true });
        fireEvent.click(boxes[2], { shiftKey: true, altKey: true });
        const skyline = document.querySelector('svg.skyline')!;
        fireEvent.keyDown(skyline, { key: 'c' });
        fireEvent.keyDown(skyline, { key: 's' });
        fireEvent.keyDown(skyline, { key: 'Backspace' });

        expect(storedBoxes()).toBe(0);
        expect(document.querySelectorAll('polygon.box:not([data-derived])')).toHaveLength(4);
        expect(document.querySelector('svg.skyline')).not.toHaveStyle({ cursor: 'crosshair' });
        expect(addCall).not.toHaveBeenCalled();
    });

    it('follows a box back to Base Text, at the notes struck where it begins', () => {
        const follow = vi.fn();
        const { storedBoxes } = mount('global', {}, createMpm(), { ...viewer, follow });
        const box = document.querySelector('polygon.box:not([data-derived])[data-start="1440"]')!;

        expect(box).toHaveStyle({ cursor: 'pointer' });
        fireEvent.click(box);

        // Both hands strike at 1440, and the scope is the piece, so both notes are followed.
        expect(follow).toHaveBeenCalledTimes(1);
        const [followed] = follow.mock.calls[0] as [Followed];
        expect(followed.date).toBe(1440);
        expect([...followed.notes].sort()).toEqual(['a3', 'b2']);
        expect(storedBoxes()).toBe(0);
    });

    it('follows only the notes of the part on the picker', () => {
        const follow = vi.fn();
        mount(0, {}, createMpm(), { ...viewer, follow });

        fireEvent.click(document.querySelector('polygon.box:not([data-derived])[data-start="1440"]')!);

        expect((follow.mock.calls[0] as [Followed])[0].notes).toEqual(['a3']);
    });
});

describe('a box clicked in the editor', () => {
    it('is selected, and follows nothing', () => {
        const follow = vi.fn();
        mount(0, {}, createMpm(), { follow });
        const box = () => document.querySelector('polygon.box:not([data-derived])[data-start="1440"]')!;

        expect(box()).not.toHaveStyle({ cursor: 'pointer' });
        fireEvent.click(box());

        expect(follow).not.toHaveBeenCalled();
        expect(box()).toHaveAttribute('stroke-width', '2');
    });
});

describe('what a selected call was fitted to', () => {
    /** A tempo over part one's second and third quarters, fitted to the chords at both ends. */
    const selection = {
        outcomes: [
            {
                id: 'tempo call',
                elements: ['t1'],
                range: { from: 720, to: 1440 },
                evidence: ['a2', 'a3'],
            },
        ],
        active: new Set(['tempo call']),
    };

    const marked = (selector: string) =>
        [...document.querySelectorAll(`${selector}[data-evidence]`)].map((element) =>
            Number(element.getAttribute(selector.startsWith('polygon') ? 'data-start' : 'data-date')),
        );

    it('marks the onsets it read and the interval between them, in the editor and the viewer', () => {
        for (const editable of [true, false]) {
            const { unmount } = mount(0, {}, withOneTempo(), { editable, ...selection });
            expect(marked('line.onset')).toEqual([720, 1440]);
            // Only the box from 720 to 1440 has both ends among the call's onsets.
            expect(marked('polygon.box:not([data-derived])')).toEqual([720]);
            unmount();
        }
    });

    it('marks nothing with no call selected', () => {
        mount(0, {}, withOneTempo());
        expect(document.querySelectorAll('[data-evidence]')).toHaveLength(0);
    });
});
