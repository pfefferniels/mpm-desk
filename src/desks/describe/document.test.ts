import { describe, expect, it } from 'vitest';
import type { DescribedPlace } from '../../fitting/transformers/description/Describe';
import type { Call } from '../../model/Work';
import { edited, merged, pointed, released, remarkCall, remarksOf, retold, saidOf } from './document';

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
        expect(remarks.map((remark) => remark.id)).toEqual(['r1', 'r2', 'r3']);
        expect(remarks[2]).toMatchObject({ pointsTo: ['t1', 't3'], about: null });
        expect(edit.add.at(-1)?.options).not.toHaveProperty('about');
        expect(remarks[0].pointsTo).toEqual([]);
        // The calls made by hand are not touched.
        expect(edit.remove).not.toContain('t1');
    });
});

describe('pointing a remark to calls', () => {
    it('adds calls, takes them from another remark, and writes no place', () => {
        const remarks = after(pointed(document, 'r1', { add: ['t2'] }));
        expect(remarks[0]).toMatchObject({ pointsTo: ['t1', 't2'], about: null });
        expect(remarks[1].pointsTo).toEqual([]);
        expect(remarks.map((remark) => remark.id)).toEqual(['r1', 'r2']);
    });

    it('takes calls out, and no other remark is changed', () => {
        const remarks = after(pointed(document, 'r1', { take: ['t1'] }));
        expect(remarks[0].pointsTo).toEqual([]);
        expect(remarks[1].pointsTo).toEqual(['t2']);
    });

    it('lets calls go from whichever remarks pointed to them, and leaves the calls standing', () => {
        const edit = released(document, ['t1', 't2', 't3']);
        expect(after(edit).map((remark) => remark.pointsTo)).toEqual([[], []]);
        expect(edit.remove).not.toContain('t1');
    });
});

describe('rewording and merging', () => {
    it('rewords a remark and changes nothing else', () => {
        expect(after(retold(document, 'r1', 'much slower'))[0]).toMatchObject({ text: 'much slower', pointsTo: ['t1'], date: '2026-12-07T00:00:00.000Z' });
    });

    it('merges two remarks into the earlier, with the words and the calls of both, and still no place', () => {
        const done = merged(document, 'r2', 'r1');
        expect(done?.into).toBe('r1');
        const remarks = after(done!.edit);
        expect(remarks).toHaveLength(1);
        expect(remarks[0]).toMatchObject({ id: 'r1', text: 'slower; held back', about: null, pointsTo: ['t1', 't2'] });
    });

    it('keeps where a remark was drawn, and covers both where both were', () => {
        const notes: DescribedPlace = { kind: 'notes', from: 720, to: 1440, notes: ['n'] };
        const drawn = [...document, said('r3', 'sings', [], notes), said('r4', 'and on', [], span(2160, 2880))];

        const one = merged(drawn, 'r1', 'r3');
        expect(remarksOf(edited(drawn, one!.edit)).find((remark) => remark.id === 'r1')).toMatchObject({ about: notes, pointsTo: ['t1'] });

        const both = merged(drawn, 'r3', 'r4');
        expect(remarksOf(edited(drawn, both!.edit)).find((remark) => remark.id === 'r3')?.about).toEqual(span(720, 2880));
    });

    it('merges nothing the expert made calls of', () => {
        const answered = document.map((call) =>
            call.id === 'r1' ? { ...call, options: { ...call.options, steps: [{ name: 'FitTempo', options: {} }] } } : call,
        );
        expect(merged(answered, 'r1', 'r2')).toBeNull();
        expect(merged(document, 'r1', 'r1')).toBeNull();
    });
});
