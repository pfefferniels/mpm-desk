import { describe, expect, it } from 'vitest';
import type { Call } from '../../../model/Work';
import { remarkCall, remarksOf } from '../document';
import type { Reach } from '../place';
import { BADGE_WIDTH, GUTTER, layOut } from './layout';

/**
 * The board laid out: boxes on the bars at a tenth of a pixel a tick, loose badges above them.
 */

const tempo = (id: string): Call => ({ id, name: 'InsertTempo', options: {} });
const said = (id: string, pointsTo: string[]): Call => {
    const call = remarkCall(id, id, null, '2026-12-07T00:00:00.000Z');
    return { ...call, options: { ...call.options, pointsTo } };
};

const ground = { onsets: [0, 720, 1440, 2160, 2880], end: 5760 };
const x = (tick: number) => GUTTER + tick * 0.1;
const reaches = new Map<string, Reach>([
    ['t1', { from: 0, to: 1440 }],
    ['t2', { from: 720, to: 2160 }],
    ['t3', { from: 2880, to: null }],
    ['t4', { from: 2880, to: 4320 }],
    ['t5', null],
]);

const lay = (calls: Call[]) => layOut({ remarks: remarksOf(calls), calls, reaches, ground, x });

describe('the board', () => {
    it('puts each loose call where it begins, in a second row where two would meet', () => {
        const { loose } = lay([tempo('t1'), tempo('t3'), tempo('t4')]);
        expect(loose.map(({ id, x: left }) => [id, left])).toEqual([
            ['t1', x(0)],
            ['t3', x(2880)],
            ['t4', x(2880)],
        ]);
        expect(loose[2].y).toBeGreaterThan(loose[1].y);
    });

    it('leaves out a loose call that names no place, but not one a remark speaks of', () => {
        expect(lay([tempo('t5')]).loose).toEqual([]);
        const { boxes } = lay([tempo('t5'), tempo('t1'), said('r1', ['t1', 't5'])]);
        expect(boxes[0].badges.map((badge) => badge.id)).toEqual(['t1', 't5']);
    });

    it('draws a remark as a box over the stretch its calls act on, under the loose calls', () => {
        const { boxes, looseHeight } = lay([tempo('t1'), tempo('t2'), tempo('t4'), said('r1', ['t2', 't1'])]);
        const [box] = boxes;
        expect(box.x).toBe(x(0));
        expect(box.span).toEqual({ x0: 0, x1: 216 });
        expect(box.width).toBeGreaterThanOrEqual(2 * BADGE_WIDTH);
        expect(box.y).toBeGreaterThan(looseHeight);
        // Its calls in the order they act.
        expect(box.badges.map((badge) => badge.id)).toEqual(['t1', 't2']);
    });

    it('stacks boxes that would overlap, and lets apart ones share a row', () => {
        const calls = [tempo('t1'), tempo('t2'), tempo('t4'), said('r1', ['t1']), said('r2', ['t2']), said('r3', ['t4'])];
        const [r1, r2, r3] = ['r1', 'r2', 'r3'].map((id) => lay(calls).boxes.find((box) => box.id === id)!);
        expect(r2.y).toBeGreaterThanOrEqual(r1.y + r1.height);
        expect(r3.y).toBe(r1.y);
    });

    it('puts a remark on the whole piece in the gutter, left of the bars', () => {
        const piece = remarkCall('r1', 'warm', { kind: 'piece', from: 0, to: 0, notes: [] }, '2026-12-07T00:00:00.000Z');
        const [box] = lay([piece]).boxes;
        expect(box.span).toBeNull();
        expect(box.x + box.width).toBeLessThanOrEqual(GUTTER);
    });
});
