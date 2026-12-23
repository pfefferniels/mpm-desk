import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { convertMeiToMsm } from 'espressivo';
import { Alignment } from '../../fitting/alignment';
import { asMSM } from '../../fitting/asMSM';
import { InsertDynamicsGradient, rampVelocities } from '../../fitting/transformers/ornamentation/InsertDynamicsGradient';
import { StylizeOrnamentation } from '../../fitting/transformers/ornamentation/StylizeOrnamentation';
import { isCallOf, type OptionsOf } from '../../fitting/calls';
import { wasSounded } from '../noteTiming';
import { createMpm } from '../../fitting/instructions/index';
import type { Scope } from '../../fitting/instructions/index';
import { deriveResidual } from '../../fitting/residual';
import { renderDesk, type DeskOptions } from '../../test/desk';
import { publishedPath } from '../../test/published';
import { DynamicsGradientDesk } from './DynamicsGradientDesk';

/** The shipped transcription on one reading, as a desk sees it after `MakeChoice`. */
let msm: Alignment;

beforeAll(() => {
    const mei = readFileSync(publishedPath('mei'), 'utf-8');
    const takes = asMSM(mei, convertMeiToMsm(mei)[0]!.msm);
    const [preferred] = takes.sources();
    msm = new Alignment(
        takes.allNotes.filter((note) => note.source === preferred),
        takes.timeSignatures,
    );
});

/** The desk over `msm`, the shipped transcription on one reading unless given. */
const mount = (part: Scope, { msm: score = msm, mpm = createMpm(), ...options }: DeskOptions = {}) => {
    const desk = renderDesk(DynamicsGradientDesk, {
        msm: score,
        mpm,
        residual: deriveResidual(score, mpm),
        part,
        ...options,
    });
    return {
        ...desk,
        /** One group per chord whose ramp is still to be drawn: all of them, with an empty MPM. */
        chords: () => document.querySelectorAll('svg g[data-date]'),
        /** The hull, one quadrilateral joining each chord to the next. */
        hull: () => document.querySelectorAll('svg polygon'),
    };
};

describe('what the dynamics gradient desk plots', () => {
    it('draws the chords of the scope on the picker, and no others', () => {
        const inScope = (part: Scope) => {
            const desk = mount(part);
            const counts = { chords: desk.chords().length, hull: desk.hull().length };
            desk.unmount();
            return counts;
        };

        // 100 of the 215 chords carry notes from both parts.
        expect(msm.in('global').chords()).toHaveProperty('size', 215);
        expect(msm.in(0).chords()).toHaveProperty('size', 183);
        expect(msm.in(1).chords()).toHaveProperty('size', 132);

        // The hull joins consecutive chords, so it is one short of them.
        expect(inScope('global')).toEqual({ chords: 215, hull: 214 });
        expect(inScope(0)).toEqual({ chords: 183, hull: 182 });
        expect(inScope(1)).toEqual({ chords: 132, hull: 131 });
    });

    /** The recording lies between 35 and 62; a correction takes a note down to 8. */
    it('runs its axis past every chord, the softest a correction left included', () => {
        const [, chord] = [...msm.in('global').chords()].find(([, notes]) => notes.length > 1)!;
        const softened = chord[0]!;
        const score = new Alignment(
            msm.allNotes.map((note) => (note === softened ? { ...note, velocity: 8 } : note)),
            msm.timeSignatures,
        );
        mount('global', { msm: score });

        // The scale's column is laid over the scroller the plot is in, just before it.
        const plot = document.querySelector('svg polygon')!.closest('svg')!;
        const scale = plot.parentElement!.previousElementSibling!;
        const axis = scale.querySelector('line')!;
        const top = Number(axis.getAttribute('y1'));
        const bottom = Number(axis.getAttribute('y2'));

        const drawn = [
            ...[...plot.querySelectorAll('polygon')].flatMap((hull) =>
                hull.getAttribute('points')!.split(' ').map((corner) => Number(corner.split(',')[1])),
            ),
            ...[...plot.querySelectorAll('line')].flatMap((line) => [
                Number(line.getAttribute('y1')),
                Number(line.getAttribute('y2')),
            ]),
        ];
        expect(Math.min(...drawn)).toBeGreaterThanOrEqual(top);
        expect(Math.max(...drawn)).toBeLessThanOrEqual(bottom);

        const labels = [...scale.querySelectorAll('text')].map((label) => Number(label.textContent));
        expect(Math.min(...labels)).toBeLessThanOrEqual(8);
    });
});

/**
 * Both handles commit the velocity under the pointer as the chord's standard, and hand the
 * transformer a ramp in the units a `<dynamicsGradient>` takes.
 */
describe('what a click on a chord commits', () => {
    /** A fully sounded chord whose ramp, the velocities sorted, runs the given way. */
    const chordRunning = (upwards: boolean) => {
        for (const [date, notes] of msm.in('global').chords()) {
            if (notes.length < 2 || !notes.every(wasSounded)) continue;
            const ramp = rampVelocities(notes, true);
            const first = ramp[0]!;
            const last = ramp[ramp.length - 1]!;
            if (upwards ? first < last : first > last) return { date, first, last };
        }
        throw new Error(`no chord rolls ${upwards ? 'up' : 'down'}`);
    };

    /**
     * Clicks a handle of the chord this far down its band: 0 on the loudest note, 1 on the
     * softest. jsdom lays nothing out, so the band's height is given by hand.
     */
    const click = (date: number, handle: 'line' | 'circle', down: number) => {
        const group = document.querySelector(`svg g[data-date="${String(date)}"]`)!;
        const rect = group.querySelector('rect')!;
        rect.getBoundingClientRect = () => ({ top: 0, height: 100 }) as DOMRect;
        const clientY = 100 * down;
        if (handle === 'circle') fireEvent.mouseMove(rect, { clientY });
        fireEvent.click(group.querySelector(handle)!, { clientY });
    };

    const committed = (desk: ReturnType<typeof mount>, date: number) => {
        expect(desk.addCall).toHaveBeenCalledTimes(1);
        const [sent] = desk.addCall.mock.calls[0]!;
        if (!isCallOf('InsertDynamicsGradient')(sent)) throw new Error('the click wrote no gradient');
        // Typed as the transformer's own union, which `in` narrows; the call's open record does not.
        const options: OptionsOf<'InsertDynamicsGradient'> = sent.options;
        if (!('gradient' in options)) throw new Error('the click wrote a default, not a chord');
        expect(options.scope).toBe('global');
        expect(options.date).toBe(date);
        return options.gradient;
    };

    /** The velocity the transformer will leave every note of the chord at, given this ramp. */
    const standardOf = (gradient: { from: number; to: number }, first: number, last: number) =>
        first - gradient.from * ((last - first) / (gradient.to - gradient.from));

    it.each([
        ['a crescendo has the loudest note at the end of its ramp', true, { from: -1, to: 0 }],
        ['a chord rolled loud to soft has it at the start, and is not mirrored', false, { from: 0, to: 1 }],
    ])('%s', (_, upwards, expected) => {
        const { date, first, last } = chordRunning(upwards);
        const desk = mount('global');
        click(date, 'line', 0);

        const gradient = committed(desk, date);
        expect(gradient).toEqual(expected);
        expect(standardOf(gradient, first, last)).toBeCloseTo(Math.max(first, last));
    });

    it('the circle commits the same choice as the line', () => {
        const { date } = chordRunning(true);
        const desk = mount('global');
        click(date, 'circle', 0);

        expect(committed(desk, date)).toEqual({ from: -1, to: 0 });
    });

    it('the standard follows the pointer down the band', () => {
        const { date, first, last } = chordRunning(true);
        const desk = mount('global');
        click(date, 'line', 0.5);

        const gradient = committed(desk, date);
        expect(gradient).toEqual({ from: -0.5, to: 0.5 });
        expect(standardOf(gradient, first, last)).toBeCloseTo((first + last) / 2);
    });
});

describe('in the viewer', () => {
    it('has no bar, and a chord offers no handle to commit a ramp with', () => {
        const desk = mount('global', { editable: false });

        expect(document.querySelector('button')).toBeNull();

        const group = document.querySelector('svg g[data-date]')!;
        const rect = group.querySelector('rect')!;
        rect.getBoundingClientRect = () => ({ top: 0, height: 100 }) as DOMRect;
        fireEvent.mouseMove(rect, { clientY: 50 });
        expect(group.querySelector('circle')).toBeNull();

        fireEvent.click(group.querySelector('line')!, { clientY: 50 });
        expect(desk.addCall).not.toHaveBeenCalled();
    });
});

describe('what a selected call was fitted to', () => {
    it('marks the notes of the chord the ramp was fitted to, and no other chord', () => {
        const [date, notes] = [...msm.in('global').chords()].find(([, chord]) => chord.length > 2)!;
        mount('global', {
            active: ['gradient'],
            outcomes: [
                {
                    id: 'gradient',
                    elements: [`ornament_${String(date)}`],
                    range: { from: date, to: null },
                    evidence: notes.map((note) => note['xml:id']),
                },
            ],
        });

        const marked = [...document.querySelectorAll('[data-evidence]')];
        expect(marked.map((group) => group.getAttribute('data-evidence'))).toEqual([String(date)]);
        expect(marked[0]!.querySelectorAll('circle')).toHaveLength(notes.length);
    });
});

describe('a chord a ramp has been written for', () => {
    // Stylizing replaces the ornament's own definition with a shared one.
    it.each([
        ['before', false],
        ['after', true],
    ])('shows the velocities it was fitted to and the standard chosen, %s stylizing', (_, stylized) => {
        const [date] = [...msm.in('global').chords()].find(
            ([, chord]) =>
                chord.length > 1 &&
                chord.every(wasSounded) &&
                new Set(chord.map((note) => note.velocity)).size > 1,
        )!;

        // As the editor's chain runs it: the call writes into a copy of the recording.
        const fitted = msm.deepClone();
        const mpm = createMpm();
        InsertDynamicsGradient.run(
            { scope: 'global', date, gradient: { from: -1, to: 0 }, sortVelocities: false },
            fitted,
            mpm,
        );
        if (stylized) {
            StylizeOrnamentation.run(
                { tickTolerance: 10, gradientTolerance: 0.1, intensityTolerance: 0.3 },
                fitted,
                mpm,
            );
        }
        const left = fitted.in('global').chords().get(date)!;
        expect(new Set(left.map((note) => note.velocity)).size).toBe(1);

        const at = (element: Element) => ['x1', 'x2', 'y1', 'y2'].map((name) => element.getAttribute(name));

        // The chord as drawn before the call, its handle's line.
        const before = mount('global');
        const recorded = at(document.querySelector(`svg g[data-date="${String(date)}"] line`)!);
        before.unmount();
        expect(recorded[2]).not.toBe(recorded[3]);

        mount('global', { msm: fitted, corrected: msm, mpm });
        expect(document.querySelector(`svg g[data-date="${String(date)}"]`)).toBeNull();
        expect(at(document.querySelector(`[data-recorded="${String(date)}"]`)!)).toEqual(recorded);

        // `{ from: -1, to: 0 }` puts the standard at the end of the ramp.
        const standard = document.querySelector('[data-standard]')!;
        expect(Number(standard.getAttribute('data-standard'))).toBe(left[0]!.velocity);
        const ramp = standard.parentElement!.querySelector('line')!;
        expect([ramp.getAttribute('y1'), ramp.getAttribute('y2')]).toContain(standard.getAttribute('cy'));
    });
});
