import { describe, expect, it } from 'vitest';
import type { DescribedPlace } from '../../fitting/transformers/description/Describe';
import type { Call } from '../../model/Work';
import { edited, pointed, released, remarkCall, remarksOf, saidOf } from './document';

/**
 * Remarks made by hand from any desk: they point to calls made by hand, own none, and hold no
 * place, being where those calls are.
 */

const span = (from: number, to: number): DescribedPlace => ({ kind: 'span', from, to, notes: [] });

const tempo = (id: string): Call => ({ id, name: 'InsertTempo', options: { date: 0 } });
const said = (id: string, text: string, pointsTo: string[] = [], about: DescribedPlace | null = null): Call => {
    const call = remarkCall(id, text, about, '2026-12-07T00:00:00.000Z');
    return pointsTo.length > 0 ? { ...call, options: { ...call.options, pointsTo } } : call;
};

const document: Call[] = [tempo('t1'), tempo('t2'), tempo('t3'), said('r1', 'slower', ['t1']), said('r2', 'held back', ['t2'])];

const after = (edit: { remove: string[]; add: Call[] }) => remarksOf(edited(document, edit));

describe('a remark said of calls made by hand', () => {
    it('stands after the others, pointing to them, and takes them from whatever pointed to them', () => {
        const edit = saidOf(document, said('r3', 'a breath'), ['t1', 't3']);
        const remarks = after(edit);
        // r1 had nothing but t1 to speak of, and goes with it.
        expect(remarks.map((remark) => remark.id)).toEqual(['r2', 'r3']);
        expect(remarks[1]).toMatchObject({ pointsTo: ['t1', 't3'], about: null });
        expect(edit.add.at(-1)?.options).not.toHaveProperty('about');
        // The calls made by hand are not touched.
        expect(edit.remove).not.toContain('t1');
    });
});

describe('pointing a remark to calls', () => {
    it('adds calls, takes them from another remark, and writes no place', () => {
        const remarks = after(pointed(document, 'r1', ['t2']));
        expect(remarks).toHaveLength(1);
        expect(remarks[0]).toMatchObject({ id: 'r1', pointsTo: ['t1', 't2'], about: null });
    });

    it('keeps a remark that gave up some of its calls, with the rest', () => {
        const more = [...document.slice(0, 3), said('r1', 'slower', ['t1', 't3']), document[4]];
        expect(after(pointed(more, 'r2', ['t1'])).map((remark) => [remark.id, remark.pointsTo])).toEqual([
            ['r1', ['t3']],
            ['r2', ['t2', 't1']],
        ]);
    });
});

describe('letting calls go', () => {
    it('takes them from whichever remarks pointed to them, and leaves the calls standing', () => {
        const more = [...document.slice(0, 3), said('r1', 'slower', ['t1', 't3']), document[4]];
        const edit = released(more, ['t1']);
        expect(after(edit).map((remark) => [remark.id, remark.pointsTo])).toEqual([
            ['r1', ['t3']],
            ['r2', ['t2']],
        ]);
        expect(edit.remove).not.toContain('t1');
    });

    it('takes out a remark said of them and nothing else, with its last call', () => {
        expect(after(released(document, ['t1', 't2']))).toEqual([]);
    });

    it('keeps a remark drawn on the roll, or one the expert made calls of, with none left', () => {
        const drawn = said('r1', 'slower', ['t1'], span(0, 720));
        const answered = said('r2', 'held back', ['t2']);
        const stepped = { ...answered, options: { ...answered.options, steps: [{ name: 'FitTempo', options: {} }] } };
        const remarks = remarksOf(edited([...document.slice(0, 3), drawn, stepped], released([...document.slice(0, 3), drawn, stepped], ['t1', 't2'])));
        expect(remarks.map((remark) => [remark.id, remark.pointsTo])).toEqual([
            ['r1', []],
            ['r2', []],
        ]);
    });
});
