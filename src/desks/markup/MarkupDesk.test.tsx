/**
 * The markup desk, over the reconstruction the app ships: the document arrives readable, a
 * selected call lands on its elements, a click on an instruction opens the desk that wrote it,
 * and the pane toggle survives MUI's `null`.
 */
import { describe, expect, it, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fireEvent, within } from '@testing-library/react';
import type { Alignment } from '../../fitting/alignment';
import { oneCallPerInstruction } from '../../test/oneCallPerInstruction';
import { renderDesk } from '../../test/desk';
import { parseMPM } from '../../fitting/instructions/index';
import { MarkupDesk } from './MarkupDesk';

const performanceMpm = readFileSync('src/test/fixtures/performance.mpm', 'utf-8');
const scoreMsm = readFileSync('src/test/fixtures/score.msm', 'utf-8');
const mpm = parseMPM(performanceMpm);
const { calls, outcomes } = oneCallPerInstruction(mpm);

/** A call that wrote at least one element, and the first element it wrote. */
const writer = calls.find((call) => (call.elements ?? []).length > 0)!;
const written = writer.elements![0];

/** The alignment, stated as the things this desk and the harness ask of it. */
const alignment = {
    allNotes: [],
    serialize: () => scoreMsm,
    serializeScore: () => scoreMsm,
} as unknown as Alignment;

/** The desk under the editor's selection, `active` selected to begin with. */
const mount = (active: readonly string[] = []) => {
    const desk = renderDesk(MarkupDesk, {
        msm: alignment,
        mpm,
        performanceXml: performanceMpm,
        calls,
        outcomes,
        active,
        live: true,
    });
    return {
        ...desk,
        bar: within(desk.bar),
        rows: () => [...desk.container.querySelectorAll('[data-line]')],
    };
};

beforeAll(() => {
    // jsdom has no layout and no `scrollIntoView`, which the desk calls on every move.
    Element.prototype.scrollIntoView = vi.fn();
});

describe('MarkupDesk', () => {
    it('shows the document as lines rather than as one', () => {
        const { rows } = mount();

        expect(rows().length).toBeGreaterThan(1000);
        expect(rows()[0].textContent).toContain('<mpm');
    });

    it('names both documents, and switches between them', () => {
        const { bar, rows } = mount();

        expect(bar.getByRole('button', { name: 'MPM' })).toBeInTheDocument();
        expect(bar.getByRole('button', { name: 'MSM' })).toBeInTheDocument();
        expect(rows()[0].textContent).toContain('<mpm');

        fireEvent.click(bar.getByRole('button', { name: 'MSM' }));

        expect(rows()[0].textContent).toContain('<msm');
    });

    /** A click on the pressed button must do nothing; MUI answers it with `null`. */
    it('stays on the pane you click twice', () => {
        const { bar, rows } = mount();

        fireEvent.click(bar.getByRole('button', { name: 'MSM' }));
        fireEvent.click(bar.getByRole('button', { name: 'MSM' }));

        expect(rows()[0].textContent).toContain('<msm');
    });

    it('lights the lines a selected call wrote', () => {
        const { container } = mount([writer.id]);

        const lit = [...container.querySelectorAll('[data-active]')];
        expect(lit.length).toBe(new Set(writer.elements).size);
        expect(lit.map((row) => row.getAttribute('data-id'))).toContain(written);
    });

    it('opens the desk that wrote an instruction when its line is clicked', () => {
        const view = mount();

        fireEvent.click(view.container.querySelector(`[data-id="${written}"]`)!);

        expect(view.focusCall).toHaveBeenCalledWith(writer.id);
    });

    it('names the element on its line', () => {
        const view = mount();
        const row = view.container.querySelector(`[data-id="${written}"]`)!;

        expect(row.getAttribute('title')).toBe(written);
    });

    /** Structure is not something the editor can talk about: only elements carry ids. */
    it('leaves a line with no xml:id inert', () => {
        const view = mount();
        const structural = view.rows().find((row) => !row.hasAttribute('data-id'))!;

        fireEvent.click(structural);

        expect(view.focusCall).not.toHaveBeenCalled();
    });

    /** The recording is not the document the calls wrote, so its lines answer to nothing. */
    it('leaves the recording pane inert', () => {
        const view = mount();
        fireEvent.click(view.bar.getByRole('button', { name: 'MSM' }));

        expect(view.container.querySelector('[data-id]')).toBeNull();
    });

    /** The line numbers are a CSS counter, which find-in-page and `textContent` do not see. */
    it('leaves searching to the browser, and keeps the line numbers out of its way', () => {
        const view = mount();

        expect(view.bar.queryByLabelText('Find')).toBeNull();
        expect(view.rows()[1].textContent).toBe('  <metadata>');

        // jsdom renders no pseudo-element, so whether the numbers are drawn is asked of the
        // stylesheet.
        const css = [...document.querySelectorAll('style')].map((tag) => tag.textContent).join('');
        expect(css).toContain('counter-increment:markup-line');
        expect(css).toContain('content:counter(markup-line)');
    });

    it('offers the MIDI as the one export, the markup being in the archive already', () => {
        const { bar } = mount();

        expect(bar.getByRole('button', { name: 'Download MIDI' })).toBeInTheDocument();
        expect(bar.queryByRole('button', { name: /Download MPM/ })).toBeNull();
        expect(bar.queryByRole('button', { name: /Clipboard/ })).toBeNull();
    });
});
