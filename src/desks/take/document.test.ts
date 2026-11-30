import { describe, expect, it } from 'vitest';
import type { Call } from '../../model/Work';
import { removed, soundsNamed, standingIn, standingOf, takesOf, written, type HeldTake } from './document';

const call = (id: string, name: string, options: Record<string, unknown>): Call => ({ id, name, options });

const take = (id: string, calls: string[] = [], more: Partial<HeldTake> = {}): HeldTake => ({
    id,
    section: { firstBar: 1, lastBar: 4, from: 0, to: 12240 },
    start: -1.5,
    taps: [1.2, 2.1],
    pulse: 720,
    sound: `${id}.wav`,
    smoothing: 0.6,
    prominence: 2,
    between: 1,
    tapLead: null,
    date: '2026-11-30T10:00:00.000Z',
    calls,
    ...more,
});

/** A take as the document holds it, and the calls it was read as. */
const document = (): Call[] => [
    call('choice', 'MakeChoice', { prefer: 'a' }),
    call('hand-tempo', 'InsertTempo', { from: 720, to: 3600, bpm: 60, beatLength: 0.25, scope: 'global' }),
    call('hand-across', 'InsertDynamics', { from: 10000, to: 20000, guides: new Map(), scope: 'global' }),
    call('hand-later', 'InsertRubato', { date: 14400, length: 720, scope: 'global' }),
    call('hand-spread', 'InsertTemporalSpread', { date: 4320, placement: 'estimate', noteOffShiftTolerance: 500, scope: 'global' }),
    call('remark', 'Describe', { text: 'pressing on', calls: ['remark.0'] }),
    call('remark.0', 'InsertTempo', { from: 0, to: 2880, bpm: 70, beatLength: 0.25, scope: 'global' }),
    call('t-1', 'Take', { ...take('t-1', ['t-1.0', 't-1.1']), id: undefined }),
    call('t-1.0', 'InsertTempo', { from: 0, to: 12240, bpm: 64, beatLength: 0.25, scope: 'global' }),
    call('t-1.1', 'InsertRubato', { date: 720, length: 720, scope: 'global' }),
];

describe('the takes of a document', () => {
    it('are its Take calls, read whatever a file left out', () => {
        const calls = [...document(), call('t-2', 'Take', { section: { firstBar: 5 }, calls: ['gone', 3] })];
        const [first, second] = takesOf(calls);
        expect(first).toMatchObject({ id: 't-1', sound: 't-1.wav', calls: ['t-1.0', 't-1.1'], section: { to: 12240 } });
        expect(second).toMatchObject({
            id: 't-2',
            section: { firstBar: 5, lastBar: 1, from: 0, to: 0 },
            pulse: 720,
            sound: '',
            tapLead: null,
            calls: ['gone'],
        });
    });

    it('name their voices, and the calls of theirs that still stand', () => {
        const calls = document();
        expect([...soundsNamed(calls)]).toEqual(['t-1.wav']);
        expect(standingOf(calls.filter((c) => c.id !== 't-1.1'), takesOf(calls)[0]!).map((c) => c.id)).toEqual(['t-1.0']);
    });
});

describe('what stands where a take is written', () => {
    it('is the calls of the five desks inside the bars, and apart those reaching in from outside', () => {
        const { within, across } = standingIn(document(), { firstBar: 1, lastBar: 4, from: 0, to: 12240 });
        expect(within.map((c) => c.id)).toEqual(['hand-tempo', 'hand-spread', 't-1.0', 't-1.1']);
        expect(across.map((c) => c.id)).toEqual(['hand-across']);
    });

    it("leaves out the take's own calls, and a remark's, which the describe desk resolves anew", () => {
        const { within } = standingIn(document(), { firstBar: 1, lastBar: 4, from: 0, to: 12240 }, 't-1');
        expect(within.map((c) => c.id)).toEqual(['hand-tempo', 'hand-spread']);
    });
});

describe('writing a take', () => {
    const read = [
        call('t-2.0', 'InsertTempo', { from: 0, to: 12240, bpm: 66, beatLength: 0.25, scope: 'global' }),
        call('t-2.1', 'InsertDynamics', { from: 0, to: 12240, guides: new Map([[2160, 30]]), scope: 'global' }),
    ];

    it('puts a new one at the end, with its calls after it, and what it replaces out', () => {
        const edit = written(document(), take('t-2'), read, ['hand-tempo']);
        expect(edit.remove).toEqual(['hand-tempo']);
        expect(edit.add.map((c) => c.id)).toEqual(['t-2', 't-2.0', 't-2.1']);
        expect(edit.add[0]).toMatchObject({ name: 'Take', options: { calls: ['t-2.0', 't-2.1'], sound: 't-2.wav' } });
        expect(edit.add[0]!.options).not.toHaveProperty('id');
    });

    it('writes one the document holds in place of what it was read as before', () => {
        const edit = written(document(), take('t-1'), read.map((c, k) => ({ ...c, id: `t-1.${String(k)}` })));
        expect(edit.remove).toEqual(['t-1', 't-1.0', 't-1.1']);
        expect(edit.add.map((c) => c.id)).toEqual(['t-1', 't-1.0', 't-1.1']);
    });

    it('takes one out with every call it was read as', () => {
        expect(removed(document(), 't-1')).toEqual({ remove: ['t-1', 't-1.0', 't-1.1'], add: [] });
        expect(removed(document(), 'hand-tempo')).toEqual({ remove: [], add: [] });
    });
});
