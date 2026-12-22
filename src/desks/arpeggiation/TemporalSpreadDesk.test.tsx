import { describe, expect, it, vi, type Mock } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { Alignment, type AlignedGrace } from '../../fitting/alignment';
import type { Call } from '../../model/Work';
import {
    createMpm,
    ensureDefaultStyle,
    insertDefinition,
    insertInstruction,
    type Mpm,
    NoteOffShift,
    type Scope,
} from '../../fitting/instructions/index';
import { alignedNote, renderDesk, residualOnScore, type DeskOptions } from '../../test/desk';
import { GRACE_COLOUR } from './graceFigures';
import { TemporalSpreadDesk } from './TemporalSpreadDesk';

/**
 * The click track `TemporalSpreadInstruction` auditions a written spread with.
 *
 * Mocked because Tone 14's ESM imports its own files without an extension, which Node does not
 * resolve.
 */
vi.mock('tone', () => ({
    NoiseSynth: class {
        toDestination() {
            return this;
        }
        triggerAttackRelease() {}
    },
    now: () => 0,
}));

/** A note struck `ms` into the recording, sounding `pitch`. */
const note = (id: string, date: number, ms: number, pitch: number, part = 1) =>
    alignedNote(id, date, { 'milliseconds.date': ms, 'midi.pitch': pitch, part });

/** Rolled chords over two parts; the chord at tick 0 spans both. */
const alignment = () =>
    new Alignment([
        note('a', 0, 0, 60),
        note('b', 0, 80, 64),
        note('c', 720, 1000, 62),
        note('d', 720, 1120, 65),
        note('e', 0, 40, 48, 2),
        note('f', 1440, 2000, 43, 2),
        note('g', 1440, 2120, 47, 2),
    ]);

/** A grace note of `group`, leading to `principal` and struck `lead` ms before `ms`. */
const grace = (
    id: string,
    group: string,
    principal: string,
    date: number,
    ms: number,
    part = 1,
): AlignedGrace => ({
    'xml:id': id,
    group,
    principal,
    tied: false,
    part,
    date,
    slot: 0,
    'midi.pitch': 67,
    pitchname: 'g',
    accidentals: 0,
    velocity: 50,
    'milliseconds.date': ms,
    'milliseconds.date.end': ms + 80,
});

/** The same score with a grace note before `d`, in part 1, and one before `f`, in part 2. */
const withGraces = () => {
    const msm = alignment();
    msm.graces = [
        grace('g1', 'gg', 'd', 720, 820),
        grace('g2', 'hh', 'f', 1440, 1700, 2),
    ];
    return msm;
};

/** Over `alignment()` unless given, recorded exactly on the score grid. */
const mount = (part: Scope = 'global', options: DeskOptions = {}) => {
    const desk = renderDesk(TemporalSpreadDesk, {
        msm: alignment(),
        residual: residualOnScore(),
        part,
        ...options,
    });
    return {
        ...desk,
        /** One group per chord plotted. */
        chords: () => document.querySelectorAll('g.chord'),
        /** One line per note of them, plus the placement line every chord carries. */
        lines: () => document.querySelectorAll('g.chord line'),
        /** One group per spread the document holds here, a roll's or a grace figure's. */
        written: () => document.querySelectorAll('g.temporalSpreadInstruction'),
        /** One group per grace figure plotted. */
        figures: () => document.querySelectorAll<SVGGElement>('g.graceFigure'),
    };
};

/** The dialog's own Insert, which is not the bar's button of the same name. */
const confirm = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Insert' });

const thresholdField = () =>
    screen.getByLabelText('Duration Threshold (ms)') as HTMLInputElement;

const openDefaultDialog = () => {
    act(() => {
        screen.getByRole('button', { name: 'Insert Default' }).click();
    });
};

const type = (value: string) => {
    fireEvent.change(thresholdField(), { target: { value } });
};

const sentOptions = (addCall: Mock<(call: Call) => void>) => {
    expect(addCall).toHaveBeenCalledTimes(1);
    const sent = addCall.mock.calls[0][0];
    expect(sent.name).toBe('InsertTemporalSpread');
    return sent.options;
};

describe('what the desk plots', () => {
    it('draws the chords of the scope on the picker, and no others', () => {
        const inScope = (part: Scope) => {
            const desk = mount(part);
            const chords = desk.chords().length;
            const counts = { chords, notes: desk.lines().length - chords };
            desk.unmount();
            return counts;
        };

        // The chord at tick 0 belongs to both parts.
        expect(inScope('global')).toEqual({ chords: 3, notes: 7 });
        expect(inScope(0)).toEqual({ chords: 2, notes: 4 });
        expect(inScope(1)).toEqual({ chords: 2, notes: 3 });
    });
});

describe('the spreads it draws as written', () => {
    /** A definition holding one frame in ticks, as a stylized ornament's does. */
    const framed = (mpm: Mpm, name: string, offset: number, length: number) => {
        insertDefinition(
            mpm,
            'ornamentDef',
            {
                name,
                temporalSpreads: [{
                    frameOffset: { value: offset, suffix: 'ticks' },
                    frameLength: { value: length, suffix: 'ticks' },
                    noteoffShift: NoteOffShift.Monophonic,
                }],
            },
            'global',
        );
    };

    /** The grace figure before `d`, written as `graceSpread` writes one. */
    const figure = (mpm: Mpm) =>
        insertInstruction(mpm, 'ornament', 'global', {
            id: 'grace_gg',
            date: 720,
            nameRef: 'figure',
            noteid: '#d',
            noteOrder: '#g1 #d',
            notes: [{ id: 'g1', midiPitch: 67 }],
        });

    /** The chord at tick 720 with its roll written, and the grace figure before its `d`. */
    const stylized = () => {
        const mpm = createMpm();
        framed(mpm, 'roll', -60, 120);
        framed(mpm, 'figure', -300, 300);
        ensureDefaultStyle(mpm, 'ornament', 'global');
        insertInstruction(mpm, 'ornament', 'global', {
            id: 'ornament_720',
            date: 720,
            nameRef: 'roll',
            noteOrder: 'ascending pitch',
        });
        figure(mpm);
        return mpm;
    };

    const fillOf = (group: Element | null) => group?.querySelector('rect')?.getAttribute('fill');

    it('is a roll in grey and a grace figure in its own colour', () => {
        const desk = mount('global', { mpm: stylized(), msm: withGraces() });

        expect(desk.written()).toHaveLength(2);
        expect(fillOf(document.querySelector('[data-ornament="ornament_720"]'))).toBe('gray');
        expect(fillOf(document.querySelector('[data-ornament="grace_gg"]'))).toBe(GRACE_COLOUR);
    });

    // The default that wrote it, not the style pass that defined it afterwards.
    it('selects the call that wrote a figure from a click on the figure itself', () => {
        const { figures, setActiveCallIds } = mount('global', {
            mpm: stylized(),
            msm: withGraces(),
            editable: false,
            outcomes: [
                { id: 'all figures', elements: ['grace_gg'], range: null, evidence: [] },
                { id: 'style', elements: ['ornament_720', 'grace_gg'], range: null, evidence: [] },
            ],
        });

        // `hh` is written by nothing, and a click on it does nothing here.
        act(() => {
            fireEvent.click(figures()[1]?.querySelector('rect') as Element);
        });
        expect(setActiveCallIds).not.toHaveBeenCalled();

        act(() => {
            fireEvent.click(figures()[0]?.querySelector('rect') as Element);
        });
        expect(setActiveCallIds).toHaveBeenCalledWith(new Set(['all figures']));
    });

    // Taken for a roll, the chord would read as written and lose its placement line.
    it('does not take a figure on one of its notes for the roll of a chord', () => {
        const mpm = createMpm();
        framed(mpm, 'figure', -300, 300);
        ensureDefaultStyle(mpm, 'ornament', 'global');
        figure(mpm);
        mount('global', { mpm, msm: withGraces() });

        act(() => {
            fireEvent.click(document.querySelector('g.chord[data-date="720"] rect') as Element);
        });
        // Between `c` at 1000 ms and `d` at 1120, where the default placement estimates the beat.
        const placed = document.querySelector('g.chord[data-date="720"] line[stroke="red"]');
        expect(Number(placed?.getAttribute('x1'))).toBeCloseTo(21.2, 6);
    });
});

describe('the grace figures it plots', () => {
    it('draws the figures of the scope, from the first grace note to the strike of the principal', () => {
        const inScope = (part: Scope) => {
            const desk = mount(part, { msm: withGraces() });
            const groups = [...desk.figures()].map((figure) => figure.dataset.group);
            desk.unmount();
            return groups;
        };

        expect(inScope('global')).toEqual(['gg', 'hh']);
        expect(inScope(0)).toEqual(['gg']);
        expect(inScope(1)).toEqual(['hh']);

        // `g1` at 820 ms and `d` at 1120, at 20 px a second.
        const desk = mount('global', { msm: withGraces() });
        const frame = desk.figures()[0]?.querySelector('rect');
        expect(Number(frame?.getAttribute('x'))).toBeCloseTo(16.4, 6);
        expect(Number(frame?.getAttribute('width'))).toBeCloseTo(6, 6);
        expect(frame?.getAttribute('fill')).toBe(GRACE_COLOUR);
    });

    it('writes the selected figure as a spread over its group, with no dialog to pass', () => {
        const { addCall, figures } = mount(1, { msm: withGraces() });

        act(() => {
            fireEvent.click(figures()[0]?.querySelector('rect') as Element);
        });
        expect(figures()[0]?.dataset.selected).toBe('true');
        act(() => {
            screen.getByRole('button', { name: 'Insert' }).click();
        });

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(addCall).toHaveBeenCalledTimes(1);
        const sent = addCall.mock.calls[0][0];
        expect(sent.name).toBe('InsertTemporalSpread');
        expect(sent.options).toEqual({ scope: 1, group: 'hh' });
    });

    it('lets go of the figure when a chord is chosen', () => {
        const { figures } = mount('global', { msm: withGraces() });

        act(() => {
            fireEvent.click(figures()[0]?.querySelector('rect') as Element);
        });
        act(() => {
            fireEvent.click(document.querySelector('g.chord[data-date="720"] rect') as Element);
        });
        expect(figures()[0]?.dataset.selected).toBeUndefined();
        act(() => {
            screen.getByRole('button', { name: 'Insert' }).click();
        });
        expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('is only read in the viewer', () => {
        const { figures } = mount('global', { msm: withGraces(), editable: false });

        expect(figures()).toHaveLength(2);
        act(() => {
            fireEvent.click(figures()[0]?.querySelector('rect') as Element);
        });
        expect(figures()[0]?.dataset.selected).toBeUndefined();
    });

    it('names its grace notes and how long it took, under the pointer', () => {
        const { figures } = mount('global', { msm: withGraces() });

        expect(figures()[0]?.querySelector('text')).toBeNull();
        act(() => {
            fireEvent.mouseOver(figures()[0]?.querySelector('rect') as Element);
        });
        // `g1` is a G4, 300 ms before the `d` it leads to.
        expect(figures()[0]?.querySelector('text')?.textContent).toBe('G4 over 300ms');
    });

    // `InsertTemporalSpread` skips such a group, having no strike to measure to.
    it('draws a figure whose principal the recording does not strike, and offers nothing for it', () => {
        const msm = withGraces();
        msm.graces = [...msm.graces, grace('g3', 'lost', 'nobody', 2160, 2500)];
        const { figures } = mount('global', { msm });

        const lost = [...figures()].find((figure) => figure.dataset.group === 'lost');
        expect(lost?.hasAttribute('data-unstruck')).toBe(true);
        expect(lost?.querySelector('rect')).toBeNull();
        expect(lost?.querySelector('line')?.getAttribute('stroke-dasharray')).toBeTruthy();
        expect(lost?.querySelector('title')?.textContent).toMatch(/principal not struck/);
    });

    it('marks the figures the selected call was fitted to, and no others, in either mode', () => {
        for (const editable of [true, false]) {
            const { figures, unmount } = mount('global', {
                msm: withGraces(),
                editable,
                active: ['grace call'],
                outcomes: [{ id: 'grace call', elements: [], range: null, evidence: ['g2', 'f'] }],
            });
            const marked = [...figures()].filter((figure) => figure.hasAttribute('data-evidence'));
            expect(marked.map((figure) => figure.dataset.group)).toEqual(['hh']);
            unmount();
        }
    });
});

describe('every grace figure at once', () => {
    const all = (): Call => ({
        id: 'all figures',
        name: 'InsertTemporalSpread',
        options: { scope: 1, graces: 'all' },
    });

    it('is written by a call that names them all, with no dialog to pass', () => {
        const { addCall } = mount(1, { msm: withGraces() });

        act(() => {
            screen.getByRole('button', { name: 'Insert All' }).click();
        });

        expect(screen.queryByRole('dialog')).toBeNull();
        const sent = addCall.mock.calls[0][0];
        expect(sent.name).toBe('InsertTemporalSpread');
        expect(sent.options).toEqual({ scope: 1, graces: 'all' });
    });

    // Scoped as the rolls' default is, and for its reason: one such call per scope.
    it('is offered once per scope, and taken back by Remove All', () => {
        const { onRemoveCalls, unmount } = mount(1, { msm: withGraces(), calls: [all()] });

        expect(screen.getByRole('button', { name: 'Insert All' })).toBeDisabled();
        act(() => {
            screen.getByRole('button', { name: 'Remove All' }).click();
        });
        expect(onRemoveCalls).toHaveBeenCalledWith(['all figures']);
        unmount();

        mount(0, { msm: withGraces(), calls: [all()] });
        expect(screen.getByRole('button', { name: 'Insert All' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Remove All' })).toBeDisabled();
    });

    // Neither names a date, and only one of the two is a default over the chords.
    it('is not taken for the default of the rolls', () => {
        mount(1, { msm: withGraces(), calls: [all()] });

        expect(screen.getByRole('button', { name: 'Insert Default' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Remove Default' })).toBeDisabled();
    });

    it('is not offered where the scope has no figure to write', () => {
        mount('global');

        expect(screen.getByRole('button', { name: 'Insert All' })).toBeDisabled();
    });
});

describe('the default insert', () => {
    it('sends the threshold the dialog collected', () => {
        const { addCall } = mount();

        openDefaultDialog();
        type('120');
        act(() => {
            confirm().click();
        });

        expect(sentOptions(addCall)).toMatchObject({
            scope: 'global',
            durationThreshold: 120,
        });
    });

    it('sends 35 where the field was left alone', () => {
        const { addCall } = mount();

        openDefaultDialog();
        expect(thresholdField().value).toBe('35');
        act(() => {
            confirm().click();
        });

        expect(sentOptions(addCall)).toMatchObject({ durationThreshold: 35 });
    });

    it('spreads every rolled chord at a threshold of zero', () => {
        const { addCall } = mount();

        openDefaultDialog();
        type('0');
        act(() => {
            confirm().click();
        });

        expect(sentOptions(addCall)).toMatchObject({ durationThreshold: 0 });
    });

    /** An empty box is no threshold at all; see `useNumberField`. */
    it('lets the box be cleared, and falls back while it is', () => {
        const { addCall } = mount();

        openDefaultDialog();
        type('');

        expect(thresholdField().value).toBe('');

        act(() => {
            confirm().click();
        });

        expect(sentOptions(addCall)).toMatchObject({ durationThreshold: 35 });
    });
});

describe('the single insert', () => {
    it('offers no threshold, having a date instead', () => {
        const { addCall } = mount();

        const chord = document.querySelector('g.chord rect');
        if (!chord) throw new Error('no chord to select');
        act(() => {
            chord.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        act(() => {
            screen.getByRole('button', { name: 'Insert' }).click();
        });

        // A single spread is placed by date, so the dialog asks no threshold.
        expect(screen.getByRole('dialog')).toHaveTextContent('Temporal Spread @0');
        expect(screen.queryByLabelText('Duration Threshold (ms)')).toBeNull();

        act(() => {
            confirm().click();
        });

        expect(sentOptions(addCall)).toMatchObject({ date: 0 });
    });
});

describe('in the viewer', () => {
    it('offers no insert, and a click on a chord selects nothing to insert on', () => {
        const desk = mount('global', { editable: false });

        expect(screen.queryByRole('button', { name: 'Insert' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Insert Default' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Remove Default' })).toBeNull();
        // What only draws the plot stays.
        expect(screen.getByLabelText('Beat Length')).toBeInTheDocument();

        const chord = document.querySelector('g.chord rect');
        if (!chord) throw new Error('no chord to click');
        act(() => {
            chord.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(desk.addCall).not.toHaveBeenCalled();
    });
});

describe('what a selected call was fitted to', () => {
    it('marks the chord the spread was fitted to, and no other', () => {
        const desk = mount('global', {
            active: ['spread'],
            outcomes: [
                {
                    id: 'spread',
                    elements: ['ornament_720'],
                    range: { from: 720, to: null },
                    evidence: ['c', 'd'],
                },
            ],
        });

        const marked = [...desk.chords()].filter((chord) => chord.hasAttribute('data-evidence'));
        expect(marked.map((chord) => chord.getAttribute('data-date'))).toEqual(['720']);
    });

    it('marks nothing while nothing is selected', () => {
        mount();
        expect(document.querySelectorAll('[data-evidence]')).toHaveLength(0);
    });
});
