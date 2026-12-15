/**
 * The board, mounted on the editor's own document: badges dragged into a box, from one box to
 * another, and out of every box.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useReducer, useState } from 'react';
import { CallSelectionProvider } from '../../../hooks/CallSelection';
import { WorkDocumentProvider, useWorkDocument } from '../../../hooks/WorkDocument';
import { ZoomContext } from '../../../hooks/ZoomProvider';
import type { Call } from '../../../model/Work';
import { EMPTY_WORK, initialHistory, workHistoryReducer } from '../../../model/workReducer';
import { remarkCall, remarksOf } from '../document';
import type { Reach } from '../place';
import { Board } from './Board';

afterEach(cleanup);

const said = (id: string, text: string, pointsTo: string[]): Call => {
    const call = remarkCall(id, text, null, '2026-12-07T00:00:00.000Z');
    return { ...call, options: { ...call.options, pointsTo } };
};

const calls: Call[] = [
    { id: 'tempo-1', name: 'InsertTempo', options: { from: 0, to: 1440 } },
    { id: 'tempo-2', name: 'InsertTempo', options: { from: 1440, to: 2880 } },
    { id: 'tempo-3', name: 'InsertTempo', options: { from: 2880, to: 4320 } },
    said('r-1', 'slower', ['tempo-1', 'tempo-2']),
    said('r-2', 'pressing on', []),
];

const reaches = new Map<string, Reach>([
    ['choice-2', { from: 1440, to: 2880 }],
    ['tempo-1', { from: 0, to: 1440 }],
    ['tempo-2', { from: 1440, to: 2880 }],
    ['tempo-3', { from: 2880, to: 4320 }],
]);
const notes = [0, 720, 1440, 2160, 2880, 3600].map((date) => ({ date, duration: 720 }));
const bars = [
    { n: 1, from: 0, to: 2880 },
    { n: 2, from: 2880, to: 5760 },
];
const ZOOM = { symbolic: { stretchX: 0.1 }, physical: { stretchX: 20 }, setStretchX: () => {} };

let document_: readonly Call[] = [];

const Probe = () => {
    const { calls: now } = useWorkDocument();
    useEffect(() => {
        document_ = now;
    }, [now]);
    return null;
};

/** Where the line is, as a store the board follows. */
const line = (() => {
    let ms = 0;
    const listeners = new Set<() => void>();
    return {
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        read: () => ms,
        put: (at: number) => {
            ms = at;
            for (const listener of listeners) listener();
        },
    };
})();

/** The desk's playback, as far as the board reaches it. */
const heard = {
    bring: vi.fn<(id: string | null) => void>(),
    brought: null as string | null,
    playing: false,
    pending: false,
    line,
    moved: null,
};
/** The roll's notes, a millisecond to the tick. */
const clock = notes.map((note, n) => ({ id: `n${String(n)}`, date: note.date, mpm: { ms: note.date } }));
const choose = vi.fn<(id: string | null) => void>();

const reword = vi.fn<(id: string, text: string) => void>();
const say = vi.fn<(text: string, ids: readonly string[]) => void>();

const Editor = ({ showText = true, provenance = calls }: { showText?: boolean; provenance?: Call[] }) => {
    const [history, dispatch] = useReducer(workHistoryReducer, initialHistory({ ...EMPTY_WORK, provenance }));
    const [active, setActive] = useState(new Set<string>());
    const [chosen, setChosen] = useState<string | null>(null);
    return (
        <ZoomContext value={ZOOM}>
            <WorkDocumentProvider history={history} dispatch={dispatch}>
                <CallSelectionProvider
                    calls={history.present.provenance}
                    outcomes={[]}
                    activeCallIds={active}
                    setActiveCallIds={setActive}
                    onRemoveCalls={() => {}}
                    focusCall={() => {}}
                >
                    <Probe />
                    <Board
                        remarks={remarksOf(history.present.provenance)}
                        reaches={reaches}
                        notes={notes}
                        bars={bars}
                        editable
                        onOpen={() => {}}
                        playback={heard}
                        clock={clock}
                        chosen={chosen}
                        onChoose={(id) => {
                            choose(id);
                            setChosen(id);
                        }}
                        onReword={reword}
                        onSay={say}
                        showText={showText}
                    />
                </CallSelectionProvider>
            </WorkDocumentProvider>
        </ZoomContext>
    );
};

const badge = (id: string) => document.querySelector<HTMLElement>(`[data-badge="${id}"]`)!;
const box = (id: string) => document.querySelector<HTMLElement>(`[data-remark-box="${id}"]`)!;
const board = () => document.querySelector<HTMLElement>('[data-board]')!;
const fresh = () => document.querySelector<HTMLElement>('[data-new-remark]')!;

const transfer = () => ({ setData: () => {}, effectAllowed: '' });

const drag = async (from: HTMLElement, to: HTMLElement) => {
    await act(async () => fireEvent.dragStart(from, { dataTransfer: transfer() }));
    await act(async () => fireEvent.dragOver(to, { dataTransfer: transfer() }));
    await act(async () => fireEvent.drop(to, { dataTransfer: transfer() }));
};

const pointing = () => Object.fromEntries(remarksOf(document_).map((remark) => [remark.id, remark.pointsTo]));

describe('the board', () => {
    it('shows each remark as a box holding its calls, and a call no remark speaks of loose', async () => {
        render(<Editor />);
        expect(await screen.findByText('slower')).toBeTruthy();
        expect(box('r-1').contains(badge('tempo-1'))).toBe(true);
        expect(box('r-1').contains(badge('tempo-2'))).toBe(true);
        expect(box('r-2').querySelector('[data-badge]')).toBeNull();
        expect(document.querySelector('[data-remark-box] [data-badge="tempo-3"]')).toBeNull();
    });

    it('moves a call dragged into another box out of the one it was in', async () => {
        render(<Editor />);
        await drag(badge('tempo-2'), box('r-2'));
        expect(pointing()).toEqual({ 'r-1': ['tempo-1'], 'r-2': ['tempo-2'] });
        expect(box('r-2').contains(badge('tempo-2'))).toBe(true);
    });

    it('puts a loose call dragged into a box in that remark', async () => {
        render(<Editor />);
        await drag(badge('tempo-3'), box('r-1'));
        expect(pointing()['r-1']).toEqual(['tempo-1', 'tempo-2', 'tempo-3']);
    });

    it('leaves a call dragged out of its box onto the board in no remark', async () => {
        render(<Editor />);
        await drag(badge('tempo-1'), board());
        expect(pointing()).toEqual({ 'r-1': ['tempo-2'], 'r-2': [] });
        expect(box('r-1').contains(badge('tempo-1'))).toBe(false);
    });

    it('plays a remark alone from its box, and stops it there while it sounds', async () => {
        render(<Editor />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Hear “slower” alone' })));
        expect(heard.bring).toHaveBeenLastCalledWith('r-1');
        // Not a click on the box: what it speaks of is not selected.
        expect(badge('tempo-1').style.backgroundColor).toBe(badge('tempo-3').style.backgroundColor);
        cleanup();

        Object.assign(heard, { brought: 'r-1', playing: true });
        render(<Editor />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stop “slower”' })));
        expect(heard.bring).toHaveBeenLastCalledWith(null);
        expect(screen.getByRole('button', { name: 'Hear “pressing on” alone' })).toBeTruthy();
        Object.assign(heard, { brought: null, playing: false });
    });

    it('changes a remark’s words where they are, with a double click on them', async () => {
        render(<Editor />);
        await act(async () => fireEvent.doubleClick(screen.getByText('slower')));
        const pen = screen.getByRole('textbox', { name: 'The remark' });
        fireEvent.change(pen, { target: { value: '  much slower ' } });
        await act(async () => fireEvent.keyDown(pen, { key: 'Enter' }));
        await act(async () => fireEvent.blur(pen));
        expect(reword).toHaveBeenCalledTimes(1);
        expect(reword).toHaveBeenLastCalledWith('r-1', 'much slower');
        expect(screen.queryByRole('textbox')).toBeNull();
    });

    it('leaves the words as they were on Escape, or where nothing was changed', async () => {
        reword.mockClear();
        render(<Editor />);
        await act(async () => fireEvent.doubleClick(screen.getByText('slower')));
        let pen = screen.getByRole('textbox', { name: 'The remark' });
        fireEvent.change(pen, { target: { value: 'faster' } });
        await act(async () => fireEvent.keyDown(pen, { key: 'Escape' }));
        await act(async () => fireEvent.blur(pen));
        expect(screen.queryByRole('textbox')).toBeNull();

        await act(async () => fireEvent.doubleClick(screen.getByText('slower')));
        pen = screen.getByRole('textbox', { name: 'The remark' });
        await act(async () => fireEvent.blur(pen));
        expect(reword).not.toHaveBeenCalled();
    });

    it('plays a call alone when the pointer rests on its badge, and lets it go when it leaves', async () => {
        vi.useFakeTimers();
        try {
            heard.bring.mockClear();
            render(<Editor />);
            fireEvent.pointerEnter(badge('tempo-3'));
            act(() => vi.advanceTimersByTime(300));
            fireEvent.pointerLeave(badge('tempo-3'));
            act(() => vi.advanceTimersByTime(1000));
            // Passed over, not rested on: nothing.
            expect(heard.bring).not.toHaveBeenCalled();

            fireEvent.pointerEnter(badge('tempo-3'));
            act(() => vi.advanceTimersByTime(500));
            expect(heard.bring).toHaveBeenLastCalledWith('tempo-3');
            heard.brought = 'tempo-3';
            fireEvent.pointerLeave(badge('tempo-3'));
            act(() => vi.advanceTimersByTime(300));
            expect(heard.bring).toHaveBeenLastCalledWith(null);
        } finally {
            heard.brought = null;
            vi.useRealTimers();
        }
    });

    it('leaves out the remarks on the base text, and its loose calls, where they are not shown', async () => {
        const text: Call[] = [
            ...calls,
            { id: 'choice-1', name: 'MakeChoice', options: { from: 0, to: 1440 } },
            { id: 'choice-2', name: 'MakeChoice', options: { from: 1440, to: 2880 } },
            said('r-3', 'the second take is cleaner', ['choice-1']),
        ];
        render(<Editor provenance={text} />);
        expect(await screen.findByText('the second take is cleaner')).toBeTruthy();
        expect(document.querySelector('[data-badge="choice-2"]')).not.toBeNull();
        cleanup();

        render(<Editor provenance={text} showText={false} />);
        await screen.findByText('slower');
        expect(screen.queryByText('the second take is cleaner')).toBeNull();
        expect(document.querySelector('[data-badge="choice-2"]')).toBeNull();
        // A remark nothing has come of yet stays, on either side.
        expect(screen.getByText('pressing on')).toBeTruthy();
    });

    it('drags every call selected with the one dragged', async () => {
        render(<Editor />);
        await act(async () => fireEvent.click(box('r-1')));
        await drag(badge('tempo-1'), box('r-2'));
        // "slower" had nothing else to speak of, and is gone.
        expect(pointing()).toEqual({ 'r-2': ['tempo-1', 'tempo-2'] });
        expect(document.querySelector('[data-remark-box="r-1"]')).toBeNull();
    });

    it('makes a new remark of the calls dropped where one is made, with the words written there', async () => {
        say.mockClear();
        render(<Editor />);
        await drag(badge('tempo-3'), fresh());
        const words = screen.getByRole('textbox', { name: 'A new remark' });
        await act(async () => fireEvent.change(words, { target: { value: ' rushing ' } }));
        await act(async () => fireEvent.keyDown(words, { key: 'Enter' }));
        expect(say).toHaveBeenCalledExactlyOnceWith('rushing', ['tempo-3']);
        expect(screen.queryByRole('textbox')).toBeNull();
    });

    it('makes a new remark of the calls selected when the place for one is clicked, and none on Escape', async () => {
        say.mockClear();
        render(<Editor />);
        await act(async () => fireEvent.click(badge('tempo-1')));
        await act(async () => fireEvent.click(badge('tempo-3'), { shiftKey: true }));
        await act(async () => fireEvent.click(fresh()));
        expect(screen.getByText('of 2 calls')).toBeTruthy();
        const words = screen.getByRole('textbox', { name: 'A new remark' });
        await act(async () => fireEvent.change(words, { target: { value: 'held back' } }));
        await act(async () => fireEvent.keyDown(words, { key: 'Escape' }));
        expect(screen.queryByRole('textbox')).toBeNull();
        expect(say).not.toHaveBeenCalled();
        await act(async () => fireEvent.click(fresh()));
        await act(async () => fireEvent.keyDown(screen.getByRole('textbox', { name: 'A new remark' }), { key: 'Enter' }));
        expect(say).not.toHaveBeenCalled();
    });

    it('chooses the remark whose box is clicked, for Play to play, and none on a click on the board', async () => {
        choose.mockClear();
        render(<Editor />);
        await act(async () => fireEvent.click(box('r-1')));
        expect(choose).toHaveBeenLastCalledWith('r-1');
        expect(box('r-1').getAttribute('aria-current')).toBe('true');
        expect(box('r-2').getAttribute('aria-current')).toBeNull();
        await act(async () => fireEvent.click(board()));
        expect(choose).toHaveBeenLastCalledWith(null);
        expect(box('r-1').getAttribute('aria-current')).toBeNull();
    });

    it('lights the calls of the remark playing that are heard where the line is', async () => {
        heard.brought = 'r-1';
        heard.playing = true;
        try {
            render(<Editor />);
            const lit = () => [...document.querySelectorAll('[data-heard]')].map((each) => each.getAttribute('data-badge'));
            act(() => line.put(100));
            expect(lit()).toEqual(['tempo-1']);
            act(() => line.put(1500));
            expect(lit()).toEqual(['tempo-2']);
            // Not the calls of another remark, nor the loose ones.
            act(() => line.put(3000));
            expect(lit()).toEqual([]);
        } finally {
            heard.brought = null;
            heard.playing = false;
            line.put(0);
        }
    });
});
