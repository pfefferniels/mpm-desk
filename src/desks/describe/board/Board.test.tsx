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

/** The desk's playback, as far as the board reaches it. */
const heard = { bring: vi.fn<(id: string | null) => void>(), brought: null as string | null, playing: false, pending: false };

const reword = vi.fn<(id: string, text: string) => void>();

const Editor = () => {
    const [history, dispatch] = useReducer(workHistoryReducer, initialHistory({ ...EMPTY_WORK, provenance: calls }));
    const [active, setActive] = useState(new Set<string>());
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
                        onReword={reword}
                    />
                </CallSelectionProvider>
            </WorkDocumentProvider>
        </ZoomContext>
    );
};

const badge = (id: string) => document.querySelector<HTMLElement>(`[data-badge="${id}"]`)!;
const box = (id: string) => document.querySelector<HTMLElement>(`[data-remark-box="${id}"]`)!;
const board = () => document.querySelector<HTMLElement>('[data-board]')!;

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

    it('drags every call selected with the one dragged', async () => {
        render(<Editor />);
        await act(async () => fireEvent.click(box('r-1')));
        await drag(badge('tempo-1'), box('r-2'));
        expect(pointing()).toEqual({ 'r-1': [], 'r-2': ['tempo-1', 'tempo-2'] });
    });
});
