import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { Alignment, type AlignedNote } from '../../fitting/alignment';
import { useEventSelection } from './useEventSelection';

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

const msm = () => new Alignment([note('a', 0), note('b', 720), note('c', 1440)]);

const plain = { metaKey: false, shiftKey: false };
const meta = { metaKey: true, shiftKey: false };
const shift = { metaKey: false, shiftKey: true };

const setup = () => renderHook(() => useEventSelection(msm(), 'global'));

describe('a plain click', () => {
    it('selects the one event, as a list of ids', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });

        expect(result.current.selection).toEqual({ noteIDs: ['a'] });
        expect([...result.current.selected]).toEqual(['a']);
    });

    it('leaves a selection it lands inside alone, so the group can be dragged by any member', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, meta); });
        const held = result.current.selection;

        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, plain); });

        expect(result.current.selection).toBe(held);
    });

    it('leaves a stretch alone when it lands inside that', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['c'], date: 1440 }, shift); });

        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, plain); });

        expect(result.current.selection).toEqual({ from: 0, to: 1440 });
    });

    it('replaces a selection it lands outside', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['c'], date: 1440 }, plain); });

        expect(result.current.selection).toEqual({ noteIDs: ['c'] });
    });
});

describe('a cmd click', () => {
    it('adds to the list', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, meta); });

        expect(result.current.selection).toEqual({ noteIDs: ['a', 'b'] });
    });

    it('takes an already-listed event back out', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, meta); });
        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, meta); });

        expect(result.current.selection).toEqual({ noteIDs: ['b'] });
    });

    it('builds a new array rather than pushing into the old one', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
        const first = result.current.selection;
        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, meta); });

        expect(result.current.selection).not.toBe(first);
        expect(first).toEqual({ noteIDs: ['a'] });
    });
});

describe('a shift click', () => {
    it('turns a list of notes into the stretch that spans them', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['c'], date: 1440 }, shift); });

        expect(result.current.selection).toEqual({ from: 720, to: 1440 });
        expect([...result.current.selected].sort()).toEqual(['b', 'c']);
    });

    it('reaches backwards as readily as forwards', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['c'], date: 1440 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, shift); });

        expect(result.current.selection).toEqual({ from: 0, to: 1440 });
        expect(result.current.selected.size).toBe(3);
    });

    it('extends a stretch that is already open', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, shift); });
        act(() => { result.current.select({ kind: 'note', ids: ['c'], date: 1440 }, shift); });

        expect(result.current.selection).toEqual({ from: 0, to: 1440 });
    });

    it('extends an open stretch backwards as readily', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['b'], date: 720 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['c'], date: 1440 }, shift); });
        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, shift); });

        expect(result.current.selection).toEqual({ from: 0, to: 1440 });
        expect(result.current.selected.size).toBe(3);
    });
});

describe('pedals', () => {
    it('form a list of their own, never a stretch', () => {
        // A recorded pedal has no place on the score, so no `from`/`to`.
        const { result } = setup();

        act(() => { result.current.select({ kind: 'pedal', id: 'p1' }, plain); });
        act(() => { result.current.select({ kind: 'pedal', id: 'p2' }, shift); });

        expect(result.current.selection).toEqual({ pedalIDs: ['p1', 'p2'] });
    });

    it('replace a note selection rather than mixing with it', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
        act(() => { result.current.select({ kind: 'pedal', id: 'p1' }, meta); });

        expect(result.current.selection).toEqual({ pedalIDs: ['p1'] });
    });

    it('are replaced by a note selection in turn', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'pedal', id: 'p1' }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, meta); });

        expect(result.current.selection).toEqual({ noteIDs: ['a'] });
    });
});

it('clears', () => {
    const { result } = setup();

    act(() => { result.current.select({ kind: 'note', ids: ['a'], date: 0 }, plain); });
    act(() => { result.current.clear(); });

    expect(result.current.selection).toBeUndefined();
    expect(result.current.selected.size).toBe(0);
});

describe('a mark that stands for several notes', () => {
    // A dot on the velocity plot stands for every note of a chord struck at its velocity.
    it('selects every one of them', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a', 'b'], date: 0 }, plain); });

        expect(result.current.selection).toEqual({ noteIDs: ['a', 'b'] });
    });

    it('is added whole by a ⌘-press, and taken back whole by another', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['c'], date: 1440 }, plain); });
        act(() => { result.current.select({ kind: 'note', ids: ['a', 'b'], date: 0 }, meta); });
        expect(result.current.selection).toEqual({ noteIDs: ['c', 'a', 'b'] });

        act(() => { result.current.select({ kind: 'note', ids: ['a', 'b'], date: 0 }, meta); });
        expect(result.current.selection).toEqual({ noteIDs: ['c'] });
    });

    it('keeps a selection that already holds all of them, so the group can be dragged by it', () => {
        const { result } = setup();

        act(() => { result.current.select({ kind: 'note', ids: ['a', 'b', 'c'], date: 0 }, plain); });
        const held = result.current.selection;
        act(() => { result.current.select({ kind: 'note', ids: ['a', 'b'], date: 0 }, plain); });

        expect(result.current.selection).toBe(held);
    });
});
