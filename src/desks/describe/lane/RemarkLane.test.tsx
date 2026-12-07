/**
 * The remark lane over a desk: the remarks at the desk's scale, D to say something of the
 * selection, a remark taken in hand and A to add the selection to it.
 *
 * jsdom lays nothing out, so the desk below is a bare scroller that says how wide it is.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useReducer, useState } from 'react';
import { Alignment, type AlignedNote } from '../../../fitting/alignment';
import type { CallOutcome } from '../../../fitting/fit';
import { CallSelectionProvider } from '../../../hooks/CallSelection';
import { EditingContext } from '../../../hooks/Editing';
import { WorkDocumentProvider, useWorkDocument } from '../../../hooks/WorkDocument';
import { ZoomContext } from '../../../hooks/ZoomProvider';
import type { Call } from '../../../model/Work';
import { EMPTY_WORK, initialHistory, workHistoryReducer } from '../../../model/workReducer';
import { remarkCall, remarksOf } from '../document';
import { RemarkLane } from './RemarkLane';

afterEach(cleanup);

const note = (id: string, date: number): AlignedNote => ({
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
});

const alignment = new Alignment([note('a', 0), note('b', 720), note('c', 1440), note('d', 2160)]);

/** A remark said of calls, and so drawn nowhere: it is where they are. */
const saidOf = (id: string, text: string, pointsTo: string[]): Call => {
    const call = remarkCall(id, text, null, '2026-12-07T00:00:00.000Z');
    return { ...call, options: { ...call.options, pointsTo } };
};

/** A remark said of the first tempo, which is on the first half; a second tempo no remark speaks of. */
const calls: Call[] = [
    { id: 'tempo-1', name: 'InsertTempo', options: { from: 0, to: 1440 } },
    { id: 'tempo-2', name: 'InsertTempo', options: { from: 1440 } },
    saidOf('r-1', 'slower', ['tempo-1']),
];

const outcomes: CallOutcome[] = [
    { id: 'tempo-1', elements: [], range: { from: 0, to: 1440 }, evidence: [] },
    { id: 'tempo-2', elements: [], range: { from: 1440, to: null }, evidence: [] },
    { id: 'choice-1', elements: [], range: { from: 1440, to: 2160 }, evidence: [] },
];

/** Ticks to pixels on the desk below: 0.1 px a tick, from 20 px in. */
const ZOOM = { symbolic: { stretchX: 0.1 }, physical: { stretchX: 20 }, setStretchX: () => {} };
const ORIGIN = 20;

let document_: readonly Call[] = [];

const Probe = () => {
    const { calls: now } = useWorkDocument();
    useEffect(() => {
        document_ = now;
    }, [now]);
    return null;
};

interface EditorProps {
    selected: string[];
    desk?: string;
    provenance?: Call[];
    /** Where each call acts, as the last fit reported it. */
    reported?: CallOutcome[];
}

const Editor = ({ selected, desk = 'tempo', provenance = calls, reported = outcomes }: EditorProps) => {
    const [history, dispatch] = useReducer(workHistoryReducer, initialHistory({ ...EMPTY_WORK, provenance }));
    const [active, setActive] = useState(new Set(selected));
    const [inHand, setInHand] = useState<string | null>(null);
    return (
        <EditingContext value={true}>
            <ZoomContext value={ZOOM}>
                <WorkDocumentProvider history={history} dispatch={dispatch}>
                    <CallSelectionProvider
                        calls={history.present.provenance}
                        outcomes={reported}
                        activeCallIds={active}
                        setActiveCallIds={setActive}
                        onRemoveCalls={() => {}}
                        focusCall={() => {}}
                    >
                        <Probe />
                        <div>
                            <RemarkLane
                                inHand={inHand}
                                setInHand={setInHand}
                                desk={desk}
                                outcomes={reported}
                                alignment={alignment}
                                tickToSeconds={null}
                                secondsToTick={null}
                            />
                            <div
                                data-scroll-domain="symbolic"
                                data-scroll-origin={String(ORIGIN)}
                                ref={(element) => {
                                    if (element) Object.defineProperty(element, 'clientWidth', { value: 800, configurable: true });
                                }}
                            />
                        </div>
                    </CallSelectionProvider>
                </WorkDocumentProvider>
            </ZoomContext>
        </EditingContext>
    );
};

/** The lane finds the desk on the next frame. */
const mount = async (selected: string[] = []) => {
    render(<Editor selected={selected} />);
    return screen.findByText('slower');
};

/** Beside the tempo and the remark on it, a reading taken and a remark said of that. */
const withChoice: Call[] = [
    ...calls,
    { id: 'choice-1', name: 'MakeChoice', options: { from: 1440, to: 2160 } },
    saidOf('r-2', 'the second take is cleaner', ['choice-1']),
];

/** Where a remark is drawn in the lane, in ticks of the desk below. */
const stretchOf = (id: string) => {
    const style = getComputedStyle(document.querySelector<HTMLElement>(`[data-remark="${id}"]`)!);
    const from = (parseFloat(style.left) - ORIGIN) / ZOOM.symbolic.stretchX;
    return { from, to: from + parseFloat(style.width) / ZOOM.symbolic.stretchX };
};

const press = (key: string) => {
    const code = `Key${key.toUpperCase()}`;
    fireEvent.keyDown(document, { key, code });
    fireEvent.keyUp(document, { key, code });
};

describe('the remark lane', () => {
    it('writes each remark over the place its calls act on, at the scale of the desk below', async () => {
        const words = await mount();
        const remark = words.closest<HTMLElement>('[data-remark]');
        expect(remark?.dataset.remark).toBe('r-1');
        // Placed by MUI's `sx`, a class: what jsdom computes from the sheet it writes.
        const placed = getComputedStyle(remark!);
        expect(placed.left).toBe(`${String(ORIGIN)}px`);
        expect(placed.width).toBe(`${String(1440 * ZOOM.symbolic.stretchX)}px`);
    });

    it('moves a remark with the calls it points to when they are redrawn', async () => {
        const { rerender } = render(<Editor selected={[]} />);
        await screen.findByText('slower');
        expect(stretchOf('r-1')).toEqual({ from: 0, to: 1440 });

        const redrawn = [{ ...outcomes[0], range: { from: 720, to: 2160 } }, outcomes[1]];
        rerender(<Editor selected={[]} reported={redrawn} />);
        expect(stretchOf('r-1')).toEqual({ from: 720, to: 2160 });
        // Nothing was written: the remark holds no place of its own.
        expect(remarksOf(document_)[0].about).toBeNull();
    });

    it('says something of the selection with D, over the place it acts on, pointing to it', async () => {
        await mount(['tempo-2']);
        await act(async () => press('d'));
        const pen = await screen.findByRole('textbox', { name: 'A new remark' });
        fireEvent.change(pen, { target: { value: 'held back' } });
        await act(async () => fireEvent.keyDown(pen, { key: 'Enter' }));

        const said = remarksOf(document_).find((remark) => remark.text === 'held back');
        // Drawn nowhere: it is over the tempo, which, placed at a date, reaches to the next onset.
        expect(said).toMatchObject({ about: null, pointsTo: ['tempo-2'] });
        expect(stretchOf(said!.id)).toEqual({ from: 1440, to: 2160 });
        expect(await screen.findByText(/^Said of/)).toBeTruthy();
    });

    it('adds the selection to the remark in hand with A, which moves it over both', async () => {
        const words = await mount(['tempo-2']);
        await act(async () => fireEvent.click(words));
        await act(async () => press('a'));

        const [remark] = remarksOf(document_);
        expect(remark).toMatchObject({ id: 'r-1', pointsTo: ['tempo-1', 'tempo-2'], about: null });
        expect(stretchOf('r-1')).toEqual({ from: 0, to: 2160 });
        expect(await screen.findByText(/^Added 1 tempo to “slower” · now/)).toBeTruthy();
    });

    it('offers no ends to drag: a remark is where its calls are', async () => {
        const words = await mount();
        await act(async () => fireEvent.click(words));
        expect(document.querySelector('[data-end]')).toBeNull();
        expect(screen.queryByText(/drag its ends/)).toBeNull();
    });

    it('takes a remark in hand with its calls selected, where nothing else was', async () => {
        const words = await mount();
        await act(async () => fireEvent.click(words));
        expect(screen.getByText(/^select calls on any desk, then A adds them/)).toBeTruthy();
    });

    it('shows over a desk of the interpretation only the remarks on it, and the others when asked', async () => {
        render(<Editor selected={[]} provenance={withChoice} />);
        await screen.findByText('slower');
        expect(screen.queryByText('the second take is cleaner')).toBeNull();

        const others = screen.getByRole('button', { name: 'show 1 remark on the base text' });
        expect(others).toHaveAttribute('aria-pressed', 'false');
        await act(async () => fireEvent.click(others));
        expect(screen.getByText('the second take is cleaner')).toBeTruthy();

        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'hide 1 remark on the base text' })));
        expect(screen.queryByText('the second take is cleaner')).toBeNull();
    });

    it('shows over Base Text only the remarks on the base text', async () => {
        render(<Editor selected={[]} desk="Base Text" provenance={withChoice} />);
        await screen.findByText('the second take is cleaner');
        expect(screen.queryByText('slower')).toBeNull();
        expect(screen.getByRole('button', { name: 'show 1 remark on the interpretation' })).toBeTruthy();
    });

    it('shows a remark nothing has come of yet over every desk, and offers no switch for it', async () => {
        const words = remarkCall('r-3', 'too fast', { kind: 'span', from: 0, to: 720, notes: [] }, '2026-12-07T00:00:00.000Z');
        render(<Editor selected={[]} desk="Base Text" provenance={[...calls.slice(0, 2), words]} />);
        await screen.findByText('too fast');
        expect(document.querySelector('[data-sides]')).toBeNull();
    });
});

