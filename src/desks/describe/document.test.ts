import { describe, expect, it } from 'vitest';
import type { DescribedPlace } from '../../fitting/transformers/description/Describe';
import type { Call } from '../../model/Work';
import { edited, merged, placed, pointed, remarkCall, remarksOf, retold, saidOf } from './document';

/** Remarks made by hand from any desk: they point to calls made by hand and own none. */

const span = (from: number, to: number): DescribedPlace => ({ kind: 'span', from, to, notes: [] });

const tempo = (id: string): Call => ({ id, name: 'InsertTempo', options: { date: 0 } });
const said = (id: string, text: string, about: DescribedPlace, pointsTo: string[] = []): Call => {
    const call = remarkCall(id, text, about, '2026-12-07T00:00:00.000Z');
    return pointsTo.length > 0 ? { ...call, options: { ...call.options, pointsTo } } : call;
};

const document: Call[] = [
    tempo('t1'),
    tempo('t2'),
    tempo('t3'),
    said('r1', 'slower', span(0, 720), ['t1']),
    said('r2', 'held back', span(720, 1440), ['t2']),
];

const after = (edit: { remove: string[]; add: Call[] }) => remarksOf(edited(document, edit));

describe('a remark said of calls made by hand', () => {
    it('stands after the others, pointing to them, and takes them from whatever pointed to them', () => {
        const edit = saidOf(document, said('r3', 'a breath', span(0, 1440)), ['t1', 't3']);
        const remarks = after(edit);
        expect(remarks.map((remark) => remark.id)).toEqual(['r1', 'r2', 'r3']);
        expect(remarks[2].pointsTo).toEqual(['t1', 't3']);
        expect(remarks[0].pointsTo).toEqual([]);
        // The calls made by hand are not touched.
        expect(edit.remove).not.toContain('t1');
    });
});

describe('pointing a remark to calls', () => {
    it('adds calls, takes them from another remark, and moves the place where it is given', () => {
        const remarks = after(pointed(document, 'r1', { add: ['t2'], about: span(0, 1440) }));
        expect(remarks[0]).toMatchObject({ pointsTo: ['t1', 't2'], about: span(0, 1440) });
        expect(remarks[1].pointsTo).toEqual([]);
        expect(remarks.map((remark) => remark.id)).toEqual(['r1', 'r2']);
    });

    it('takes calls out, and no other remark is changed', () => {
        const remarks = after(pointed(document, 'r1', { take: ['t1'] }));
        expect(remarks[0].pointsTo).toEqual([]);
        expect(remarks[1].pointsTo).toEqual(['t2']);
    });
});

describe('moving, rewording and merging', () => {
    it('moves a remark and keeps what it points to', () => {
        expect(after(placed(document, 'r2', span(360, 2160)))[1]).toMatchObject({ about: span(360, 2160), pointsTo: ['t2'] });
    });

    it('rewords a remark and changes nothing else', () => {
        expect(after(retold(document, 'r1', 'much slower'))[0]).toMatchObject({ text: 'much slower', pointsTo: ['t1'], date: '2026-12-07T00:00:00.000Z' });
    });

    it('merges two remarks into the earlier, over both places, with the words and the calls of both', () => {
        const done = merged(document, 'r2', 'r1');
        expect(done?.into).toBe('r1');
        const remarks = after(done!.edit);
        expect(remarks).toHaveLength(1);
        expect(remarks[0]).toMatchObject({ id: 'r1', text: 'slower; held back', about: span(0, 1440), pointsTo: ['t1', 't2'] });
    });

    it('merges nothing the expert made calls of', () => {
        const answered = document.map((call) =>
            call.id === 'r1' ? { ...call, options: { ...call.options, steps: [{ name: 'FitTempo', options: {} }] } } : call,
        );
        expect(merged(answered, 'r1', 'r2')).toBeNull();
        expect(merged(document, 'r1', 'r1')).toBeNull();
    });
});
