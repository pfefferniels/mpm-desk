import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { convertMeiToMsm } from 'espressivo';
import { Alignment } from '../../fitting/alignment';
import { asMSM } from '../../fitting/asMSM';
import {
    InsertDynamicsGradient,
    rampVelocities,
} from '../../fitting/transformers/ornamentation/InsertDynamicsGradient';
import { StylizeOrnamentation } from '../../fitting/transformers/ornamentation/StylizeOrnamentation';
import { wasSounded } from '../noteTiming';
import { CallSelectionProvider } from '../../hooks/CallSelection';
import { EditingContext } from '../../hooks/Editing';
import type { CallOutcome } from '../../fitting/fit';
import { DeskToolbarProvider } from '../../components/DeskToolbar';
import { NotesProvider } from '../../hooks/NotesProvider';
import { ScrollSyncProvider } from '../../hooks/ScrollSyncProvider';
import { ZoomContext } from '../../hooks/ZoomProvider';
import { createMpm } from '../../fitting/instructions/index';
import type { Mpm, Scope } from '../../fitting/instructions/index';
import { deriveResidual } from '../../fitting/residual';
import { publishedPath } from '../../test/published';
import { DynamicsGradientDesk } from './DynamicsGradientDesk';

/**
 * The shipped transcription on one reading, as in `ArticulationDesk.test.tsx` — `asMSM` makes a
 * note per `<when>`, and a desk only ever sees a score `MakeChoice` has run over.
 */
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

interface RenderOptions {
    /** False to render the desk as the viewer has it. */
    editable?: boolean;
    /** The calls selected, and what the run reported for them. */
    selected?: { ids: string[]; outcomes: CallOutcome[] };
    /** The score the desk plots, the shipped transcription on one reading unless given. */
    score?: Alignment;
    /** The recording as the corrections left it, where the chain has written back into `score`. */
    corrected?: Alignment;
    /** The performance the chain wrote, empty unless given. */
    mpm?: Mpm;
}

const renderDesk = (
    part: Scope,
    { editable = true, selected, score = msm, corrected, mpm = createMpm() }: RenderOptions = {},
) => {
    const bar = document.createElement('div');
    document.body.appendChild(bar);

    const addTransformer = vi.fn<(transformer: InsertDynamicsGradient) => void>();
    const { unmount } = render(
        <EditingContext value={editable}>
            <ZoomContext
                value={{ symbolic: { stretchX: 0.1 }, physical: { stretchX: 20 }, setStretchX: vi.fn() }}
            >
                <NotesProvider notes={score.allNotes}>
                    <ScrollSyncProvider
                        symbolicZoom={0.1}
                        physicalZoom={20}
                        tickToSeconds={(tick) => tick / 1440}
                        secondsToTick={(seconds) => seconds * 1440}
                    >
                        <CallSelectionProvider
                            calls={[]}
                            outcomes={selected?.outcomes ?? []}
                            activeCallIds={new Set(selected?.ids ?? [])}
                            setActiveCallIds={vi.fn()}
                            onRemoveCalls={vi.fn()}
                            focusCall={vi.fn()}
                        >
                            <DeskToolbarProvider target={bar}>
                                <DynamicsGradientDesk
                                    part={part}
                                    msm={score}
                                    corrected={corrected}
                                    mpm={mpm}
                                    residual={deriveResidual(score, mpm)}
                                    performanceXml=""
                                    secondary={{}}
                                    setSecondary={vi.fn()}
                                    addTransformer={addTransformer}
                                />
                            </DeskToolbarProvider>
                        </CallSelectionProvider>
                    </ScrollSyncProvider>
                </NotesProvider>
            </ZoomContext>
        </EditingContext>,
    );

    return {
        /** One group per chord whose ramp is still to be drawn, which with an empty MPM is all of them. */
        chords: () => document.querySelectorAll('svg g[data-date]'),
        /** The hull, one quadrilateral joining each chord to the next. */
        hull: () => document.querySelectorAll('svg polygon'),
        /** The calls the plot's handles wrote. */
        addTransformer,
        dispose: () => {
            unmount();
            bar.remove();
        },
    };
};

describe('what the dynamics gradient desk plots', () => {
    it('draws the chords of the scope on the picker, and no others', () => {
        const inScope = (part: Scope) => {
            const desk = renderDesk(part);
            const counts = { chords: desk.chords().length, hull: desk.hull().length };
            desk.dispose();
            return counts;
        };

        // The two parts together hold more chords than the score does, because 100 of the 215
        // carry notes from both. Drawn globally, either part would draw all 215.
        expect(msm.in('global').chords()).toHaveProperty('size', 215);
        expect(msm.in(0).chords()).toHaveProperty('size', 183);
        expect(msm.in(1).chords()).toHaveProperty('size', 132);

        // The hull joins consecutive chords, so it is one short of them wherever the two agree.
        // Where they did not, the ramps drawn were the extremes of chords the hull never covered.
        expect(inScope('global')).toEqual({ chords: 215, hull: 214 });
        expect(inScope(0)).toEqual({ chords: 183, hull: 182 });
        expect(inScope(1)).toEqual({ chords: 132, hull: 131 });
    });

    /**
     * The axis ran from 30 to 70 whatever the chords were. The shipped transcription is recorded
     * between 35 and 62, but the corrections in WM 225 take its softest notes down to 8, and the
     * hull ran on below the end of the axis.
     */
    it('runs its axis past every chord, the softest a correction left included', () => {
        const [, chord] = [...msm.in('global').chords()].find(([, notes]) => notes.length > 1)!;
        const softened = chord[0]!;
        const score = new Alignment(
            msm.allNotes.map((note) => (note === softened ? { ...note, velocity: 8 } : note)),
            msm.timeSignatures,
        );
        const desk = renderDesk('global', { score });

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
        desk.dispose();
    });
});

/**
 * Both handles commit the velocity the pointer is on as the chord's standard, and what they hand
 * the transformer is a ramp in the units a `<dynamicsGradient>` takes. Not the two extremes'
 * onsets in seconds (issue #29), and not a pair read off the band from soft to loud whichever way
 * the chord actually rolled.
 */
describe('what a click on a chord commits', () => {
    /**
     * A chord every note of which the recording sounded and whose ramp, the velocities sorted,
     * runs the given way. The shipped transcription rolls both ways.
     */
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
     * Click one of a chord's handles with the pointer this far down its band: 0 on the loudest
     * note along the top edge, 1 on the softest along the bottom. jsdom lays nothing out, so the
     * band is given its height by hand.
     */
    const click = (date: number, handle: 'line' | 'circle', down: number) => {
        const group = document.querySelector(`svg g[data-date="${String(date)}"]`)!;
        const rect = group.querySelector('rect')!;
        rect.getBoundingClientRect = () => ({ top: 0, height: 100 }) as DOMRect;
        const clientY = 100 * down;
        if (handle === 'circle') fireEvent.mouseMove(rect, { clientY });
        fireEvent.click(group.querySelector(handle)!, { clientY });
    };

    const committed = (desk: ReturnType<typeof renderDesk>, date: number) => {
        expect(desk.addTransformer).toHaveBeenCalledTimes(1);
        const [transformer] = desk.addTransformer.mock.calls[0]!;
        const options = transformer.options;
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
        const desk = renderDesk('global');
        click(date, 'line', 0);

        const gradient = committed(desk, date);
        expect(gradient).toEqual(expected);
        expect(standardOf(gradient, first, last)).toBeCloseTo(Math.max(first, last));
        desk.dispose();
    });

    it('the circle commits the same choice as the line', () => {
        const { date } = chordRunning(true);
        const desk = renderDesk('global');
        click(date, 'circle', 0);

        expect(committed(desk, date)).toEqual({ from: -1, to: 0 });
        desk.dispose();
    });

    it('the standard follows the pointer down the band', () => {
        const { date, first, last } = chordRunning(true);
        const desk = renderDesk('global');
        click(date, 'line', 0.5);

        const gradient = committed(desk, date);
        expect(gradient).toEqual({ from: -0.5, to: 0.5 });
        expect(standardOf(gradient, first, last)).toBeCloseTo((first + last) / 2);
        desk.dispose();
    });
});

describe('in the viewer', () => {
    it('has no bar, and a chord offers no handle to commit a ramp with', () => {
        const desk = renderDesk('global', { editable: false });

        expect(document.querySelector('button')).toBeNull();

        const group = document.querySelector('svg g[data-date]')!;
        const rect = group.querySelector('rect')!;
        rect.getBoundingClientRect = () => ({ top: 0, height: 100 }) as DOMRect;
        fireEvent.mouseMove(rect, { clientY: 50 });
        expect(group.querySelector('circle')).toBeNull();

        fireEvent.click(group.querySelector('line')!, { clientY: 50 });
        expect(desk.addTransformer).not.toHaveBeenCalled();
        desk.dispose();
    });
});

describe('what a selected call was fitted to', () => {
    it('marks the notes of the chord the ramp was fitted to, and no other chord', () => {
        const [date, notes] = [...msm.in('global').chords()].find(([, chord]) => chord.length > 2)!;
        const desk = renderDesk('global', {
            selected: {
                ids: ['gradient'],
                outcomes: [
                    {
                        id: 'gradient',
                        elements: [`ornament_${String(date)}`],
                        range: { from: date, to: null },
                        evidence: notes.map((note) => note['xml:id']),
                    },
                ],
            },
        });

        const marked = [...document.querySelectorAll('[data-evidence]')];
        expect(marked.map((group) => group.getAttribute('data-evidence'))).toEqual([String(date)]);
        expect(marked[0]!.querySelectorAll('circle')).toHaveLength(notes.length);
        desk.dispose();
    });
});

describe('a chord a ramp has been written for', () => {
    // Stylizing moves the ramp's ends off the ornament into the definition it names.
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

        // The chain as the editor runs it: the call writes into a copy of the recording.
        const fitted = msm.deepClone();
        const mpm = createMpm();
        new InsertDynamicsGradient({
            scope: 'global',
            date,
            gradient: { from: -1, to: 0 },
            sortVelocities: false,
        }).run(fitted, mpm);
        if (stylized) new StylizeOrnamentation().run(fitted, mpm);
        const left = fitted.in('global').chords().get(date)!;
        expect(new Set(left.map((note) => note.velocity)).size).toBe(1);

        // The chord as it was drawn before the call, its handle's line.
        const before = renderDesk('global');
        const line = document.querySelector(`svg g[data-date="${String(date)}"] line`)!;
        const at = (element: Element) =>
            ['x1', 'x2', 'y1', 'y2'].map((name) => element.getAttribute(name));
        const recorded = at(line);
        before.dispose();
        expect(recorded[2]).not.toBe(recorded[3]);

        const after = renderDesk('global', { score: fitted, corrected: msm, mpm });
        expect(document.querySelector(`svg g[data-date="${String(date)}"]`)).toBeNull();
        expect(at(document.querySelector(`[data-recorded="${String(date)}"]`)!)).toEqual(recorded);

        // The standard chosen, which `{ from: -1, to: 0 }` puts at the end of the ramp.
        const standard = document.querySelector('[data-standard]')!;
        expect(Number(standard.getAttribute('data-standard'))).toBe(left[0]!.velocity);
        const ramp = standard.parentElement!.querySelector('line')!;
        expect([ramp.getAttribute('y1'), ramp.getAttribute('y2')]).toContain(standard.getAttribute('cy'));
        after.dispose();
    });
});
