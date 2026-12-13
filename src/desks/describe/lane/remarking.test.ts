import { describe, expect, it } from 'vitest';
import type { Call } from '../../../model/Work';
import type { DescribedPlace } from '../../../fitting/transformers/description/Describe';
import type { Remark } from '../document';
import { placesOf, type Reach } from '../place';
import { desksOf, effectsOf, gestureOf, near, rowsOf, sideOfDesk } from './remarking';

const ground = { onsets: [0, 720, 1440, 2160, 3600], end: 4320 };

/** A remark said of calls: it holds no place, and is where they are. */
const remark = (id: string, pointsTo: string[] = [], about: DescribedPlace | null = null): Remark => ({
    id,
    text: id,
    about,
    at: null,
    model: null,
    date: null,
    steps: [],
    calls: [],
    pointsTo,
});

describe('the remarks near a place', () => {
    const place = { kind: 'span' as const, from: 720, to: 1440, notes: [] };
    const reaches = new Map<string, Reach>([
        ['1000-3000', { from: 1000, to: 3000 }],
        ['0-2160', { from: 0, to: 2160 }],
        ['3600-4320', { from: 3600, to: 4320 }],
        ['tempo', { from: 3600, to: null }],
    ]);

    it('puts the one that points to a selected call first, then what holds the place, then what overlaps it', () => {
        const remarks = [
            remark('overlaps', ['1000-3000']),
            remark('holds', ['0-2160']),
            remark('far', ['3600-4320']),
            remark('shares', ['tempo']),
        ];
        const places = placesOf(remarks, reaches, ground);
        expect(near(remarks, places, place, new Set(['tempo'])).map((each) => each.id)).toEqual(['shares', 'holds', 'overlaps']);
    });

    it('offers a remark on the whole piece only for the whole piece', () => {
        const remarks = [remark('piece')];
        const places = placesOf(remarks, reaches, ground);
        expect(near(remarks, places, place, new Set())).toEqual([]);
        expect(near(remarks, places, { ...place, kind: 'piece' }, new Set()).map((each) => each.id)).toEqual(['piece']);
    });
});

describe('what adding calls to a remark does besides', () => {
    const reaches = new Map<string, Reach>([
        ['a', { from: 720, to: 1440 }],
        ['b', { from: 2160, to: 3600 }],
        ['c', { from: 1440, to: 2160 }],
    ]);
    const target = remark('target', ['a']);
    const other = remark('other', ['b']);

    it('takes a call from the remark that pointed to it, and says where the remark now is', () => {
        const effects = effectsOf([target, other], target, ['a', 'b'], reaches, ground);
        expect(effects.fresh).toEqual(['b']);
        expect([...effects.moved]).toEqual([['other', ['b']]]);
        expect(effects.now).toMatchObject({ from: 720, to: 3600 });
    });

    it('says nothing of the place of a remark that was on none, nor of one that stays where it is', () => {
        expect(effectsOf([target], remark('new'), ['a'], reaches, ground).now).toBeNull();
        const wide = remark('wide', ['a', 'b']);
        expect(effectsOf([wide], wide, ['c'], reaches, ground).now).toBeNull();
    });

    it('moves a remark drawn on the describe desk to the calls it now points to', () => {
        const drawn = remark('drawn', [], { kind: 'notes', from: 0, to: 720, notes: ['n'] });
        expect(effectsOf([drawn], drawn, ['b'], reaches, ground).now).toEqual({ kind: 'span', from: 2160, to: 3600, notes: [] });
    });

    it('adds what is new, takes out part of what it has, and does nothing with exactly what it has', () => {
        const both = remark('both', ['a', 'b']);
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
