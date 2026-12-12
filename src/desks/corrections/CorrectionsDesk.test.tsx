import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useReducer, useState } from 'react';
import { Alignment, type AlignedNote, type AlignedPedal } from '../../fitting/alignment';
import type { Call } from '../../model/Work';
import { EMPTY_WORK, initialHistory, workHistoryReducer } from '../../model/workReducer';
import { WorkDocumentProvider } from '../../hooks/WorkDocument';
import { CallSelectionProvider } from '../../hooks/CallSelection';
import { EditingContext } from '../../hooks/Editing';
import type { CallOutcome } from '../../fitting/fit';
import { DeskToolbarProvider } from '../../components/DeskToolbar';
import { TransportProvider } from '../../hooks/Transport';
import { TestTransport } from '../../test/transport';
import { NotesProvider } from '../../hooks/NotesProvider';
import { ScoreDocumentProvider } from '../../hooks/ScoreDocument';
import { ScrollSyncProvider } from '../../hooks/ScrollSyncProvider';
import { createMpm } from '../../fitting/instructions/index';
import { deriveResidual } from '../../fitting/residual';
import { Modify, isExpansion } from '../../fitting/transformers/modification/Modify';
import { CorrectPedal } from '../../fitting/transformers/modification/CorrectPedal';
import type { Travel } from '../../performance/pedalTravel';
import { CorrectionsDesk } from './CorrectionsDesk';
import { defaultPress } from './lineDraft';

/**
 * The desk, mounted.
 *
 * Not a screenshot in prose: what this checks is the one thing the hook tests below cannot, that
 * the two plots draw the recording and that a gesture on one of them turns into a `Modify` or a
 * `CorrectPedal` with the right selector and the right aspect. The velocity plot auditions notes
 * as the pointer passes them, which with no `PianoProvider` mounted reaches a piano that never
 * comes, so nothing needs stubbing.
 */

/**
 * An identity screen matrix, which jsdom has no notion of.
 *
 * Every drag on either plot goes through `svgPoint`, and `svgPoint` answers `null` where there is
 * no CTM — deliberately, so a caller decides what to do rather than being handed a plausible
 * origin. Under jsdom that is *always*, so without this stub no drag in this file could travel a
 * single pixel. Identity means a client coordinate is a user coordinate, which keeps the
 * arithmetic in the assertions readable.
 */
beforeAll(() => {
    const identity = { a: 1, inverse: () => identity };
    const proto = SVGSVGElement.prototype as unknown as {
        getScreenCTM: () => unknown;
        createSVGPoint: () => unknown;
    };
    proto.getScreenCTM = () => identity;
    proto.createSVGPoint = () => {
        const point = { x: 0, y: 0, matrixTransform: () => ({ x: point.x, y: point.y }) };
        return point;
    };
});

const note = (id: string, date: number, over: Partial<AlignedNote> = {}): AlignedNote => ({
    'xml:id': id,
    part: 1,
    staff: '1',
    layer: '1',
    date,
    duration: 720,
    pitchname: 'c',
    accidentals: 0,
    octave: 4,
    'milliseconds.date': date,
    'milliseconds.date.end': date + 500,
    'midi.pitch': 60,
    velocity: 64,
    ...over,
});

/** A switch, as a roll read by midi2exp records one. */
const pedal = (id: string): AlignedPedal => ({
    'xml:id': id,
    type: 'sustain',
    'milliseconds.date': 0,
    'milliseconds.date.end': 2000,
});

/** Half down at once, fully down after half a second, held, and up at two. */
const line: Travel = [
    { ms: 0, position: 0.5 },
    { ms: 500, position: 1 },
    { ms: 1500, position: 1 },
    { ms: 2000, position: 0 },
];

/** A press that carries its line, three seconds in. */
const pressWithLine = (id: string): AlignedPedal => ({
    'xml:id': id,
    type: 'sustain',
    'milliseconds.date': 3000,
    'milliseconds.date.end': 5000,
    travel: line,
});

const alignment = (notes: readonly AlignedNote[] = [note('a', 0), note('b', 720, { velocity: 80 })]) => {
    const msm = new Alignment(notes.map((n) => ({ ...n })));
    msm.pedals = [pedal('p1'), pressWithLine('p2')];
    return msm;
};

/**
 * The desk under the providers it reads, with the editor's own answer to `addTransformer`.
 *
 * A sent call lands in the chain immediately — that is what `App` does, and the desk depends on
 * it: the correction it is optimistically drawing is held out of the ghosts by *matching* the
 * call now in `calls`. A spy that recorded the call and dropped it would leave the hold-out with
 * nothing to cancel, and the ghost would appear on the wrong side of the dot.
 *
 * `msm` deliberately does not change. The alignment is an output of the fit, which does not run
 * here, so the desk stays in the state it is in between sending a correction and being answered.
 * The pristine copy the line ghosts are read from is therefore the same recording.
 */
interface MountOptions {
    /** False to mount the desk as the viewer has it. */
    editable?: boolean;
    /** The calls selected, and what the run reported for them. */
    selected?: { ids: string[]; outcomes: CallOutcome[] };
    /** The recording, where the two notes of the default one will not do. */
    notes?: readonly AlignedNote[];
}

/** Where the app bar's transport is, for the mount last made. */
let transport: HTMLElement;

const mount = (initialCalls: readonly Call[] = [], { editable = true, selected, notes }: MountOptions = {}) => {
    const msm = alignment(notes);
    const mpm = createMpm();
    const addTransformer = vi.fn();

    // The app bar's second row, standing in for `EditorAppBar`'s. A desk under a null target
    // renders no toolbar at all, so without this the controls under test are simply absent.
    const bar = document.createElement('div');
    document.body.appendChild(bar);
    // And its Play, which the desk offers what it has to hear.
    transport = document.createElement('div');
    document.body.appendChild(transport);

    // What the document holds and what is selected, as the harness last rendered them.
    const state: { calls: readonly Call[]; active: ReadonlySet<string> } = { calls: initialCalls, active: new Set() };

    const Harness = () => {
        // The editor's own reducer, so that a call removed or edited from the desk's list is
        // removed or edited as `App` would do it.
        const [history, dispatch] = useReducer(
            workHistoryReducer,
            initialHistory({ ...EMPTY_WORK, provenance: [...initialCalls] }),
        );
        const calls = history.present.provenance;
        const [active, setActive] = useState<Set<string>>(() => new Set(selected?.ids ?? []));
        state.calls = calls;
        state.active = active;

        return (
            <EditingContext value={editable}>
                <WorkDocumentProvider history={history} dispatch={dispatch}>
                <NotesProvider notes={msm.allNotes}>
                    <ScoreDocumentProvider mei={undefined} setMei={vi.fn()} recording="" pristine={alignment(notes)}>
                        <ScrollSyncProvider
                            symbolicZoom={20}
                            physicalZoom={20}
                            tickToSeconds={(tick) => tick / 720}
                            secondsToTick={(seconds) => seconds * 720}
                        >
                            <CallSelectionProvider
                                calls={calls}
                                outcomes={selected?.outcomes ?? []}
                                activeCallIds={active}
                                setActiveCallIds={setActive}
                                onRemoveCalls={(ids) => dispatch({ type: 'remove-calls', ids })}
                                focusCall={vi.fn()}
                            >
                                <TransportProvider>
                                <TestTransport target={transport} deskName="corrections" />
                                <DeskToolbarProvider target={bar}>
                                    <CorrectionsDesk
                                        part="global"
                                        msm={msm}
                                        mpm={mpm}
                                        residual={deriveResidual(msm, mpm)}
                                        performanceXml=""
                                        secondary={{}}
                                        setSecondary={vi.fn()}
                                        addTransformer={(transformer) => {
                                            addTransformer(transformer);
                                            dispatch({
                                                type: 'add-call',
                                                call: {
                                                    id: transformer.id,
                                                    name: transformer.name,
                                                    options: transformer.options as unknown as Record<string, unknown>,
                                                },
                                            });
                                        }}
                                    />
                                </DeskToolbarProvider>
                                </TransportProvider>
                            </CallSelectionProvider>
                        </ScrollSyncProvider>
                    </ScoreDocumentProvider>
                </NotesProvider>
                </WorkDocumentProvider>
            </EditingContext>
        );
    };

    render(<Harness />);

    return { msm, addTransformer, state };
};

/**
 * The hollow rings of the ghosts on the plot. Not the transport's, whose ring while the piano's
 * samples load is hollow too, and loads from the first test that asked for sound on.
 */
const plotGhosts = () =>
    [...document.querySelectorAll('circle[fill="none"]')].filter((circle) => !transport.contains(circle));

/** The dot the velocity plot draws for a note, found by the date it is stamped with. */
const dotAt = (date: number) => {
    const dot = document.querySelector(`circle[data-date="${String(date)}"]`);
    if (!dot) throw new Error(`no dot at date ${String(date)}`);
    return dot;
};

/** The velocities the velocity plot's scale labels, and where it puts each one. */
const ticks = () =>
    new Map(
        [...document.querySelectorAll('svg text')]
            .filter((label) => /^\d+$/.test(label.textContent))
            .map((label) => [Number(label.textContent), Number(label.getAttribute('y'))]),
    );

/**
 * How far up the velocity plot `steps` velocity steps reach, read off its scale as a reader
 * would. The plot shows the range its velocities span, so a step is no fixed number of units.
 */
const stepsUp = (steps: number) => {
    const at = ticks();
    return (steps * (at.get(60)! - at.get(70)!)) / 10;
};

/**
 * Press a dot, which is where both plots take their selection from.
 *
 * Not a click: a drag that ends off the dot fires no click on it, so selecting on the press is
 * the only way the same gesture can both name the notes and say how far they move.
 */
const pressDot = (date: number, modifiers: MouseEventInit = {}) => {
    act(() => {
        dotAt(date).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ...modifiers }));
    });
};

const clickToolbarButton = (name: string) => {
    const button = screen.getByRole('button', { name });
    act(() => {
        button.click();
    });
    return button;
};

const showRoll = () => {
    act(() => {
        screen.getByRole('button', { name: 'Timing' }).click();
    });
};

const element = (selector: string) => {
    const found = document.querySelector(selector);
    if (!found) throw new Error(`nothing matches ${selector}`);
    return found;
};

const press = (target: Element, init: MouseEventInit) => {
    act(() => {
        target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ...init }));
    });
};

/** Drag the element under the pointer from one client point to another, and let go. */
const drag = (
    from: Element,
    start: { clientX: number; clientY: number },
    end: { clientX: number; clientY: number },
    init: MouseEventInit = {},
) => {
    act(() => {
        from.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ...init, ...start }));
    });
    act(() => {
        from.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, ...end }));
    });
    act(() => {
        from.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, ...end }));
    });
};

/** The one call the desk sent, unwrapped. */
const sentOptions = (addTransformer: ReturnType<typeof vi.fn>) => {
    expect(addTransformer).toHaveBeenCalledTimes(1);
    const sent: unknown = addTransformer.mock.calls[0]?.[0];
    if (!(sent instanceof Modify) && !(sent instanceof CorrectPedal)) throw new Error('not a correction');
    return sent.options;
};

describe('the velocity plot', () => {
    it('draws a dot per recorded velocity', () => {
        mount();

        expect(document.querySelectorAll('circle[data-date]')).toHaveLength(2);
    });

    it('draws a chord struck at two velocities as two dots, and a dot moves every note under it', () => {
        const { addTransformer } = mount([], {
            notes: [
                note('a', 0, { velocity: 50 }),
                note('b', 0, { velocity: 50, 'midi.pitch': 64 }),
                note('c', 0, { velocity: 70, 'midi.pitch': 67 }),
            ],
        });

        const dots = [...document.querySelectorAll('circle[data-date="0"]')];
        expect(dots).toHaveLength(2);

        // The softer one sits lower on the plot.
        const soft = dots.reduce((lower, dot) =>
            Number(dot.getAttribute('cy')) > Number(lower.getAttribute('cy')) ? dot : lower,
        );
        drag(soft, { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 - stepsUp(5) });
        clickToolbarButton('Apply +5 to 2 notes');

        expect(sentOptions(addTransformer)).toEqual({
            noteIDs: ['a', 'b'],
            scope: 'global',
            aspect: 'velocity',
            change: 5,
        });
    });

    it('sends nothing until a selected dot has actually been dragged', () => {
        const { addTransformer } = mount();

        pressDot(0);

        // Selected, but not moved — the button names the notes and stays out of reach.
        expect(screen.getByRole('button', { name: 'Apply to 1 note' })).toBeDisabled();
        expect(addTransformer).not.toHaveBeenCalled();
    });

    it('marks a velocity the chain already corrected', () => {
        mount([
            {
                id: 'c1',
                name: 'Modify',
                options: { scope: 'global', aspect: 'velocity', change: -3, noteIDs: ['a'] },
            },
        ]);

        // One ghost, drawn three velocity steps above the dot it belongs to.
        const ghosts = plotGhosts();
        expect(ghosts).toHaveLength(1);
    });

    /**
     * WM 225 was recorded between 35 and 62, and corrected down to 8. The plot drew velocity 127
     * at its head and 20 at its foot whatever it held, and 59 of its 430 dots went below the foot.
     */
    it('draws every velocity inside the plot, however far a correction took it', () => {
        mount([
            {
                id: 'c1',
                name: 'Modify',
                options: { scope: 'global', aspect: 'velocity', change: 56, noteIDs: ['a'] },
            },
        ]);

        const plot = dotAt(0).closest('svg')!;
        const height = Number(plot.getAttribute('height'));
        // The two dots, and the ghost of the one the correction raised from 8.
        const ys = [...plot.querySelectorAll('circle')].map((circle) => Number(circle.getAttribute('cy')));
        expect(ys).toHaveLength(3);
        for (const y of ys) {
            expect(y).toBeGreaterThan(0);
            expect(y).toBeLessThan(height);
        }

        // And the scale labels what is drawn, rather than a stretch chosen in advance.
        const labelled = [...ticks().keys()];
        expect(Math.min(...labelled)).toBeLessThanOrEqual(8);
        expect(Math.max(...labelled)).toBeGreaterThanOrEqual(80);
    });

    it('stops a dragged dot at the end of the scale', () => {
        mount();

        const top = Math.max(...ticks().keys());
        drag(dotAt(0), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: -10_000 });

        // The dot at 64 goes as far as the plot reaches, and no further out of sight.
        expect(screen.getByRole('button', { name: `Apply +${String(top - 64)} to 1 note` })).toBeEnabled();
    });
});

describe('the timing roll', () => {
    it('draws the notes and the pedal lanes', () => {
        mount();
        showRoll();

        expect(document.querySelectorAll('rect[data-id]')).toHaveLength(4);
        expect(document.querySelector('rect[data-type="sustain"]')).toBeInTheDocument();
        expect(screen.getByText('sustain')).toBeInTheDocument();
    });

    /**
     * The roll gave each of the 88 keys a row of 300 pixels, so a note was three pixels tall
     * whatever the piece reached. Now it gives a row to each staff position the notes reach.
     */
    it('stands each note on the row of its spelling, as tall as the rows allow, and a C under the name of its octave', () => {
        mount([], {
            notes: [
                note('c', 0),
                note('c-sharp', 720, { accidentals: 1, 'midi.pitch': 61 }),
                note('e', 1440, { pitchname: 'e', 'midi.pitch': 64 }),
            ],
        });
        showRoll();

        const box = (id: string) => {
            const rect = element(`rect[data-id="${id}"]`);
            const y = Number(rect.getAttribute('y'));
            const height = Number(rect.getAttribute('height'));
            return { middle: y + height / 2, height };
        };
        const [c, sharp, e] = [box('c'), box('c-sharp'), box('e')];
        expect(c.height).toBeGreaterThan(10);
        expect(sharp.middle).toBeCloseTo(c.middle, 6);
        // A third is two staff positions, each a little taller than the note on it.
        expect(c.middle - e.middle).toBeCloseTo(2 * (c.height + 1.5), 6);
        expect(element('[data-accidental="c-sharp"]').textContent).toBe('');
        expect(document.querySelector('[data-accidental="c"]')).toBeNull();
        expect(Math.abs(Number(element('[data-octave="C4"]').getAttribute('y')) - c.middle)).toBeLessThan(1);

        // Key by key, the C sharp is a row over its C, and needs no sharp to be told from it.
        act(() => {
            screen.getByRole('button', { name: 'Notes by their spelling' }).click();
        });
        const [keyC, keySharp, keyE] = [box('c'), box('c-sharp'), box('e')];
        expect(keyC.middle - keySharp.middle).toBeCloseTo(keyC.height + 1.5, 6);
        expect(keyC.middle - keyE.middle).toBeCloseTo(4 * (keyC.height + 1.5), 6);
        expect(document.querySelector('[data-accidental]')).toBeNull();
    });

    /** The corners of one pedal line, as numbers. */
    const pedalCorners = (id: string) => {
        const points = document.querySelector(`polyline[data-line="${id}"]`)?.getAttribute('points');
        if (!points) throw new Error('no pedal line drawn');
        return points.split(' ').map((corner) => corner.split(',').map(Number));
    };

    it('draws a switch as a line that drops for as long as it is held', () => {
        mount();
        showRoll();

        const [rest, down, held, lifted] = pedalCorners('p1');
        expect(down[1]).toBeGreaterThan(rest[1]);
        expect(held[1]).toBe(down[1]);
        expect(held[0]).toBeGreaterThan(down[0]);
        expect(lifted[1]).toBe(rest[1]);
    });

    it('draws a press with a line holding each position until the next vertex', () => {
        // Three seconds in at a zoom of 20 is 60 units; one lane 160 tall from 312 puts the rail
        // at 344 and the floor at 432, so half down is 388.
        mount();
        showRoll();

        expect(element('polyline[data-line="p2"]').getAttribute('points'))
            .toBe('60,344 60,388 70,388 70,432 90,432 100,432 100,344');
    });

    it('selects a pedal as a list of pedals, never as a stretch of the score', () => {
        // A recorded pedal has no symbolic date, so `from`/`to` cannot name one.
        mount();
        showRoll();

        press(element('rect[data-type="sustain"]'), { clientX: 5, clientY: 5 });

        expect(screen.getByRole('button', { name: 'Apply to 1 pedal' })).toBeInTheDocument();
    });

    it('offers a handle on every vertex of a selected press, and none on one left alone', () => {
        mount();
        showRoll();

        expect(document.querySelectorAll('circle[data-vertex]')).toHaveLength(0);
        press(element('rect[data-id="p2"]'), { clientX: 80, clientY: 400 });

        expect(document.querySelectorAll('circle[data-vertex]')).toHaveLength(4);
        expect(document.querySelectorAll('line[data-plateau]')).toHaveLength(3);
    });
});

describe('the toolbar', () => {
    it('says nothing about a selection there is none of', () => {
        // No readout standing at "—" and "nothing": with nothing selected the bar is two controls.
        mount();

        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Clear selection' })).toBeDisabled();
    });

    it('says what the selection covers and offers to forget it', () => {
        mount();

        pressDot(720);
        expect(screen.getByRole('button', { name: 'Apply to 1 note' })).toBeInTheDocument();

        clickToolbarButton('Clear selection');
        expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
    });

    it('drops the selection and the correction drawn on it on Escape', () => {
        mount();

        drag(dotAt(0), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 - stepsUp(10) });
        expect(screen.getByRole('button', { name: 'Apply +10 to 1 note' })).toBeInTheDocument();

        act(() => {
            document.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
            );
        });

        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    });

    it('has exactly one filled button, which is Apply', () => {
        // The bar's rule: one primary per desk, the thing the desk is for.
        mount();

        const filled = document.querySelectorAll('.MuiButton-contained');
        expect(filled).toHaveLength(1);
        expect(filled[0]).toHaveAccessibleName('Apply');
    });
});

/**
 * A chord struck at one velocity is one dot, and pressing it is about every note of it. Resting on
 * it opens it into its notes, so that one of them can be corrected on its own.
 */
describe('a dot of several notes', () => {
    /** C, E and G struck together at 50, and a note of its own after them. */
    const chord = () => [
        note('a', 0, { velocity: 50 }),
        note('b', 0, { velocity: 50, pitchname: 'e', 'midi.pitch': 64 }),
        note('c', 0, { velocity: 50, pitchname: 'g', 'midi.pitch': 67 }),
        note('d', 720, { velocity: 70 }),
    ];

    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    /** Rest the pointer on the dot at `date` for as long as `ms`. */
    const restOn = (date: number, ms = 250) => {
        fireEvent.mouseOver(dotAt(date));
        act(() => {
            vi.advanceTimersByTime(ms);
        });
    };

    const opened = () => document.querySelector('[data-chord]');
    const slot = (key: string) => element(`[data-slot="${key}"]`);
    /** Where a slot's dot is drawn: higher on the plot is a smaller number. */
    const heightOf = (key: string) => Number(slot(key).querySelector('circle')?.getAttribute('cy'));
    const escape = () => {
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        });
    };

    it('opens into its notes, by name, once the pointer rests on it', () => {
        mount([], { notes: chord() });

        restOn(0);

        expect(opened()).toHaveAttribute('data-chord', '0:50');
        expect([...opened()!.querySelectorAll('text')].map((label) => label.textContent)).toEqual([
            'all',
            'C4',
            'E4',
            'G4',
        ]);
        // The notes sit where the dot does, at the velocity they were struck at.
        expect(heightOf('a')).toBe(heightOf('all'));
        expect(heightOf('c')).toBe(heightOf('all'));
    });

    it('stays shut under a pointer that passes over it', () => {
        mount([], { notes: chord() });

        restOn(0, 50);
        fireEvent.mouseOut(dotAt(0));
        act(() => {
            vi.advanceTimersByTime(500);
        });

        expect(opened()).toBeNull();
    });

    it('leaves a dot of one note as it is', () => {
        mount([], { notes: chord() });

        restOn(720);

        expect(opened()).toBeNull();
    });

    it('drags one of its notes on its own', () => {
        const { addTransformer } = mount([], { notes: chord() });

        restOn(0);
        drag(slot('b'), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 - stepsUp(5) });
        clickToolbarButton('Apply +5 to 1 note');

        expect(sentOptions(addTransformer)).toEqual({
            noteIDs: ['b'],
            scope: 'global',
            aspect: 'velocity',
            change: 5,
        });
    });

    it('drags every note by the slot of the dot itself', () => {
        const { addTransformer } = mount([], { notes: chord() });

        restOn(0);
        drag(slot('all'), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 - stepsUp(5) });
        clickToolbarButton('Apply +5 to 3 notes');

        expect(sentOptions(addTransformer)).toEqual({
            noteIDs: ['a', 'b', 'c'],
            scope: 'global',
            aspect: 'velocity',
            change: 5,
        });
    });

    it('stays open while it holds a note dragged away from the others', () => {
        mount([], { notes: chord() });

        restOn(0);
        drag(slot('b'), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 - stepsUp(5) });
        fireEvent.mouseLeave(opened()!);

        // Closed, it could not show that E moved and C and G did not.
        expect(opened()).not.toBeNull();
        expect(heightOf('b')).toBeLessThan(heightOf('a'));
        expect(heightOf('c')).toBe(heightOf('a'));

        escape();

        expect(opened()).toBeNull();
        expect(dotAt(0)).toBeInTheDocument();
    });

    it('shuts once the pointer leaves it, with nothing of it held', () => {
        mount([], { notes: chord() });

        restOn(0);
        fireEvent.mouseLeave(opened()!);

        expect(opened()).toBeNull();
    });

    it('opens in the viewer too, where its notes are named and nothing more', () => {
        const { addTransformer } = mount([], { editable: false, notes: chord() });

        restOn(0);
        expect(opened()).not.toBeNull();

        drag(slot('b'), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 40 });

        expect(slot('b').querySelector('circle')?.getAttribute('stroke-width')).toBe('1');
        expect(addTransformer).not.toHaveBeenCalled();
    });
});

describe('what a gesture turns into', () => {
    it('a velocity drag becomes a Modify on the notes that were selected', () => {
        const { addTransformer } = mount();

        // Ten velocity steps up, as far as the scale puts 70 above 60.
        drag(dotAt(0), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 - stepsUp(10) });

        clickToolbarButton('Apply +10 to 1 note');

        expect(sentOptions(addTransformer)).toEqual({
            noteIDs: ['a'],
            scope: 'global',
            aspect: 'velocity',
            change: 10,
        });
    });

    it('a drag on the body of a note on the roll becomes an onset correction', () => {
        const { addTransformer } = mount();
        showRoll();

        // 20 user units at a physical zoom of 20 is one second of recording.
        drag(element('rect[data-id="b"]'), { clientX: 5, clientY: 5 }, { clientX: 25, clientY: 5 });

        clickToolbarButton('Apply +1000 ms to 1 note');

        expect(sentOptions(addTransformer)).toEqual({
            noteIDs: ['b'],
            scope: 'global',
            aspect: 'onset',
            change: 1000,
        });
    });

    it('a drag on the lift edge of a pedal becomes a duration correction on that pedal', () => {
        const { addTransformer } = mount();
        showRoll();

        // The line is drawn without pointer events, so the press is grabbed by the box behind it.
        // 2 seconds at a zoom of 20 puts the lift at 40, which the grab has to be within six of.
        drag(element('rect[data-id="p1"]'), { clientX: 38, clientY: 400 }, { clientX: 58, clientY: 400 });

        clickToolbarButton('Apply +1000 ms to 1 pedal');

        expect(sentOptions(addTransformer)).toEqual({
            pedalIDs: ['p1'],
            scope: 'global',
            aspect: 'duration',
            change: 1000,
        });
    });

    it('a stretch selected by shift-click is sent as a stretch, not as the notes it happens to hold', () => {
        // The three selector arms are what the user drew, not something derived from it: a range
        // re-resolves against whatever the alignment holds when the chain runs.
        const { addTransformer } = mount();

        pressDot(0);
        pressDot(720, { shiftKey: true });
        expect(screen.getByRole('button', { name: 'Apply to ticks 0–720' })).toBeInTheDocument();

        drag(dotAt(0), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 + stepsUp(3) });
        clickToolbarButton('Apply -3 to ticks 0–720');

        expect(sentOptions(addTransformer)).toEqual({
            from: 0,
            to: 720,
            scope: 'global',
            aspect: 'velocity',
            change: -3,
        });
    });

    it('forgets the selection once the correction is sent, and keeps drawing it until the fit answers', () => {
        const { addTransformer } = mount();

        drag(dotAt(0), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 - stepsUp(10) });
        clickToolbarButton('Apply +10 to 1 note');

        expect(addTransformer).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
        // The sent correction is previewed once and only once: the blue ghost that says where the
        // dot came from, and no grey one beside it double-counting the call now in the chain.
        const ghosts = plotGhosts();
        expect(ghosts).toHaveLength(1);
        expect(ghosts[0]?.getAttribute('stroke')).toBe('hsl(220, 60%, 50%)');
    });
});

/**
 * The line of a press, edited. `p2` sits three seconds in with its vertices at 60, 70, 90 and
 * 100 on the axis; in its lane a position of 0.5 is drawn at 388, 0.75 at 410, 1 at 432.
 */
describe('what a gesture on the pedal line turns into', () => {
    const selectPress = (id: string) => press(element(`rect[data-id="${id}"]`), { clientX: 80, clientY: 400 });

    it('a dragged handle moves that vertex, in time and in position', () => {
        const { addTransformer } = mount();
        showRoll();
        selectPress('p2');

        drag(element('circle[data-vertex="1"]'), { clientX: 70, clientY: 432 }, { clientX: 75, clientY: 388 });

        clickToolbarButton('Apply line to 1 pedal');
        expect(sentOptions(addTransformer)).toEqual({
            pedal: 'p2',
            travel: [
                { ms: 0, position: 0.5 },
                { ms: 750, position: 0.5 },
                { ms: 1500, position: 1 },
                { ms: 2000, position: 0 },
            ],
        });
    });

    it('a dragged flat run raises or lowers the hold, both ends together', () => {
        const { addTransformer } = mount();
        showRoll();
        selectPress('p2');

        drag(element('line[data-plateau="1"]'), { clientX: 80, clientY: 432 }, { clientX: 80, clientY: 410 });

        clickToolbarButton('Apply line to 1 pedal');
        expect(sentOptions(addTransformer)).toEqual({
            pedal: 'p2',
            travel: [
                { ms: 0, position: 0.5 },
                { ms: 500, position: 0.75 },
                { ms: 1500, position: 0.75 },
                { ms: 2000, position: 0 },
            ],
        });
    });

    it('an alt-press on the line adds a vertex there, which the same gesture drags', () => {
        const { addTransformer } = mount();
        showRoll();

        drag(
            element('rect[data-id="p2"]'),
            { clientX: 80, clientY: 432 },
            { clientX: 80, clientY: 388 },
            { altKey: true },
        );

        clickToolbarButton('Apply line to 1 pedal');
        expect(sentOptions(addTransformer)).toEqual({
            pedal: 'p2',
            travel: [
                { ms: 0, position: 0.5 },
                { ms: 500, position: 1 },
                { ms: 1000, position: 0.5 },
                { ms: 1500, position: 1 },
                { ms: 2000, position: 0 },
            ],
        });
    });

    it('a shift-alt-press on a handle drops that vertex, but never an end', () => {
        const { addTransformer } = mount();
        showRoll();
        selectPress('p2');

        press(element('circle[data-vertex="0"]'), { clientX: 60, clientY: 388, shiftKey: true, altKey: true });
        expect(screen.getByRole('button', { name: 'Apply to 1 pedal' })).toBeDisabled();

        press(element('circle[data-vertex="1"]'), { clientX: 70, clientY: 432, shiftKey: true, altKey: true });

        clickToolbarButton('Apply line to 1 pedal');
        expect(sentOptions(addTransformer)).toEqual({
            pedal: 'p2',
            travel: [
                { ms: 0, position: 0.5 },
                { ms: 1500, position: 1 },
                { ms: 2000, position: 0 },
            ],
        });
    });

    it('an alt-press on an empty stretch of a lane adds a press there', () => {
        const { addTransformer } = mount();
        showRoll();

        press(element('rect[data-lane="sustain"]'), { clientX: 200, clientY: 400, altKey: true });

        expect(document.querySelector('g[data-press^="pedal-"]')).toBeInTheDocument();
        clickToolbarButton('Add 1 sustain pedal');
        expect(sentOptions(addTransformer)).toEqual({
            pedal: expect.stringMatching(/^pedal-/) as string,
            type: 'sustain',
            onsetMs: 10000,
            travel: defaultPress(),
        });
    });

    it('a shift-alt-press on a press drops it, leaving its ghost', () => {
        const { addTransformer } = mount();
        showRoll();

        press(element('rect[data-id="p1"]'), { clientX: 5, clientY: 400, shiftKey: true, altKey: true });

        expect(document.querySelector('polyline[data-line="p1"]')).not.toBeInTheDocument();
        expect(element('polyline[data-ghost="p1"]').getAttribute('stroke')).toBe('hsl(220, 60%, 50%)');
        clickToolbarButton('Remove 1 pedal');
        expect(sentOptions(addTransformer)).toEqual({ pedal: 'p1', remove: true });
    });

    it('keeps drawing the sent line, over a blue ghost of the old one, until the fit answers', () => {
        mount();
        showRoll();
        selectPress('p2');
        drag(element('circle[data-vertex="1"]'), { clientX: 70, clientY: 432 }, { clientX: 75, clientY: 388 });
        clickToolbarButton('Apply line to 1 pedal');

        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
        expect(element('polyline[data-line="p2"]').getAttribute('points'))
            .toBe('60,344 60,388 75,388 90,388 90,432 100,432 100,344');
        const ghost = element('polyline[data-ghost="p2"]');
        expect(ghost.getAttribute('stroke')).toBe('hsl(220, 60%, 50%)');
        expect(ghost.getAttribute('points')).toBe('60,344 60,388 70,388 70,432 90,432 100,432 100,344');
    });

    it('marks a line the chain already redrew with the line the recording had', () => {
        mount([
            {
                id: 'c1',
                name: 'CorrectPedal',
                options: { pedal: 'p2', travel: [{ ms: 0, position: 1 }, { ms: 2000, position: 0 }] },
            },
        ]);
        showRoll();

        const ghost = element('polyline[data-ghost="p2"]');
        expect(ghost.getAttribute('stroke')).toBe('#999');
        expect(ghost.getAttribute('points')).toBe('60,344 60,388 70,388 70,432 90,432 100,432 100,344');
    });
});

describe('an expansion', () => {
    /** The one expansion the desk sent, unwrapped: a `Modify` that states points. */
    const sentExpansion = (addTransformer: ReturnType<typeof vi.fn>) => {
        expect(addTransformer).toHaveBeenCalledTimes(1);
        const sent: unknown = addTransformer.mock.calls[0]?.[0];
        if (!(sent instanceof Modify) || !isExpansion(sent.options)) throw new Error('not an expansion');
        return sent.options;
    };

    const type = (label: string, row: number, value: string) => {
        const field = screen.getAllByLabelText(label)[row];
        if (!field) throw new Error(`no field ${label} in row ${String(row)}`);
        act(() => {
            fireEvent.change(field, { target: { value } });
        });
    };

    it('opens on the identity over the recorded velocities, and sends nothing for it', () => {
        const { addTransformer } = mount();
        clickToolbarButton('Expand…');

        const recorded = screen.getAllByLabelText('Recorded (velocity)') as HTMLInputElement[];
        expect(recorded.map((field) => field.value)).toEqual(['64', '80']);
        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
        expect(addTransformer).not.toHaveBeenCalled();
    });

    it('with nothing selected, expands every note over the points typed', () => {
        const { addTransformer } = mount();
        clickToolbarButton('Expand…');
        type('New (velocity)', 0, '30');
        act(() => {
            screen.getByRole('button', { name: 'Apply' }).click();
        });

        expect(sentExpansion(addTransformer)).toEqual({
            scope: 'global',
            aspect: 'velocity',
            points: [
                [64, 30],
                [80, 80],
            ],
        });
    });

    it('takes the selection as its selector', () => {
        const { addTransformer } = mount();
        pressDot(0);
        clickToolbarButton('Expand…');
        type('New (velocity)', 1, '60');
        act(() => {
            screen.getByRole('button', { name: 'Apply' }).click();
        });

        expect(sentExpansion(addTransformer)).toMatchObject({ noteIDs: ['a'], aspect: 'velocity' });
    });

    it('refuses points whose recorded values do not rise', () => {
        mount();
        clickToolbarButton('Expand…');
        type('Recorded (velocity)', 1, '50');
        type('New (velocity)', 0, '30');

        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    });

    it('on the roll, offers onset and duration, for the pedals as well', () => {
        mount();
        showRoll();
        clickToolbarButton('Expand…');

        expect(screen.getByRole('dialog', { name: 'Expand every note and pedal' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Onset' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Duration' })).toBeInTheDocument();
    });
});

describe('in the viewer', () => {
    it('keeps the switch between the plots and nothing that makes a correction', () => {
        mount([], { editable: false });

        expect(screen.getByRole('button', { name: 'Velocity' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Timing' })).toBeInTheDocument();
        for (const name of [/^Apply/, /^Clear/, /^Expand/])
            expect(screen.queryByRole('button', { name })).toBeNull();
    });

    it('selects and drags nothing on the velocity plot', () => {
        const { addTransformer } = mount([], { editable: false });

        drag(dotAt(0), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 40 });

        expect(dotAt(0).getAttribute('stroke-width')).toBe('1');
        expect(addTransformer).not.toHaveBeenCalled();
    });

    it('offers no handle, no drag and no new press on the roll', () => {
        const { addTransformer } = mount([], { editable: false });
        showRoll();

        drag(element('rect[data-id="b"]'), { clientX: 5, clientY: 5 }, { clientX: 25, clientY: 5 });
        press(element('rect[data-id="p2"]'), { clientX: 80, clientY: 400 });

        expect(document.querySelectorAll('circle[data-vertex]')).toHaveLength(0);
        // An empty stretch of a lane takes a new press in the editor, and is not there to be
        // pressed in the viewer.
        expect(document.querySelector('rect[data-lane]')).toBeNull();
        expect(element('rect[data-id="b"]').getAttribute('style')).toBeNull();
        expect(addTransformer).not.toHaveBeenCalled();
    });
});

describe('what a selected call corrected', () => {
    const selecting = (evidence: string[]): MountOptions => ({
        selected: {
            ids: ['correction'],
            outcomes: [{ id: 'correction', elements: [], range: null, evidence }],
        },
    });

    it('rings the dots of the corrected notes on the velocity plot', () => {
        mount([], selecting(['b']));

        const marked = [...document.querySelectorAll('[data-evidence]')];
        expect(marked.map((mark) => mark.getAttribute('data-evidence'))).toEqual(['720']);
    });

    it('outlines the corrected notes and presses on the roll, and nothing else', () => {
        mount([], selecting(['a', 'p2']));
        showRoll();

        expect(element('rect[data-id="a"]')).toHaveAttribute('data-evidence');
        expect(element('rect[data-id="b"]')).not.toHaveAttribute('data-evidence');
        expect(element('polyline[data-line="p2"]')).toHaveAttribute('data-evidence');
        expect(element('polyline[data-line="p1"]')).not.toHaveAttribute('data-evidence');
    });

    it('opens on the roll for a press’s line, which only the roll draws', () => {
        const line: Call = {
            id: 'correction',
            name: 'CorrectPedal',
            options: { pedal: 'p2', travel: [{ ms: 0, position: 1 }, { ms: 2000, position: 0 }] },
        };
        mount([line], selecting(['p2']));

        expect(screen.getByRole('button', { name: 'Timing' })).toHaveAttribute('aria-pressed', 'true');
        expect(element('polyline[data-line="p2"]')).toHaveAttribute('data-evidence');
    });

    it('opens on the velocity plot for a velocity', () => {
        const softer: Call = {
            id: 'correction',
            name: 'Modify',
            options: { scope: 'global', aspect: 'velocity', change: -6, noteIDs: ['b'] },
        };
        mount([softer], selecting(['b']));

        expect(screen.getByRole('button', { name: 'Velocity' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('marks nothing while nothing is selected', () => {
        mount();
        showRoll();

        expect(document.querySelectorAll('[data-evidence]')).toHaveLength(0);
    });
});

describe('the corrections already made', () => {
    const shift: Call = {
        id: 'shift',
        name: 'Modify',
        options: { scope: 'global', aspect: 'velocity', change: -6, noteIDs: ['b'] },
    };
    const expansion: Call = {
        id: 'expansion',
        name: 'Modify',
        options: { scope: 'global', aspect: 'velocity', points: [[35, 20], [54, 46]] },
    };
    const later: Call = {
        id: 'later',
        name: 'Modify',
        options: { scope: 'global', aspect: 'onset', change: 30, noteIDs: ['a'] },
    };
    /** What the run reported each of them corrected, none of them selected yet. */
    const reported: MountOptions = {
        selected: {
            ids: [],
            outcomes: [
                { id: 'shift', elements: [], range: null, evidence: ['b'] },
                { id: 'expansion', elements: [], range: null, evidence: ['a', 'b'] },
            ],
        },
    };

    const list = () => element('[data-corrections]');
    const rowOf = (id: string) => element(`[data-corrections] [data-call="${id}"]`);
    /** The mark of a call on the velocity plot, or its row in the list under the roll. */
    const markOf = (id: string, name: string | RegExp) => within(rowOf(id) as HTMLElement).getByRole('button', { name });
    const clickIn = (row: Element, name: string | RegExp) => {
        const button = within(row as HTMLElement).getByRole('button', { name });
        act(() => {
            button.click();
        });
    };

    it('draws those the plot in front draws, the expansions first', () => {
        mount([shift, later, expansion], reported);

        expect([...list().querySelectorAll('[data-call]')].map((row) => row.getAttribute('data-call'))).toEqual([
            'expansion',
            'shift',
        ]);
        // Named in full, and labelled with what it does where the plot says the rest.
        expect(markOf('expansion', 'Expand velocity 35 → 20, 54 → 46 · every note')).toBeInTheDocument();
        expect(rowOf('expansion')).toHaveTextContent('35 → 20, 54 → 46');
        expect(markOf('shift', '-6 velocity · 1 note')).toBeInTheDocument();
        expect(rowOf('shift')).toHaveTextContent('-6');

        showRoll();
        expect(rowOf('later')).toHaveTextContent('+30 ms onset · 1 note');
        expect(list().querySelector('[data-call="shift"]')).toBeNull();
    });

    it('draws each under what it reaches, below those that run before it on the same notes', () => {
        const onA: Call = {
            id: 'on-a',
            name: 'Modify',
            options: { scope: 'global', aspect: 'velocity', change: 3, noteIDs: ['a'] },
        };
        const overBoth: Call = {
            id: 'over-both',
            name: 'Modify',
            options: { scope: 'global', aspect: 'velocity', change: -2, from: 0, to: 720 },
        };
        mount([overBoth, shift, onA, expansion], reported);

        const rows = new Map(
            [...list().querySelectorAll('[data-call]')].map((mark) => [
                mark.getAttribute('data-call'),
                Number(mark.getAttribute('data-row')),
            ]),
        );
        // The expansion runs first and reaches every note; the range runs next and reaches both
        // notes; the two shifts of one note each run last, and reach different notes, so they
        // share a row.
        expect(Object.fromEntries(rows)).toEqual({ expansion: 0, 'over-both': 1, shift: 2, 'on-a': 2 });

        // Each stands where its dots do: the shift of `b` under 720, the shift of `a` under 0.
        const left = (id: string) => parseFloat(getComputedStyle(rowOf(id)).left);
        expect(left('shift')).toBeGreaterThan(left('on-a'));
    });

    it('shades the columns a mark reaches while the pointer is on it', () => {
        mount([shift], reported);

        expect(document.querySelector('[data-shade]')).toBeNull();
        fireEvent.mouseEnter(markOf('shift', /^-6 velocity/));
        expect(document.querySelectorAll('[data-shade]')).toHaveLength(1);
        fireEvent.mouseLeave(markOf('shift', /^-6 velocity/));
        expect(document.querySelector('[data-shade]')).toBeNull();
    });

    it('selects one on a click, which rings what it corrected, and lets go of it on another', () => {
        mount([shift, expansion], reported);

        clickIn(rowOf('shift'), /^-6 velocity/);
        expect(markOf('shift', /^-6 velocity/)).toHaveAttribute('aria-pressed', 'true');
        expect([...document.querySelectorAll('circle[data-evidence]')].map((ring) => ring.getAttribute('data-evidence'))).toEqual(['720']);

        clickIn(rowOf('shift'), /^-6 velocity/);
        expect(document.querySelectorAll('circle[data-evidence]')).toHaveLength(0);
    });

    it('offers Edit… and ✕ on the selected one alone', () => {
        mount([shift, expansion], reported);

        expect(list().querySelectorAll('button[aria-label^="Edit"], button[aria-label^="Remove"]')).toHaveLength(0);
        clickIn(rowOf('shift'), /^-6 velocity/);
        expect(within(rowOf('shift') as HTMLElement).getByRole('button', { name: /^Edit/ })).toBeInTheDocument();
        expect(within(rowOf('shift') as HTMLElement).getByRole('button', { name: /^Remove/ })).toBeInTheDocument();
        expect(within(rowOf('expansion') as HTMLElement).queryByRole('button', { name: /^Edit/ })).toBeNull();
    });

    it('takes one back with ✕', () => {
        const { state } = mount([shift, expansion], reported);

        clickIn(rowOf('shift'), /^-6 velocity/);
        clickIn(rowOf('shift'), /^Remove/);

        expect(state.calls.map(({ id }) => id)).toEqual(['expansion']);
        expect(document.querySelector('[data-corrections] [data-call="shift"]')).toBeNull();
    });

    it('changes the amount of a shift where it stands, under its id', () => {
        const { state, addTransformer } = mount([shift, expansion], reported);

        clickIn(rowOf('shift'), /^-6 velocity/);
        clickIn(rowOf('shift'), /^Edit/);
        const field = screen.getByLabelText('Change (velocity steps)');
        expect(field).toHaveValue(-6);
        act(() => {
            fireEvent.change(field, { target: { value: '-4' } });
        });
        act(() => {
            screen.getByRole('button', { name: 'Apply' }).click();
        });

        expect(state.calls.map(({ id }) => id)).toEqual(['shift', 'expansion']);
        expect(state.calls[0]?.options).toEqual({ ...shift.options, change: -4 });
        expect(addTransformer).not.toHaveBeenCalled();
        expect(markOf('shift', '-4 velocity · 1 note')).toBeInTheDocument();
    });

    it('opens the same dialog on a double click on the mark', () => {
        mount([shift], reported);

        fireEvent.doubleClick(markOf('shift', /^-6 velocity/));

        expect(screen.getByLabelText('Change (velocity steps)')).toHaveValue(-6);
    });

    it('refuses a shift of nothing, or of what it shifts already', () => {
        mount([shift], reported);

        fireEvent.doubleClick(markOf('shift', /^-6 velocity/));
        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
        act(() => {
            fireEvent.change(screen.getByLabelText('Change (velocity steps)'), { target: { value: '0' } });
        });
        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    });

    it('retypes the points of an expansion where it stands', () => {
        const { state } = mount([expansion, shift], reported);

        clickIn(rowOf('expansion'), /^Expand velocity/);
        clickIn(rowOf('expansion'), /^Edit/);
        const fresh = screen.getAllByLabelText('New (velocity)') as HTMLInputElement[];
        expect(fresh.map((field) => field.value)).toEqual(['20', '46']);
        expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();

        act(() => {
            fireEvent.change(fresh[0]!, { target: { value: '25' } });
        });
        act(() => {
            screen.getByRole('button', { name: 'Apply' }).click();
        });

        expect(state.calls.map(({ id }) => id)).toEqual(['expansion', 'shift']);
        expect(state.calls[0]?.options['points']).toEqual([
            [35, 25],
            [54, 46],
        ]);
    });

    it('says how to make one where there is none', () => {
        mount();

        expect(list()).toHaveTextContent('No velocity corrections yet');
        expect(list()).toHaveTextContent('Press a dot, drag it up or down, and Apply.');
    });

    it('in the viewer, can be selected and read, and neither edited nor taken back', () => {
        mount([shift], { ...reported, editable: false });

        clickIn(rowOf('shift'), /^-6 velocity/);
        expect(document.querySelectorAll('circle[data-evidence]')).toHaveLength(1);
        expect(within(rowOf('shift') as HTMLElement).queryByRole('button', { name: /^Edit/ })).toBeNull();
        expect(within(rowOf('shift') as HTMLElement).queryByRole('button', { name: /^Remove/ })).toBeNull();

        fireEvent.doubleClick(markOf('shift', /^-6 velocity/));
        expect(screen.queryByLabelText('Change (velocity steps)')).toBeNull();
    });
});

describe('hearing the correction', () => {
    /** What the app bar's Play plays, as its menu button names it. */
    const plays = () => within(transport).getByRole('button', { name: /^What plays: / });
    /** The versions, as the transport's menu offers them. */
    const version = (name: RegExp) => {
        if (!screen.queryByRole('menu')) fireEvent.click(plays());
        return screen.getByRole('menuitem', { name });
    };
    const pressKey = (key: string) =>
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key, code: `Digit${key}`, bubbles: true }));
        });
    const closeMenu = () => fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    it('is heard as corrected until another version is chosen, and the draft only once one is drawn', () => {
        mount();

        expect(plays()).toHaveAccessibleName('What plays: Corrected, the whole piece');
        expect(version(/^Draft, the whole piece/)).toHaveAttribute('aria-disabled', 'true');
        // No fit has run here to keep the roll as read.
        expect(version(/^As read, the whole piece/)).toHaveAttribute('aria-disabled', 'true');
        closeMenu();

        // Drawn, the draft is of the note dragged, and so is the passage.
        drag(dotAt(0), { clientX: 0, clientY: 100 }, { clientX: 0, clientY: 100 - stepsUp(5) });
        expect(version(/^Draft, tick 0/)).not.toHaveAttribute('aria-disabled');
        closeMenu();

        pressKey('3');
        expect(plays()).toHaveAccessibleName('What plays: Draft, tick 0');
    });

    it('plays what is selected, or the whole piece', () => {
        mount();

        expect(plays()).toHaveAccessibleName('What plays: Corrected, the whole piece');
        pressDot(0);
        // This recording states no metre to rule bars by, so it is the date of the note.
        expect(plays()).toHaveAccessibleName('What plays: Corrected, tick 0');
    });

    it('has no Play of its own, only the loop', () => {
        mount();

        const hear = within(screen.getByRole('group', { name: 'Hear' }));
        expect(hear.queryByRole('button', { name: /^(Play|Stop)/ })).toBeNull();
        expect(hear.getByRole('button', { name: 'Loop' })).toBeInTheDocument();
    });

    it('can be listened to in the viewer', () => {
        mount([], { editable: false });

        expect(within(transport).getByRole('button', { name: 'Play' })).toBeEnabled();
    });
});
