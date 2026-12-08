/**
 * The remark lane along the foot of the window: the remarks at the desk's scale, each pointing up
 * to its calls, D to say something of the selection, a remark taken in hand and A to add the
 * selection to it.
 *
 * jsdom lays nothing out, so the desk above is a bare scroller that says how wide it is.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useReducer, useState } from 'react';
import { Alignment, type AlignedNote } from '../../../fitting/alignment';
import type { CallOutcome } from '../../../fitting/fit';
import { CallSelectionProvider, useCallSelection } from '../../../hooks/CallSelection';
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

/** Ticks to pixels on the desk above: 0.1 px a tick, from 20 px in. */
const ZOOM = { symbolic: { stretchX: 0.1 }, physical: { stretchX: 20 }, setStretchX: () => {} };
const ORIGIN = 20;

let document_: readonly Call[] = [];
let selection_: ReadonlySet<string> = new Set();

const Probe = () => {
    const { calls: now } = useWorkDocument();
    const { activeCallIds } = useCallSelection();
    useEffect(() => {
        document_ = now;
    }, [now]);
    useEffect(() => {
        selection_ = activeCallIds;
    }, [activeCallIds]);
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
                            <div data-desk>
                                <div
                                    data-scroll-domain="symbolic"
                                    data-scroll-origin={String(ORIGIN)}
                                    ref={(element) => {
                                        if (element) Object.defineProperty(element, 'clientWidth', { value: 800, configurable: true });
                                    }}
                                />
                            </div>
                            <RemarkLane
                                inHand={inHand}
                                setInHand={setInHand}
                                desk={desk}
                                outcomes={reported}
                                alignment={alignment}
                                tickToSeconds={null}
                                secondsToTick={null}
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

/**
 * A remark said of a tempo and of a dynamics curve a bar after it, with the second tempo between
 * them, which it does not speak of.
 */
const apart: Call[] = [
    ...calls.slice(0, 2),
    { id: 'dynamics-1', name: 'InsertDynamics', options: { from: 2160, to: 2880 } },
    saidOf('r-1', 'slower', ['tempo-1', 'dynamics-1']),
];
const apartReported: CallOutcome[] = [...outcomes, { id: 'dynamics-1', elements: [], range: { from: 2160, to: 2880 }, evidence: [] }];

/** A stretch drawn in the lane, in ticks of the desk above, from where its own box puts it. */
const ticksOf = (element: Element, origin = ORIGIN) => {
    const style = getComputedStyle(element);
    const from = (parseFloat(style.left) - origin) / ZOOM.symbolic.stretchX;
    return { from, to: from + parseFloat(style.width) / ZOOM.symbolic.stretchX };
};

/** Where a remark is drawn in the lane, in ticks of the desk above. */
const stretchOf = (id: string) => ticksOf(document.querySelector(`[data-remark="${id}"]`)!);

const press = (key: string) => {
    const code = `Key${key.toUpperCase()}`;
    fireEvent.keyDown(document, { key, code });
    fireEvent.keyUp(document, { key, code });
};

describe('the remark lane', () => {
    it('writes each remark under the place its calls act on, at the scale of the desk above', async () => {
        const words = await mount();
        const remark = words.closest<HTMLElement>('[data-remark]');
        expect(remark?.dataset.remark).toBe('r-1');
        // Placed by MUI's `sx`, a class: what jsdom computes from the sheet it writes.
        const placed = getComputedStyle(remark!);
        expect(placed.left).toBe(`${String(ORIGIN)}px`);
        expect(placed.width).toBe(`${String(1440 * ZOOM.symbolic.stretchX)}px`);
    });

    it('stays at the foot of the window, with room kept for it under the desk', async () => {
        await mount();
        const lane = getComputedStyle(document.querySelector('[data-remark-lane]')!);
        expect(lane.position).toBe('fixed');
        expect(lane.bottom).toBe('0px');
        const room = document.querySelector('[data-desk]')?.nextElementSibling;
        expect(room).toHaveAttribute('data-remark-room');
        expect(getComputedStyle(room!).height).toBe(lane.height);
    });

    it('points up to each call a remark speaks of, faintly to one made on another desk', async () => {
        render(<Editor selected={[]} provenance={apart} reported={apartReported} />);
        await screen.findByText('slower');
        // The remark runs from the tempo to the end of the dynamics curve.
        expect(stretchOf('r-1')).toEqual({ from: 0, to: 2880 });
        // Its brackets are drawn inside it, from its left edge.
        const tempo = document.querySelector('[data-call-mark="tempo-1"]')!;
        const dynamics = document.querySelector('[data-call-mark="dynamics-1"]')!;
        expect(ticksOf(tempo, 0)).toEqual({ from: 0, to: 1440 });
        expect(ticksOf(dynamics, 0)).toEqual({ from: 2160, to: 2880 });
        expect(tempo).toHaveAttribute('data-here');
        expect(dynamics).not.toHaveAttribute('data-here');
        // Over the tempo it does not speak of, none.
        expect(document.querySelector('[data-call-mark="tempo-2"]')).toBeNull();
    });

    it('rises over the desk at each of its calls here while it is pointed at', async () => {
        render(<Editor selected={[]} provenance={apart} reported={apartReported} />);
        const remark = (await screen.findByText('slower')).closest('[data-remark]')!;
        expect(document.querySelector('[data-band]')).toBeNull();

        fireEvent.pointerEnter(remark);
        const bands = document.querySelectorAll('[data-band="r-1"]');
        // Over the tempo, and not over the dynamics curve, which this desk does not draw.
        expect(bands).toHaveLength(1);
        expect(ticksOf(bands[0])).toEqual({ from: 0, to: 1440 });

        fireEvent.pointerLeave(remark);
        expect(document.querySelector('[data-band]')).toBeNull();
    });

    it('darkens the remark said of a call selected on the desk, and its bracket over that call', async () => {
        // On the dynamics desk, a remark on a tempo alone is drawn faint.
        render(<Editor selected={[]} desk="dynamics" />);
        const faint = getComputedStyle((await screen.findByText('slower')).closest('[data-remark]')!).color;
        cleanup();

        render(<Editor selected={['tempo-1']} desk="dynamics" />);
        const remark = (await screen.findByText('slower')).closest('[data-remark]')!;
        expect(getComputedStyle(remark).color).not.toBe(faint);
        expect(document.querySelector('[data-call-mark="tempo-1"]')).toHaveAttribute('data-selected');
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

    it('says something of the selection with D, under the place it acts on, pointing to it', async () => {
        await mount(['tempo-2']);
        await act(async () => press('d'));
        const pen = await screen.findByRole('textbox', { name: 'A new remark' });
        fireEvent.change(pen, { target: { value: 'held back' } });
        await act(async () => fireEvent.keyDown(pen, { key: 'Enter' }));

        const said = remarksOf(document_).find((remark) => remark.text === 'held back');
        // Drawn nowhere: it is under the tempo, which, placed at a date, reaches to the next onset.
        expect(said).toMatchObject({ about: null, pointsTo: ['tempo-2'] });
        expect(stretchOf(said!.id)).toEqual({ from: 1440, to: 2160 });
        expect(await screen.findByText(/^Said of/)).toBeTruthy();
    });

    it('adds the selection to the remark in hand with A, which moves it under both', async () => {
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
        expect([...selection_]).toEqual(['tempo-1']);
    });

    it('shows under a desk of the interpretation only the remarks on it', async () => {
        render(<Editor selected={[]} provenance={withChoice} />);
        await screen.findByText('slower');
        expect(screen.queryByText('the second take is cleaner')).toBeNull();
    });

    it('shows under Base Text only the remarks on the base text', async () => {
        render(<Editor selected={[]} desk="Base Text" provenance={withChoice} />);
        await screen.findByText('the second take is cleaner');
        expect(screen.queryByText('slower')).toBeNull();
    });

    it('shows a remark nothing has come of yet under every desk', async () => {
        const words = remarkCall('r-3', 'too fast', { kind: 'span', from: 0, to: 720, notes: [] }, '2026-12-07T00:00:00.000Z');
        render(<Editor selected={[]} desk="Base Text" provenance={[...calls.slice(0, 2), words]} />);
        expect(await screen.findByText('too fast')).toBeTruthy();
    });
});

