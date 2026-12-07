import { describe, expect, it } from 'vitest';
import type { Call } from '../../../model/Work';
import type { Remark } from '../document';
import { desksOf, effectsOf, gestureOf, near, nextOnset, placeOfCalls, rowsOf, sideOfDesk, type Reach } from './remarking';

const ground = { onsets: [0, 720, 1440, 2160, 3600], end: 4320 };

const remark = (id: string, from: number, to: number, pointsTo: string[] = [], kind: Remark['about']['kind'] = 'span'): Remark => ({
    id,
    text: id,
    about: { kind, from, to, notes: [] },
    model: null,
    date: null,
    steps: [],
    calls: [],
    pointsTo,
});

describe('the place of a selection', () => {
    const reaches = new Map<string, Reach>([
        ['tempo', { from: 720, to: null }],
        ['curve', { from: 1440, to: 3600 }],
        ['style', null],
    ]);

    it('runs from the first call to the last, a call at a date reaching to the next onset', () => {
        expect(placeOfCalls(['tempo'], reaches, ground)).toEqual({ kind: 'span', from: 720, to: 1440, notes: [] });
        expect(placeOfCalls(['tempo', 'curve'], reaches, ground)).toEqual({ kind: 'span', from: 720, to: 3600, notes: [] });
    });

    it('is the whole piece where no call names a place', () => {
        expect(placeOfCalls(['style'], reaches, ground).kind).toBe('piece');
        expect(placeOfCalls([], reaches, ground).kind).toBe('piece');
    });

    it('ends at the end of the piece after the last onset', () => {
        expect(nextOnset(ground, 3600)).toBe(4320);
        expect(nextOnset(ground, 100)).toBe(720);
    });
});

describe('the remarks near a place', () => {
    const place = { kind: 'span' as const, from: 720, to: 1440, notes: [] };

    it('puts the one that points to a selected call first, then what holds the place, then what overlaps it', () => {
        const remarks = [
            remark('overlaps', 1000, 3000),
            remark('holds', 0, 2160),
            remark('far', 3600, 4320),
            remark('shares', 3600, 4320, ['tempo']),
        ];
        expect(near(remarks, place, new Set(['tempo'])).map((each) => each.id)).toEqual(['shares', 'holds', 'overlaps']);
    });

    it('offers a remark on the whole piece only for the whole piece', () => {
        const remarks = [remark('piece', 0, 0, [], 'piece')];
        expect(near(remarks, place, new Set())).toEqual([]);
        expect(near(remarks, { ...place, kind: 'piece' }, new Set()).map((each) => each.id)).toEqual(['piece']);
    });
});

describe('what adding calls to a remark does besides', () => {
    const reaches = new Map<string, Reach>([
        ['a', { from: 720, to: 1440 }],
        ['b', { from: 2160, to: 3600 }],
    ]);
    const target = remark('target', 720, 1440, ['a']);
    const other = remark('other', 2160, 3600, ['b']);

    it('takes a call from the remark that pointed to it, and widens the passage to hold it', () => {
        const effects = effectsOf([target, other], target, ['a', 'b'], reaches, ground);
        expect(effects.fresh).toEqual(['b']);
        expect([...effects.moved]).toEqual([['other', ['b']]]);
        expect(effects.grown).toMatchObject({ from: 720, to: 3600 });
    });

    it('adds what is new, takes out part of what it has, and does nothing with exactly what it has', () => {
        const both = remark('both', 720, 3600, ['a', 'b']);
        expect(gestureOf([both], both, ['a', 'b'], reaches, ground)).toBeNull();
        expect(gestureOf([both], both, ['a'], reaches, ground)).toEqual({ kind: 'take', ids: ['a'] });
        expect(gestureOf([target], target, ['b'], reaches, ground)?.kind).toBe('add');
        expect(gestureOf([target], target, [], reaches, ground)).toBeNull();
    });
});

describe('the rows of the lane', () => {
    it('puts a remark on the first row it clears', () => {
        const rows = rowsOf([
            { id: 'a', x0: 0, x1: 100 },
            { id: 'b', x0: 50, x1: 120 },
            { id: 'c', x0: 110, x1: 200 },
            { id: 'd', x0: 125, x1: 130 },
        ]);
        expect(Object.fromEntries(rows)).toEqual({ a: 0, b: 1, c: 0, d: 1 });
    });
});

describe('the desks a remark points into', () => {
    it('names the desk of each call it points to', () => {
        const calls: Call[] = [
            { id: 't', name: 'InsertTempo', options: {} },
            { id: 'p', name: 'InsertPedal', options: {} },
            { id: 'r', name: 'Describe', options: { text: 'x', about: { kind: 'piece', from: 0, to: 0, notes: [] }, pointsTo: ['t', 'p'] } },
        ];
        expect(desksOf(calls, 'r').size).toBe(2);
        expect(desksOf(calls, null).size).toBe(0);
    });
});

describe('the side of the work a desk is on', () => {
    it('is the base text over Base Text and the corrections desk, and the interpretation over the rest', () => {
        expect(sideOfDesk('Base Text')).toBe('text');
        expect(sideOfDesk('corrections')).toBe('text');
        expect(sideOfDesk('tempo')).toBe('interpretation');
        expect(sideOfDesk('Temporal Spread')).toBe('interpretation');
    });
});
