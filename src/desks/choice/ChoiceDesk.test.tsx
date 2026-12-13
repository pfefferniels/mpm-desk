import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Alignment, type AlignedNote, type AlignedPedal } from '../../fitting/alignment';
import { DeskToolbarProvider } from '../../components/DeskToolbar';
import { TransportProvider } from '../../hooks/Transport';
import { TestTransport } from '../../test/transport';
import { CallSelectionProvider } from '../../hooks/CallSelection';
import { EditingContext } from '../../hooks/Editing';
import { ScoreDocumentProvider } from '../../hooks/ScoreDocument';
import type { CallOutcome } from '../../fitting/fit';
import { ScrollSyncProvider } from '../../hooks/ScrollSyncProvider';
import { createMpm } from '../../fitting/instructions/index';
import { MakeChoice, type MakeChoiceOptions } from '../../fitting/transformers/choice/MakeChoice';
import type { Call } from '../../model/Work';
import { ChoiceDesk } from './ChoiceDesk';
import { FollowBackProvider, type Followed } from '../../hooks/FollowBack';
import { AGREED, AGREED_EDGE, struck } from './plot';

/** The fills of a note's bars on the timing roll: one per reading, or one for all of them. */
const fills = (container: HTMLElement, id: string) =>
    [...container.querySelectorAll(`svg[data-plot="timing"] rect[data-id="${id}"]`)].map((bar) => bar.getAttribute('fill'));

/**
 * What the desk holds after a click, read off the toolbar's own scope readout.
 *
 * The selection is component state and the readout is the only place it is said out loud, which
 * makes it the honest thing to assert: it is what the user is told the choice will cover, and it
 * is built from the same `from`/`to` the call carries.
 */

const note = (id: string, date: number, source: string, velocity: number): AlignedNote => ({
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
    velocity,
    source,
});

const onsets = [
    ['a', 0],
    ['b', 720],
    ['c', 1440],
    ['d', 2160],
] as const;

/** How loud each reading strikes every note. */
const VELOCITIES: Record<string, number> = { rec1: 64, rec2: 80, rec3: 72 };

/** Four notes, each read by every reading: by default twice, the two takes Base Text exists to choose between. */
const alignment = (readings: readonly string[]) =>
    new Alignment(
        onsets.flatMap(([id, date]) => readings.map((source) => note(id, date, source, VELOCITIES[source] ?? 64))),
    );

/**
 * The desk under its own subject: the alignment as loaded, with every reading standing, and what
 * the chain made of it.
 *
 * `residual={null}` is what the editor hands it while the readings stand, and the only thing it
 * could hand: a residual over two readings would measure one take against another, so
 * `deriveResidual` refuses one. This desk is where the choice that lifts that is made, and it reads
 * the recorded values off the rows.
 *
 * The choices are run as the chain runs them, so `msm` is what the desk is handed after a fit:
 * the rows they took and no others, on the axis `shift` moved them to.
 */
interface MountOptions {
    /** False to mount the desk as the viewer has it. */
    editable?: boolean;
    /** The calls selected, and what the run reported for them. */
    selected?: { ids: string[]; outcomes: CallOutcome[] };
    /** The `MakeChoice` calls of the chain, in order; the first is `choice`, the next `choice2`. */
    choices?: MakeChoiceOptions[];
    /** Take the leader before the first note off the fitted recording, as `InsertTempo` does. */
    shift?: boolean;
    /** Where the recording begins, in milliseconds before the first note. */
    leader?: number;
    /** The symbol of the roll each reading performs, by `note/reading`. */
    symbols?: Record<string, string>;
    /** Notes the reader followed here from another desk. */
    followed?: Followed;
    /** The presses each reading recorded. */
    pedals?: AlignedPedal[];
    /** Rows struck later or held longer than the rest, in milliseconds, by `note/reading`. */
    moved?: Record<string, { onset?: number; length?: number }>;
    /** Rows struck at another velocity than the rest of their reading, by `note/reading`. */
    velocities?: Record<string, number>;
    /** How a note is written and what it sounds, by note, where the middle C of every note will not do. */
    pitches?: Record<string, Pick<AlignedNote, 'pitchname' | 'accidentals' | 'midi.pitch'>>;
    /** The readings of every note, where two will not do. */
    readings?: readonly string[];
}

const mount = ({ editable = true, selected, choices = [], shift = false, leader = 0, symbols = {}, followed = undefined, pedals = [], moved = {}, velocities = {}, pitches = {}, readings = ['rec1', 'rec2'] }: MountOptions = {}) => {
    const pristine = alignment(readings);
    pristine.pedals = pedals;
    pristine.allNotes.forEach((row) => Object.assign(row, pitches[row['xml:id']] ?? {}));
    pristine.allNotes.forEach((row) => {
        const { onset = 0, length = 0 } = moved[`${row['xml:id']}/${row.source ?? ''}`] ?? {};
        row['milliseconds.date'] += onset;
        row['milliseconds.date.end'] += onset + length;
    });
    pristine.allNotes.forEach((row) => {
        row.velocity = velocities[`${row['xml:id']}/${row.source ?? ''}`] ?? row.velocity;
    });
    pristine.allNotes.forEach((row) => {
        const symbol = symbols[`${row['xml:id']}/${row.source ?? ''}`];
        if (symbol) row.symbol = symbol;
    });
    pristine.allNotes.forEach((row) => {
        row['milliseconds.date'] += leader;
        row['milliseconds.date.end'] += leader;
    });

    const calls: Call[] = choices.map((options, i) => ({
        id: i === 0 ? 'choice' : `choice${String(i + 1)}`,
        name: 'MakeChoice',
        options: options as unknown as Record<string, unknown>,
    }));
    const msm = pristine.deepClone();
    for (const options of choices) new MakeChoice(options).run(msm, createMpm());
    if (shift) msm.shiftToFirstOnset();

    const addTransformer = vi.fn();
    const setActiveCallIds = vi.fn();
    const onRemoveCalls = vi.fn();

    const bar = document.createElement('div');
    document.body.appendChild(bar);
    // And the app bar's Play, which the desk offers the base text and each reading.
    const transport = document.createElement('div');
    document.body.appendChild(transport);

    const { container } = render(
        <EditingContext value={editable}>
          <FollowBackProvider followed={followed ?? null}>
            <ScoreDocumentProvider mei={undefined} setMei={vi.fn()} recording="" pristine={pristine}>
                <ScrollSyncProvider symbolicZoom={20} physicalZoom={20}>
                    <CallSelectionProvider
                        calls={calls}
                        outcomes={selected?.outcomes ?? []}
                        activeCallIds={new Set(selected?.ids ?? [])}
                        setActiveCallIds={setActiveCallIds}
                        onRemoveCalls={onRemoveCalls}
                        focusCall={vi.fn()}
                    >
                        <TransportProvider>
                        <TestTransport target={transport} deskName="base text" />
                        <DeskToolbarProvider target={bar}>
                            <ChoiceDesk
                                part="global"
                                msm={msm}
                                // What the fit keeps as the choice left it: here, with no correction
                                // in the chain, the recording the choices made.
                                chosen={msm}
                                mpm={createMpm()}
                                residual={null}
                                performanceXml=""
                                secondary={{}}
                                setSecondary={vi.fn()}
                                addTransformer={addTransformer as (transformer: MakeChoice) => void}
                            />
                        </DeskToolbarProvider>
                        </TransportProvider>
                    </CallSelectionProvider>
                </ScrollSyncProvider>
            </ScoreDocumentProvider>
          </FollowBackProvider>
        </EditingContext>,
    );

    /**
     * A note is drawn once per reading, so the first bar or dot carrying the id is as good as any:
     * a bar on the timing roll, a dot on the velocity plot.
     */
    const click = (id: string, modifiers: { shiftKey?: boolean; metaKey?: boolean } = {}) => {
        const mark = container.querySelector(`rect[data-id="${id}"], circle[data-id="${id}"]`);
        if (!mark) throw new Error(`no note ${id} on the plot`);
        fireEvent.click(mark, modifiers);
    };

    /** A press, by its id and the reading it is of. */
    const press = (id: string, source: string, modifiers: { shiftKey?: boolean } = {}) => {
        const hit = container.querySelector(`rect[data-press="${id}"][data-source="${source}"]`);
        if (!hit) throw new Error(`no press ${id} of ${source} in the lanes`);
        fireEvent.click(hit, modifiers);
    };

    /**
     * In the toolbar, as the marks over the plot name notes too; and beside Make Choice, as the
     * transport says what it plays in the same words.
     */
    const SCOPE = /notes?$|ticks \d|^whole piece$/;
    const readouts = () => within(bar).queryAllByText(SCOPE).filter((found) => !found.closest('[aria-label="Hear"]'));
    const scope = () => {
        const [only, ...more] = readouts();
        if (!only || more.length > 0) throw new Error(`${String(readouts().length)} scope readouts in the toolbar`);
        return only.textContent;
    };
    const readout = () => readouts()[0] ?? null;

    const showPlot = (name: 'Velocity' | 'Timing') => fireEvent.click(within(bar).getByRole('button', { name }));

    /** Make Choice, taking the reading named, and on the timing roll what the dialog is set to. */
    const makeChoice = (reading: string, take?: 'Timing' | 'Pedalling') => {
        fireEvent.click(within(bar).getByRole('button', { name: 'Make Choice' }));
        const dialog = within(screen.getByRole('dialog'));
        if (take) fireEvent.click(dialog.getByRole('button', { name: take }));
        fireEvent.mouseDown(dialog.getByRole('combobox', { name: 'Reading' }));
        fireEvent.click(screen.getByRole('option', { name: reading }));
        fireEvent.click(dialog.getByRole('button', { name: 'Make Choice' }));
        const [[call]] = addTransformer.mock.calls as [[MakeChoice]];
        return call.options;
    };

    /** The score notes whose group is marked as evidence. */
    const marked = () =>
        [...container.querySelectorAll('g[data-evidence]')].map((group) =>
            group.getAttribute('data-note'),
        );

    /**
     * The readings drawn, as `note/reading`: a bar of its own for each where the readings of a note
     * differ, and one bar for all of them where they are alike.
     */
    const bars = (selector = 'rect[data-source], rect[data-readings]') =>
        [...container.querySelectorAll(selector)].flatMap((rect) => {
            const id = rect.getAttribute('data-id') ?? '';
            const readings = rect.getAttribute('data-readings')?.split(' ') ?? [rect.getAttribute('data-source') ?? ''];
            return readings.map((reading) => `${id}/${reading}`);
        });
    /** The notes whose timing the chain took, as `note/reading`, whether or not the readings differ. */
    const taken = () =>
        [...container.querySelectorAll('rect[data-taken]')].map(
            (rect) => `${rect.getAttribute('data-id') ?? ''}/${rect.getAttribute('data-taken') ?? ''}`,
        );

    /** What the legend says of one reading. */
    const legendOf = (source: string) =>
        container.querySelector(`[data-legend] [data-reading="${source}"]`)?.textContent ?? '';

    /** The choices marked over the plot in front, as `call/reading`. */
    const choiceMarks = () =>
        [...container.querySelectorAll('[data-choices] [data-call]')].map(
            (mark) => `${mark.getAttribute('data-call') ?? ''}/${mark.getAttribute('data-source') ?? ''}`,
        );

    /** The button that selects a choice, by its call and the reading it prefers. */
    const choiceMark = (call: string, source: string) => {
        const button = container.querySelector(`[data-choices] [data-call="${call}"][data-source="${source}"] button[aria-pressed]`);
        if (!button) throw new Error(`no mark of ${call} for ${source} over the plot`);
        return button as HTMLButtonElement;
    };

    /** The dots drawn on the velocity plot, as `note/reading`, and those marked as taken. */
    const dots = (selector = 'circle[data-source]') => bars(selector);

    return {
        container,
        bar,
        transport,
        click,
        press,
        scope,
        readout,
        showPlot,
        makeChoice,
        dots,
        addTransformer,
        setActiveCallIds,
        onRemoveCalls,
        marked,
        bars,
        taken,
        legendOf,
        choiceMarks,
        choiceMark,
    };
};

/**
 * First in the file, because React says a key is missing once per component and then never again:
 * after any other mount the warning would already be spent and this would pass on broken keys.
 */
describe('drawing the readings', () => {
    it('keys every reading of a note apart', () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            mount();
            expect(error.mock.calls.flat().join(' ')).not.toMatch(/unique "key"/);
        } finally {
            error.mockRestore();
        }
    });
});

/**
 * The roll gave each of a hundred keys a row, whatever the piece reached, and the readings of a
 * note a row each, so that the second reading of a note stood on the row of the key above it. Now
 * a note's readings share its row, and the rows are the staff positions the notes reach.
 */
describe('where a note is drawn down the roll', () => {
    const pitches = {
        a: { pitchname: 'c', accidentals: 0, 'midi.pitch': 60 },
        b: { pitchname: 'c', accidentals: 1, 'midi.pitch': 61 },
        c: { pitchname: 'e', accidentals: 0, 'midi.pitch': 64 },
        d: { pitchname: 'c', accidentals: 0, 'midi.pitch': 72 },
    };

    /** Where the bars of a note begin and end down the roll: one for each reading, or one for all of them. */
    const spans = (container: HTMLElement, id: string) =>
        [...container.querySelectorAll(`rect[data-id="${id}"]`)].map((bar) => {
            const top = Number(bar.getAttribute('y'));
            return { top, bottom: top + Number(bar.getAttribute('height')) };
        });
    const middle = (bars: { top: number; bottom: number }[]) => (Math.min(...bars.map((bar) => bar.top)) + Math.max(...bars.map((bar) => bar.bottom))) / 2;

    it('stands the readings of a note one under the other on the row of its spelling, and one bar for all across it', () => {
        // The roll is as tall as the box it is drawn in, which a page lays out and jsdom does not.
        const tall = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
        try {
            const { container, bar } = mount({ pitches, moved: { 'a/rec2': { onset: 100 } } });

            // The readings of the C differ: a bar each, one under the other.
            const [first, second] = spans(container, 'a');
            expect(first!.bottom).toBeLessThanOrEqual(second!.top);
            expect(first!.bottom - first!.top).toBeGreaterThan(4);

            // Those of the C sharp agree: one bar, thinner than either of the C's, through the middle
            // of the row the C's two stand about, with its sharp.
            const [sharp, ...more] = spans(container, 'b');
            expect(more).toEqual([]);
            expect(middle([sharp!])).toBeCloseTo(middle([first!, second!]), 6);
            expect(sharp!.bottom - sharp!.top).toBeLessThan(first!.bottom - first!.top);
            // E a third, two rows, over the C.
            expect(container.querySelector('[data-accidental="b"]')?.textContent).toBe('\ue262');
            expect(container.querySelector('[data-accidental="a"]')).toBeNull();
            // Each C under the name of its octave, in the column beside the roll, seven rows apart.
            const octave = (name: string) => Number(container.querySelector(`[data-octave="${name}"]`)!.getAttribute('y'));
            const row = (octave('C4') - octave('C5')) / 7;
            expect(middle(spans(container, 'a')) - middle(spans(container, 'c'))).toBeCloseTo(2 * row, 6);
            expect(Math.max(...spans(container, 'c').map((span) => span.bottom))).toBeLessThan(first!.top);
            expect(Math.abs(octave('C4') - middle(spans(container, 'a')))).toBeLessThan(1);
            expect(Math.abs(octave('C5') - middle(spans(container, 'd')))).toBeLessThan(1);

            // Key by key, the C sharp has a row of its own over the C, and no sharp.
            fireEvent.click(within(bar).getByRole('button', { name: 'Notes by their spelling' }));
            expect(middle(spans(container, 'b'))).toBeLessThan(Math.min(...spans(container, 'a').map((span) => span.top)));
            expect(container.querySelector('[data-accidental]')).toBeNull();
        } finally {
            tall.mockRestore();
        }
    });
});

describe('marking out what a choice covers', () => {
    it('takes a plain click as the one note', () => {
        const { click, scope } = mount();

        click('b');

        expect(scope()).toBe('1 note');
    });

    /**
     * Issue #26. `from` was the earliest date already picked and `to` the date just clicked, so a
     * shift-click before the selection left `from` > `to`. Nothing downstream reorders them:
     * `MakeChoice` selects on `date >= from && date <= to`, which an inverted pair never satisfies,
     * so the call went through and chose between no readings at all.
     */
    it('reaches backwards over a note as readily as forwards', () => {
        const { click, scope } = mount();

        click('c');
        click('a', { shiftKey: true });

        expect(scope()).toBe('ticks 0–1440');
    });

    it('reaches backwards from a stretch that is already open', () => {
        const { click, scope } = mount();

        click('b');
        click('c', { shiftKey: true });
        click('a', { shiftKey: true });

        expect(scope()).toBe('ticks 0–1440');
    });

    it('moves the end nearer the click and holds the far one', () => {
        const { click, scope } = mount();

        click('a');
        click('d', { shiftKey: true });
        click('b', { shiftKey: true });

        expect(scope()).toBe('ticks 720–2160');
    });

    it('falls back to the clicked note where nothing is left to reach from', () => {
        // A cmd-click takes the last id back out, and `Math.min()` over no dates is `Infinity`.
        const { click, scope } = mount();

        click('b');
        click('b', { metaKey: true });
        click('a', { shiftKey: true });

        expect(scope()).toBe('1 note');
    });
});

describe('in the viewer', () => {
    it('makes no choice, and a click on a note scopes nothing', () => {
        const { click, readout, addTransformer } = mount({ editable: false });

        expect(screen.queryByRole('button', { name: 'Make Choice' })).toBeNull();
        expect(readout()).toBeNull();

        click('b');

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(addTransformer).not.toHaveBeenCalled();
    });

    /** Note `b` read in both takes, each by the symbol of the roll that sounds it there. */
    const symbols = {
        'b/rec1': 'https://example.org/symbol_b1',
        'b/rec2': 'https://example.org/symbol_b2',
    };

    /** The bars that open a symbol, as `note/reading → IRI`. */
    const links = (container: HTMLElement) =>
        [...container.querySelectorAll('svg a')].map((link) => {
            const rect = link.querySelector('rect');
            return `${rect?.getAttribute('data-id') ?? ''}/${rect?.getAttribute('data-source') ?? ''} → ${link.getAttribute('href') ?? ''}`;
        });

    it('opens the symbol of the roll each reading performs', () => {
        const { container } = mount({ editable: false, symbols });

        expect(links(container)).toEqual([
            'b/rec1 → https://example.org/symbol_b1',
            'b/rec2 → https://example.org/symbol_b2',
        ]);
        expect(container.querySelector('svg a')?.getAttribute('target')).toBe('_blank');
    });

    it('leaves a click in the editor to the choice', () => {
        const { container } = mount({ symbols });

        expect(links(container)).toEqual([]);
    });

    it('marks the notes followed here from another desk, and no others', () => {
        const { container } = mount({ editable: false, followed: { notes: ['c'], date: 1440 } });

        const marked = [...container.querySelectorAll('g[data-followed]')].map((group) =>
            group.getAttribute('data-note'),
        );
        expect(marked).toEqual(['c']);
        // A band behind the note, here the one bar its two readings, being alike, are drawn as.
        const group = container.querySelector('g[data-followed]')!;
        expect(group.firstElementChild?.tagName).toBe('rect');
        expect(group.firstElementChild).not.toHaveAttribute('data-id');
        expect(fills(container, 'c')).toEqual([AGREED]);
    });
});

describe('what a selected choice was made for', () => {
    it('marks the notes the choice names, and no others', () => {
        const { marked } = mount({
            selected: {
                ids: ['choice'],
                outcomes: [{ id: 'choice', elements: [], range: { from: 720, to: 1440 }, evidence: ['b', 'c'] }],
            },
        });

        expect(marked()).toEqual(['b', 'c']);
    });
});

/**
 * The published reconstruction makes one choice, for the whole piece, and the desk was handed the
 * chain's output: a row per note, all of the preferred take. Every bar on the roll was that take's,
 * and nothing on the desk said there had been another, which one was chosen or over what.
 */
describe('every reading, and what the chain took of each', () => {
    it('draws the reading a choice set aside as well as the one it took', () => {
        const { bars, taken } = mount({ editable: false, choices: [{ prefer: 'rec1' }] });

        expect(bars().filter((bar) => bar.endsWith('/rec1'))).toHaveLength(4);
        expect(bars().filter((bar) => bar.endsWith('/rec2'))).toHaveLength(4);
        expect(taken()).toEqual(['a/rec1', 'b/rec1', 'c/rec1', 'd/rec1']);
    });

    it('marks nothing as taken while the readings still stand, and no choice over the roll', () => {
        const { bars, taken, choiceMarks, container } = mount();

        expect(bars()).toHaveLength(8);
        expect(taken()).toEqual([]);
        expect(choiceMarks()).toEqual([]);
        // In the editor the empty lane says how a choice is made.
        expect(container.querySelector('[data-choices]')?.textContent).toContain('Make Choice');
    });

    it('marks no lane of choices in the viewer where there is none', () => {
        const { container } = mount({ editable: false });

        expect(container.querySelector('[data-choices]')).toBeNull();
    });

    it('names each reading in the legend, and marks the choice for the piece over the roll', () => {
        const { legendOf, choiceMarks, choiceMark } = mount({ editable: false, choices: [{ prefer: 'rec1' }] });

        // The legend names the readings, and leaves what each choice prefers to its mark and
        // what was taken to the notes.
        expect(legendOf('rec1')).toBe('rec1');
        expect(legendOf('rec2')).toBe('rec2');
        expect(choiceMarks()).toEqual(['choice/rec1']);
        expect(choiceMark('choice', 'rec1')).toHaveAttribute(
            'aria-label',
            'rec1, preferred for velocity, timing and pedalling over the whole piece',
        );
        // The roll's label names what of the reading it takes that the roll shows.
        expect(choiceMark('choice', 'rec1').parentElement?.textContent).toContain('rec1 · timing, pedalling');
    });

    it('says a narrower choice by its range, and takes the reading there alone', () => {
        const { taken, choiceMark } = mount({
            choices: [{ scope: 'global', from: 720, to: 1440, prefer: 'rec2' }],
        });

        expect(choiceMark('choice', 'rec2').getAttribute('aria-label')).toContain('over ticks 720–1440');
        expect(taken()).toEqual(['b/rec2', 'c/rec2']);
    });

    it('says a choice for named notes by how many it names', () => {
        const { taken, choiceMark } = mount({ choices: [{ scope: 'global', noteIDs: ['d'], prefer: 'rec2' }] });

        expect(choiceMark('choice', 'rec2').getAttribute('aria-label')).toContain('over 1 note');
        expect(taken()).toEqual(['d/rec2']);
    });

    it('marks what a split choice takes from each reading on the plot that shows it', () => {
        const { taken, choiceMarks, choiceMark, showPlot } = mount({
            choices: [{ velocity: 'rec2', timing: 'rec1', pedalling: 'rec1' }],
        });

        expect(choiceMarks()).toEqual(['choice/rec1']);
        expect(choiceMark('choice', 'rec1').getAttribute('aria-label')).toBe(
            'rec1, preferred for timing and pedalling over the whole piece',
        );
        // The row kept is the timing reading's, carrying the other's velocity.
        expect(taken()).toEqual(['a/rec1', 'b/rec1', 'c/rec1', 'd/rec1']);

        showPlot('Velocity');
        expect(choiceMarks()).toEqual(['choice/rec2']);
        expect(choiceMark('choice', 'rec2').getAttribute('aria-label')).toBe('rec2, preferred for velocity over the whole piece');
    });

    /**
     * What was asked and what happened can differ, and the notes say what happened: the first
     * choice to reach a note settles it, and a later one finds its reading already set aside there.
     */
    it('marks what was taken, not what was preferred', () => {
        const { taken, choiceMarks } = mount({
            choices: [{ prefer: 'rec1' }, { scope: 'global', noteIDs: ['a'], prefer: 'rec2' }],
        });

        expect(choiceMarks()).toEqual(['choice/rec1', 'choice2/rec2']);
        expect(taken()).toEqual(['a/rec1', 'b/rec1', 'c/rec1', 'd/rec1']);
    });

    it('selects a choice from its mark over the plot, and shows it selected', () => {
        const { choiceMark, setActiveCallIds, container } = mount({ editable: false, choices: [{ prefer: 'rec1' }] });

        expect(choiceMark('choice', 'rec1')).toHaveAttribute('aria-pressed', 'false');
        fireEvent.click(choiceMark('choice', 'rec1'));
        expect(setActiveCallIds).toHaveBeenCalledWith(new Set(['choice']));
        // The viewer selects and nothing else.
        expect(container.querySelector('[aria-label^="Remove the choice"]')).toBeNull();

        const selected = mount({
            editable: false,
            choices: [{ prefer: 'rec1' }],
            selected: { ids: ['choice'], outcomes: [] },
        });
        expect(selected.choiceMark('choice', 'rec1')).toHaveAttribute('aria-pressed', 'true');
        // A second click lets it go.
        fireEvent.click(selected.choiceMark('choice', 'rec1'));
        expect(selected.setActiveCallIds).toHaveBeenCalledWith(new Set());
    });

    it('adds a choice to the selection on a ⌘-click, and takes a selected one back from its mark', () => {
        const { choiceMark, setActiveCallIds, onRemoveCalls, container } = mount({
            choices: [{ prefer: 'rec1' }, { scope: 'global', noteIDs: ['a'], prefer: 'rec2' }],
            selected: { ids: ['choice'], outcomes: [] },
        });

        fireEvent.click(choiceMark('choice2', 'rec2'), { metaKey: true });
        expect(setActiveCallIds).toHaveBeenCalledWith(new Set(['choice', 'choice2']));

        const remove = container.querySelectorAll('[aria-label^="Remove the choice"]');
        expect(remove).toHaveLength(1);
        fireEvent.click(remove[0]!);
        expect(onRemoveCalls).toHaveBeenCalledWith(['choice']);
    });

    /**
     * `InsertTempo` takes the leader before the first note off every event, and every other desk,
     * the scroll they share and a call revealed by its range count from there. The recorded rows
     * still start at the roll's, so drawn as they are they sat a leader's width to the right.
     */
    it('draws the recorded readings on the axis the chain left the recording on', () => {
        const { container } = mount({ editable: false, choices: [{ prefer: 'rec1' }], shift: true, leader: 28618 });

        // One bar, the two readings striking the note alike.
        const xs = [...container.querySelectorAll('rect[data-id="a"]')].map((rect) => rect.getAttribute('x'));
        expect(xs).toEqual(['0']);
    });
});

/**
 * Two plots, as on the corrections desk: the velocity on the score's time, where every reading of a
 * note stands at its date and the readings differ only in height, and the timing on the
 * recording's, with the pedalling beneath. The plot a choice is made from says what it takes.
 */
describe('a plot for the velocity and one for the timing', () => {
    it('opens on the timing, and draws a dot per reading of each note on the velocity plot', () => {
        const { container, showPlot, dots } = mount();

        expect(container.querySelector('svg[data-plot="timing"]')).not.toBeNull();
        showPlot('Velocity');
        expect(container.querySelector('svg[data-plot="velocity"]')).not.toBeNull();
        expect(dots()).toHaveLength(8);
        // At the note's date, not where either reading struck it: the two dots of a note stand
        // side by side at one place, a few pixels apart, and differ in height.
        const [first, second] = [...container.querySelectorAll('circle[data-id="b"]')];
        expect(Math.abs(Number(first?.getAttribute('cx')) - Number(second?.getAttribute('cx')))).toBeLessThan(10);
        expect(first?.getAttribute('cy')).not.toBe(second?.getAttribute('cy'));
    });

    it('joins the readings of a note dot to dot, wherever each stands', () => {
        const { container, showPlot } = mount();

        showPlot('Velocity');
        // `rec1` stands left of `rec2` and is the softer: the left dot is the lower one, so a line
        // with one dot's x and the other's y at each end would cross between them, touching neither.
        const centres = [...container.querySelectorAll('g[data-note="b"] circle[data-source]')]
            .map((dot) => `${dot.getAttribute('cx') ?? ''},${dot.getAttribute('cy') ?? ''}`);
        const line = container.querySelector('g[data-note="b"] polyline');
        expect(line?.getAttribute('points')?.split(' ').toSorted()).toEqual(centres.toSorted());
    });

    it('marks the velocity taken on the one plot and the timing taken on the other', () => {
        const { showPlot, dots, taken, choiceMarks } = mount({
            choices: [{ prefer: 'rec2', aspect: 'velocity' }, { prefer: 'rec1', aspect: 'timing' }],
        });

        expect(taken()).toEqual(['a/rec1', 'b/rec1', 'c/rec1', 'd/rec1']);
        expect(choiceMarks()).toEqual(['choice2/rec1']);
        showPlot('Velocity');
        expect(dots('circle[data-taken]')).toEqual(['a/rec2', 'b/rec2', 'c/rec2', 'd/rec2']);
        expect(choiceMarks()).toEqual(['choice/rec2']);
    });

    it('leaves every reading’s timing standing after a choice of the velocity alone', () => {
        const { taken, showPlot, dots } = mount({ choices: [{ prefer: 'rec2', aspect: 'velocity' }] });

        expect(taken()).toEqual([]);
        showPlot('Velocity');
        expect(dots('circle[data-taken]')).toHaveLength(4);
    });

    it('opens on the velocity where the choice selected is one of the velocity', () => {
        const { container } = mount({
            editable: false,
            choices: [{ prefer: 'rec2', aspect: 'velocity' }],
            selected: { ids: ['choice'], outcomes: [] },
        });

        expect(container.querySelector('svg[data-plot="velocity"]')).not.toBeNull();
    });

    it('scopes a choice from a dot as from a bar, and keeps it across the switch', () => {
        const { click, scope, showPlot, container } = mount();

        showPlot('Velocity');
        click('b');
        click('c', { shiftKey: true });
        expect(scope()).toBe('ticks 720–1440');
        showPlot('Timing');
        expect(scope()).toBe('ticks 720–1440');
        expect([...container.querySelectorAll('g[data-selected]')].map((g) => g.getAttribute('data-note'))).toEqual(['b', 'c']);
    });
});

describe('the choice the dialog makes', () => {
    it('takes the velocity of what was clicked on the velocity plot', () => {
        const { click, showPlot, makeChoice } = mount();

        showPlot('Velocity');
        click('b');
        expect(makeChoice('rec2')).toEqual({ scope: 'global', noteIDs: ['b'], prefer: 'rec2', aspect: 'velocity' });
    });

    it('takes the timing of the whole piece where nothing is clicked on the roll', () => {
        const { makeChoice } = mount();

        expect(makeChoice('rec1')).toEqual({ prefer: 'rec1', aspect: 'timing' });
    });

    it('takes the timing of a stretch reached on the roll', () => {
        const { click, makeChoice } = mount();

        click('a');
        click('c', { shiftKey: true });
        expect(makeChoice('rec1')).toEqual({ scope: 'global', from: 0, to: 1440, prefer: 'rec1', aspect: 'timing' });
    });

    it('takes the pedalling of the stretch of notes picked, where it is asked for', () => {
        const { click, makeChoice } = mount({ pedals: lanes() });

        click('b');
        click('d', { metaKey: true });
        expect(makeChoice('rec2', 'Pedalling')).toEqual({ scope: 'global', from: 720, to: 2160, prefer: 'rec2', aspect: 'pedalling' });
    });
});

/** A sustain press under notes b and c in either reading, and a soft one under d in rec1 alone. */
const lanes = (): AlignedPedal[] => [
    { 'xml:id': 'p1', type: 'sustain', 'milliseconds.date': 700, 'milliseconds.date.end': 1500, source: 'rec1' },
    { 'xml:id': 'p1', type: 'sustain', 'milliseconds.date': 710, 'milliseconds.date.end': 1600, source: 'rec2' },
    { 'xml:id': 'p2', type: 'soft', 'milliseconds.date': 2100, 'milliseconds.date.end': 2600, source: 'rec1' },
];

describe('the pedalling, press by press', () => {
    it('scopes a choice of the pedalling to the stretch a press is held over', () => {
        const { press, scope, makeChoice } = mount({ pedals: lanes() });

        press('p1', 'rec2');
        expect(scope()).toBe('sustain, ticks 720–1440');
        expect(makeChoice('rec1')).toEqual({
            scope: 'global',
            from: 720,
            to: 1440,
            pedals: ['sustain'],
            prefer: 'rec1',
            aspect: 'pedalling',
        });
    });

    it('reaches a stretch of the pedalling over a note without making it one of the timing', () => {
        const { press, click, scope } = mount({ pedals: lanes() });

        press('p1', 'rec1');
        click('d', { shiftKey: true });
        expect(scope()).toBe('sustain, ticks 720–2160');
    });

    it('takes the timing of the stretch instead, where the dialog is switched to it', () => {
        const { press, makeChoice } = mount({ pedals: lanes() });

        press('p1', 'rec1');
        expect(makeChoice('rec2', 'Timing')).toEqual({ scope: 'global', from: 720, to: 1440, prefer: 'rec2', aspect: 'timing' });
    });

    it('marks the presses taken, one by one', () => {
        const { container } = mount({
            pedals: lanes(),
            choices: [
                { scope: 'global', from: 720, to: 1440, prefer: 'rec2', aspect: 'pedalling' },
                { prefer: 'rec1', aspect: 'timing' },
            ],
        });

        const taken = [...container.querySelectorAll('[data-lane] rect[data-taken]')].map(
            (bar) => `${bar.getAttribute('data-press') ?? ''}/${bar.getAttribute('data-source') ?? ''}`,
        );
        expect(taken.sort()).toEqual(['p1/rec2', 'p2/rec1']);
        // Solid, where a press no choice has decided yet is edged in dashes.
        expect(container.querySelector('rect[data-press="p1"][data-source="rec2"]')).toHaveAttribute('stroke-dasharray', 'none');
    });

    it('edges a press no choice has decided yet in dashes', () => {
        const { container } = mount({ pedals: lanes() });

        expect(container.querySelector('rect[data-press="p1"][data-source="rec1"]')).toHaveAttribute('stroke-dasharray', '1 1');
    });

    it('lets the viewer read the presses but scope nothing with them', () => {
        const { container, readout } = mount({ editable: false, pedals: lanes() });

        const bar = container.querySelector('rect[data-press="p1"][data-source="rec1"]');
        expect(bar?.querySelector('title')?.textContent).toBe('rec1, sustain pedal');
        fireEvent.click(bar!);
        expect(readout()).toBeNull();
    });
});

/**
 * Round brackets are how the plots say a reading was set aside, on either plot and in the lanes,
 * and a stroke how the words of a tooltip say it, rather than in so many words.
 */
describe('what a choice set aside, in brackets', () => {
    /** The tooltip of the mark drawn for one reading of a note. */
    const tooltip = (container: HTMLElement, mark: string, id: string, source: string) =>
        container.querySelector(`${mark}[data-id="${id}"][data-source="${source}"] title`)?.textContent;

    it('brackets the bars of a reading whose timing was set aside, and strikes its tooltip', () => {
        // Note b struck later in rec2, and a struck alike from a different symbol of the roll in
        // each, so that both are drawn a bar per reading; c and d are one bar for both.
        const { container, bars } = mount({
            choices: [{ prefer: 'rec1', aspect: 'timing' }],
            moved: { 'b/rec2': { onset: 30 } },
            symbols: { 'a/rec1': 'https://example.org/symbol_a1', 'a/rec2': 'https://example.org/symbol_a2' },
        });

        expect(bars('rect[data-set-aside]')).toEqual(['a/rec2', 'b/rec2']);
        expect(container.querySelectorAll('svg[data-plot="timing"] [data-bracketed]')).toHaveLength(2);
        // One bar for both readings sets neither aside.
        expect(container.querySelector('g[data-note="c"] [data-bracketed]')).toBeNull();
        expect(container.querySelector('rect[data-set-aside]')?.getAttribute('stroke-dasharray')).toBe('none');
        // In black where the readings differ, and as quiet as the grey bar where they agree.
        const strokeOf = (id: string) =>
            container.querySelector(`g[data-note="${id}"] [data-bracketed]`)?.getAttribute('stroke');
        expect([strokeOf('a'), strokeOf('b')]).toEqual([AGREED_EDGE, 'black']);
        expect(tooltip(container, 'rect', 'b', 'rec2')).toBe(`rec2, ${struck('onset +30 ms, length ±0 ms')}`);
        // The reading taken is the one not struck, and says nothing more.
        expect(tooltip(container, 'rect', 'b', 'rec1')).toBe('rec1');
    });

    it('sets the brace clear of the bracket before the earliest bar', () => {
        // Both readings strike note a together, from different symbols, and rec2's is set aside:
        // its bracket stands before the onset the brace would otherwise stand at.
        const { container } = mount({
            choices: [{ prefer: 'rec1', aspect: 'timing' }],
            symbols: { 'a/rec1': 'https://example.org/symbol_a1', 'a/rec2': 'https://example.org/symbol_a2' },
        });

        const numbers = (selector: string) =>
            [...(container.querySelector(selector)?.getAttribute('d') ?? '').matchAll(/-?[\d.]+/g)].map((n) => Number(n[0]));
        const [spine] = numbers('g[data-note="a"] path[data-brace]');
        // `M left top Q control middle left bottom`: a quadratic bows out halfway to its control.
        const [left, , control] = numbers('g[data-note="a"] [data-bracketed]');
        expect(spine).toBeLessThan((left! + control!) / 2);
    });

    it('holds the bars set aside one under the other in one pair of brackets, and no bar taken', () => {
        // Note b struck later in rec2, so that its three readings are drawn a bar each.
        const pairs = (prefer: string) => {
            const { container } = mount({
                readings: ['rec1', 'rec2', 'rec3'],
                choices: [{ prefer, aspect: 'timing' }],
                moved: { 'b/rec2': { onset: 30 } },
            });
            return [...container.querySelectorAll('g[data-note="b"] [data-bracketed]')].map((pair) => pair.getAttribute('data-readings'));
        };

        expect(pairs('rec1')).toEqual(['rec2 rec3']);
        // The one taken parts the two it stands between.
        expect(pairs('rec2')).toEqual(['rec1', 'rec3']);
    });

    it('holds the presses of neighbouring readings set aside at once in one pair of brackets', () => {
        const { container } = mount({
            readings: ['rec1', 'rec2', 'rec3'],
            pedals: [
                { 'xml:id': 'p1', type: 'sustain', 'milliseconds.date': 700, 'milliseconds.date.end': 1500, source: 'rec1' },
                // Its own id, as a reading's record may give it: matched by when it is down.
                { 'xml:id': 'p1b', type: 'sustain', 'milliseconds.date': 760, 'milliseconds.date.end': 1600, source: 'rec2' },
                { 'xml:id': 'p1', type: 'sustain', 'milliseconds.date': 700, 'milliseconds.date.end': 1500, source: 'rec3' },
                // Down only after the others are up again, so in brackets of its own.
                { 'xml:id': 'p2', type: 'sustain', 'milliseconds.date': 2000, 'milliseconds.date.end': 2400, source: 'rec3' },
            ],
            choices: [{ prefer: 'rec1', aspect: 'pedalling' }],
        });

        expect([...container.querySelectorAll('[data-lane="sustain"] [data-bracketed]')].map((pair) => pair.getAttribute('data-readings'))).toEqual(
            ['rec2 rec3', 'rec3'],
        );
    });

    it('brackets nothing while the readings still stand', () => {
        const { container, bars, showPlot } = mount();

        expect(bars('rect[data-set-aside]')).toEqual([]);
        showPlot('Velocity');
        expect(container.querySelector('[data-bracketed]')).toBeNull();
        expect(tooltip(container, 'circle', 'b', 'rec2')).toBe('rec2, velocity 80');
    });

    it('brackets the dots of a reading whose velocity was set aside', () => {
        const { container, dots, showPlot } = mount({ choices: [{ prefer: 'rec1', aspect: 'velocity' }] });

        showPlot('Velocity');
        expect(dots('circle[data-set-aside]')).toEqual(['a/rec2', 'b/rec2', 'c/rec2', 'd/rec2']);
        expect(container.querySelectorAll('svg[data-plot="velocity"] [data-bracketed]')).toHaveLength(4);
        // Filled as any other, rather than hollow: the brackets are what say it.
        expect(container.querySelector('circle[data-set-aside]')?.getAttribute('fill')).not.toBe('white');
        expect(tooltip(container, 'circle', 'b', 'rec2')).toBe(`rec2, ${struck('velocity 80 (+16)')}`);
        expect(tooltip(container, 'circle', 'b', 'rec1')).toBe('rec1, velocity 64');
    });

    it('brackets each press set aside, and no other', () => {
        const { container } = mount({
            pedals: lanes(),
            choices: [
                { scope: 'global', from: 720, to: 1440, prefer: 'rec2', aspect: 'pedalling' },
                { prefer: 'rec1', aspect: 'timing' },
            ],
        });

        const bracketedIn = (lane: string) =>
            [...container.querySelectorAll(`[data-lane="${lane}"] [data-bracketed]`)].map((pair) => pair.getAttribute('data-readings'));
        expect([bracketedIn('sustain'), bracketedIn('soft')]).toEqual([['rec1'], []]);
        // What it has of the press struck through, measured from the one taken.
        expect(container.querySelector('rect[data-press="p1"][data-source="rec1"] title')?.textContent).toBe(
            `rec1, sustain pedal, ${struck('down −10 ms, held −90 ms')}`,
        );
        expect(container.querySelector('rect[data-press="p1"][data-source="rec2"] title')?.textContent).toBe(
            'rec2, sustain pedal',
        );
    });

    it('leaves the brackets to say themselves, and names only the readings in the legend', () => {
        const { container } = mount({ choices: [{ prefer: 'rec1' }] });

        expect(container.querySelector('[data-legend]')?.textContent).toBe('rec1rec2');
    });
});

describe('hearing the readings against each other', () => {
    const reading = (name: RegExp) =>
        within(screen.getByRole('group', { name: 'The readings' })).getByRole('button', { name });
    /** What the app bar's Play plays, as its menu button names it. */
    const plays = (transport: HTMLElement) => within(transport).getByRole('button', { name: /^What plays: / });
    const play = (transport: HTMLElement) => within(transport).getByRole('button', { name: /^(Play|Stop)$/ });

    it('plays each reading from its line in the legend, and the transport turns with it', () => {
        const { bar, transport } = mount();

        // The desk has no Play of its own: the base text and the readings are the app bar's.
        expect(within(bar).queryByRole('button', { name: /^(Play|Stop)/ })).toBeNull();
        expect(reading(/^Hear rec1$/)).toBeEnabled();
        expect(reading(/^Hear rec2$/)).toBeEnabled();
        // Not until every note has its reading.
        fireEvent.click(plays(transport));
        expect(screen.getByRole('menuitem', { name: /^Base text, the whole piece/ })).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByRole('menuitem', { name: /^Rec2, the whole piece/ })).not.toHaveAttribute('aria-disabled');
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

        // Pressed, a reading plays, or waits for the samples to: its button stops it, and so does
        // the transport's, which now names it.
        fireEvent.click(reading(/^Hear rec2$/));
        expect(reading(/^Stop rec2$/)).toHaveAttribute('aria-pressed', 'true');
        expect(reading(/^Hear rec1$/)).toHaveAttribute('aria-pressed', 'false');
        expect(plays(transport)).toHaveAccessibleName('What plays: Rec2, the whole piece');
        expect(play(transport)).toHaveAccessibleName('Stop');
        // Another reading is turned to where the music is.
        fireEvent.click(reading(/^Hear rec1$/));
        expect(reading(/^Stop rec1$/)).toBeInTheDocument();
        expect(reading(/^Hear rec2$/)).toBeInTheDocument();
        expect(plays(transport)).toHaveAccessibleName('What plays: Rec1, the whole piece');
        fireEvent.click(play(transport));
        expect(reading(/^Hear rec1$/)).toHaveAttribute('aria-pressed', 'false');
        expect(play(transport)).toHaveAccessibleName('Play');
    });

    it('plays the base text once a reading is taken for the whole piece', () => {
        const { transport } = mount({ choices: [{ prefer: 'rec2' }] });

        expect(plays(transport)).toHaveAccessibleName('What plays: Base text, the whole piece');
        expect(play(transport)).toBeEnabled();
        fireEvent.click(play(transport));
        expect(play(transport)).toHaveAccessibleName('Stop');
        // No reading sounds, so none of their buttons stops.
        expect(reading(/^Hear rec1$/)).toHaveAttribute('aria-pressed', 'false');
        expect(reading(/^Hear rec2$/)).toHaveAttribute('aria-pressed', 'false');
    });

    it('can be listened to in the viewer', () => {
        mount({ editable: false });

        expect(reading(/^Hear rec1$/)).toBeEnabled();
    });
});

/**
 * Takes of one roll agree to the millisecond on nearly every note, so the roll is drawn to show
 * where they do not: thin and grey where the readings agree, tall, braced and in colour where they
 * differ, with how far apart in their tooltips and a way through the places in the toolbar.
 */
describe('what differs between the readings', () => {
    /** Note `d` struck 100 ms later in rec2, and `a` held 60 ms longer: the rest agree. */
    const moved = { 'd/rec2': { onset: 100 }, 'a/rec2': { length: 60 } };

    it('draws a note the readings time alike as one grey bar, unbraced, and one they differ on a bar each, braced', () => {
        const { container } = mount({ moved: { 'c/rec2': { onset: 100 } } });

        expect(fills(container, 'b')).toEqual([AGREED]);
        expect(container.querySelector('rect[data-id="b"]')).toHaveAttribute('data-readings', 'rec1 rec2');
        expect(container.querySelector('g[data-note="b"] path[data-brace]')).toBeNull();
        expect(fills(container, 'c')).toEqual(['#e6194B', '#3cb44b']);
        expect(container.querySelector('g[data-note="c"] path[data-brace]')).not.toBeNull();
        expect([...container.querySelectorAll('g[data-differs]')].map((g) => g.getAttribute('data-note'))).toEqual(['c']);
    });

    it('says of the one bar which readings it stands for, and marks which was taken', () => {
        const { container, taken } = mount({ choices: [{ prefer: 'rec2', aspect: 'timing' }] });

        expect(container.querySelector('rect[data-id="a"] title')?.textContent).toBe('rec1 and rec2, alike');
        expect(taken()).toEqual(['a/rec2', 'b/rec2', 'c/rec2', 'd/rec2']);
    });

    it('keeps the readings of a note apart where they time it alike from different symbols of the roll', () => {
        const { container } = mount({
            editable: false,
            symbols: { 'b/rec1': 'https://example.org/symbol_b1', 'b/rec2': 'https://example.org/symbol_b2', 'c/rec1': 'https://example.org/symbol_c', 'c/rec2': 'https://example.org/symbol_c' },
        });

        expect(fills(container, 'b')).toEqual([AGREED, AGREED]);
        // One symbol for both, which the one bar opens.
        expect(fills(container, 'c')).toEqual([AGREED]);
        expect(container.querySelector('rect[data-id="c"]')?.closest('a')).toHaveAttribute('href', 'https://example.org/symbol_c');
    });

    it('says in the tooltip of a bar how far its reading strikes and holds the note from the first', () => {
        const { container } = mount({ moved });

        expect(container.querySelector('rect[data-id="d"][data-source="rec2"] title')?.textContent).toBe(
            'rec2, onset +100 ms, length ±0 ms',
        );
        expect(container.querySelector('rect[data-id="a"][data-source="rec2"] title')?.textContent).toBe(
            'rec2, onset ±0 ms, length +60 ms',
        );
    });

    it('measures from the reading taken', () => {
        const { container } = mount({ moved, choices: [{ prefer: 'rec2', aspect: 'timing' }] });

        expect(container.querySelector('rect[data-id="d"][data-source="rec1"] title')?.textContent).toBe(
            `rec1, ${struck('onset −100 ms, length ±0 ms')}`,
        );
    });

    it('draws the bars of a note the readings differ on tall and braced, and the one bar of a note they agree on thin', () => {
        const { container } = mount({ moved });
        const heights = (id: string) =>
            [...container.querySelectorAll(`svg[data-plot="timing"] rect[data-id="${id}"]`)].map((bar) => Number(bar.getAttribute('height')));

        const [agreed] = heights('b');
        expect(heights('d')).toHaveLength(2);
        for (const height of heights('d')) expect(height).toBeGreaterThan(2 * agreed!);
        // The brace is as tall as the bars it holds.
        const brace = container.querySelector('g[data-note="d"] path[data-brace]')?.getAttribute('d') ?? '';
        const ys = [...brace.matchAll(/M [\d.-]+ ([\d.-]+)/g)].map((match) => Number(match[1]));
        const bars = [...container.querySelectorAll('rect[data-id="d"]')].map((bar) => Number(bar.getAttribute('y')));
        expect(Math.min(...ys)).toBeCloseTo(Math.min(...bars), 6);
    });

    it('takes a click anywhere on the row of the one bar, thin as it is', () => {
        const { container, scope } = mount({ moved });

        const row = container.querySelector('g[data-note="b"] rect[fill="transparent"]');
        expect(row).not.toBeNull();
        fireEvent.click(row!);
        expect(scope()).toBe('1 note');
    });

    it('draws a press the readings make alike as one grey bar, unbraced, and one they make differently a bar each, braced', () => {
        // Well before them, a press both readings make alike.
        const alike: AlignedPedal[] = ['rec1', 'rec2'].map((source) => (
            { 'xml:id': 'p0', type: 'sustain', 'milliseconds.date': 50, 'milliseconds.date.end': 150, source }
        ));
        const { container } = mount({ pedals: [...alike, ...lanes()] });
        const bars = (group: string) =>
            [...container.querySelectorAll(`g[data-press-group="${group}"] rect[data-press]`)].map((bar) => bar.getAttribute('fill'));
        const braced = (group: string) => container.querySelector(`g[data-press-group="${group}"] path[data-brace]`) !== null;

        expect(bars('p0')).toEqual([AGREED]);
        expect(container.querySelector('rect[data-press="p0"]')).toHaveAttribute('data-readings', 'rec1 rec2');
        expect(braced('p0')).toBe(false);
        // The sustain is pressed 10 ms and lifted 100 ms later in rec2, the soft pedal pressed in
        // rec1 alone, which has a bar to itself and rec2 none.
        expect(bars('p1')).toEqual(['#e6194B', '#3cb44b']);
        expect(braced('p1')).toBe(true);
        expect([...container.querySelectorAll('g[data-press-group="p2"] rect[data-source]')].map((bar) => bar.getAttribute('data-source'))).toEqual(['rec1']);
    });

    it('leaves out the brace of a press put down again as the one before comes up, and its white short of that release', () => {
        // The press both readings make alike comes up 10 ms before rec1 presses again.
        const alike: AlignedPedal[] = ['rec1', 'rec2'].map((source) => (
            { 'xml:id': 'p0', type: 'sustain', 'milliseconds.date': 100, 'milliseconds.date.end': 690, source }
        ));
        const { container } = mount({ pedals: [...alike, ...lanes()] });
        const number = (selector: string, name: string) => Number(container.querySelector(selector)!.getAttribute(name));

        expect(container.querySelector('g[data-press-group="p1"] path[data-brace]')).toBeNull();
        const released = number('rect[data-press="p0"]', 'x') + number('rect[data-press="p0"]', 'width');
        expect(number('rect[data-halo="p1"]', 'x')).toBeGreaterThanOrEqual(released);
    });

    it('lays the white of every stack under the marks of all, so that one does not hide the end of the one before', () => {
        // Notes a and b and the two presses each differ, the second press put down as the first
        // comes up in rec2, a brace's width after it.
        const { container } = mount({
            moved: { 'a/rec2': { length: 60 }, 'b/rec2': { onset: 30 } },
            pedals: [
                ...lanes().filter((pedal) => pedal.type === 'sustain'),
                { 'xml:id': 'p3', type: 'sustain', 'milliseconds.date': 1610, 'milliseconds.date.end': 2000, source: 'rec1' },
            ],
        });
        const before = (first: string, then: string) =>
            Boolean(container.querySelector(first)!.compareDocumentPosition(container.querySelector(then)!) & Node.DOCUMENT_POSITION_FOLLOWING);

        expect(before('[data-halo="b"]', 'rect[data-id="a"][data-source="rec2"]')).toBe(true);
        expect(before('[data-halo="p3"]', 'rect[data-press="p1"][data-source="rec2"]')).toBe(true);
    });

    it('stands each reading of a press in its own place, so that one which does not press leaves it empty', () => {
        const { container } = mount({
            readings: ['rec1', 'rec2', 'rec3'],
            pedals: [
                { 'xml:id': 'p1', type: 'sustain', 'milliseconds.date': 700, 'milliseconds.date.end': 1500, source: 'rec1' },
                { 'xml:id': 'p1', type: 'sustain', 'milliseconds.date': 700, 'milliseconds.date.end': 1500, source: 'rec3' },
            ],
        });
        const top = (source: string) => Number(container.querySelector(`rect[data-press="p1"][data-source="${source}"]`)?.getAttribute('y'));
        const height = Number(container.querySelector('rect[data-press="p1"][data-source="rec1"]')?.getAttribute('height'));

        // rec2's place between them is empty: two bars and a gap apart, not one.
        expect(top('rec3') - top('rec1')).toBeCloseTo(2 * (height + 2), 6);
    });

    it('goes from one place to the next, and round again', () => {
        const { container, bar } = mount({ moved });
        const toolbar = within(bar);
        const roll = container.querySelector('svg[data-plot="timing"]')!.parentElement!;
        const next = () => fireEvent.click(toolbar.getByRole('button', { name: 'Next difference' }));
        const at = () => container.querySelector('rect[data-at]')?.getAttribute('data-place');

        expect(toolbar.getByText('2 places')).toBeInTheDocument();
        expect(at()).toBeUndefined();

        next();
        expect(at()).toBe('0');
        expect(toolbar.getByText('1 of 2')).toBeInTheDocument();
        next();
        expect(at()).toBe('1');
        // To the middle of note d, from its onset in rec1 to its release in rec2, at 20 px a second.
        expect(roll.scrollLeft).toBeCloseTo(((2.16 + 2.76) / 2) * 20);
        next();
        expect(at()).toBe('0');
        fireEvent.click(toolbar.getByRole('button', { name: 'Previous difference' }));
        expect(at()).toBe('1');
    });

    it('has nowhere to go where the readings agree throughout', () => {
        const { container, bar } = mount();

        expect(within(bar).getByRole('button', { name: 'Next difference' })).toBeDisabled();
        expect(container.querySelectorAll('rect[data-place]')).toHaveLength(0);
    });
});

/**
 * The velocity plot drawn as the roll is: grey where every reading strikes a note at one velocity,
 * and in the readings' colours where they do not, so that the colours are where there is something
 * to choose.
 */
describe('the velocities the readings strike alike', () => {
    /** The fills of a note's dots on the velocity plot: one per reading, or one for all of them. */
    const dotFills = (container: HTMLElement, id: string) =>
        [...container.querySelectorAll(`svg[data-plot="velocity"] circle[data-id="${id}"]`)].map((dot) => dot.getAttribute('fill'));

    it('draws a note every reading strikes at one velocity as one grey dot, and one they differ on a dot each in colour', () => {
        const { container, showPlot, dots } = mount({ velocities: { 'b/rec2': 64 } });

        showPlot('Velocity');
        expect(dotFills(container, 'b')).toEqual([AGREED]);
        expect(container.querySelector('circle[data-id="b"]')).toHaveAttribute('data-readings', 'rec1 rec2');
        expect(container.querySelector('circle[data-id="b"] title')?.textContent).toBe('rec1 and rec2, alike, velocity 64');
        // Nothing to join.
        expect(container.querySelector('g[data-note="b"] polyline')).toBeNull();
        expect(dotFills(container, 'c')).toEqual(['#e6194B', '#3cb44b']);
        expect([...container.querySelectorAll('svg[data-plot="velocity"] g[data-differs]')].map((g) => g.getAttribute('data-note'))).toEqual(['a', 'c', 'd']);
        // Every reading still drawn, the one dot standing for both.
        expect(dots('circle[data-source], circle[data-readings]')).toHaveLength(8);
    });

    it('takes a velocity one step apart for a difference', () => {
        const { container, showPlot } = mount({ velocities: { 'b/rec2': 65 } });

        showPlot('Velocity');
        expect(dotFills(container, 'b')).toEqual(['#e6194B', '#3cb44b']);
    });

    it('marks which reading the one dot was taken from, edged no more than the grey around it', () => {
        const { container, showPlot } = mount({ velocities: { 'b/rec2': 64 }, choices: [{ prefer: 'rec2', aspect: 'velocity' }] });

        showPlot('Velocity');
        const dot = container.querySelector('circle[data-id="b"]');
        expect(dot).toHaveAttribute('data-taken', 'rec2');
        expect(dot).toHaveAttribute('stroke', AGREED);
        expect(container.querySelector('g[data-note="b"] [data-bracketed]')).toBeNull();
        // Where they differ, the one taken is edged in black and the other bracketed.
        expect(container.querySelector('circle[data-id="c"][data-source="rec2"]')).toHaveAttribute('stroke', 'black');
        expect(container.querySelector('g[data-note="c"] [data-bracketed]')).not.toBeNull();
    });

    it('keeps a dot for each reading where they strike the note alike from different symbols, grey until hovered', () => {
        const { container, showPlot } = mount({
            editable: false,
            velocities: { 'b/rec2': 64 },
            symbols: { 'b/rec1': 'https://example.org/symbol_b1', 'b/rec2': 'https://example.org/symbol_b2' },
        });

        showPlot('Velocity');
        expect(dotFills(container, 'b')).toEqual([AGREED, AGREED]);
        fireEvent.mouseEnter(container.querySelector('svg[data-plot="velocity"] g[data-note="b"]')!);
        expect(dotFills(container, 'b')).toEqual(['#e6194B', '#3cb44b']);
    });
});
