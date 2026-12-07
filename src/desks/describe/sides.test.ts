import { describe, expect, it } from 'vitest';
import { passes, sidesOf } from './sides';

const names = new Map([
    ['choice', 'MakeChoice'],
    ['pedal-line', 'CorrectPedal'],
    ['tempo', 'InsertTempo'],
]);
const nameOf = (id: string) => names.get(id);

const remark = (steps: { name: string; options?: Record<string, unknown> }[], pointsTo: string[] = []) => ({
    steps: steps.map(({ name, options = {} }) => ({ name, options })),
    pointsTo,
});

describe('the side of the work a remark is on', () => {
    it('is the base text where its steps correct the recording', () => {
        expect([...sidesOf(remark([{ name: 'Modify' }]), nameOf)]).toEqual(['text']);
    });

    it('is the interpretation where its steps fit or write instructions', () => {
        expect([...sidesOf(remark([{ name: 'FitTempo' }, { name: 'InsertArticulation' }]), nameOf)]).toEqual(['interpretation']);
    });

    it('reads a repeated step by the call it repeats', () => {
        const repeated = { name: 'Repeat', options: { from: 0, to: 2880, step: 720, call: { name: 'Modify', options: {} } } };
        expect([...sidesOf(remark([repeated]), nameOf)]).toEqual(['text']);
    });

    it('reads the calls made by hand it points to, a reading taken and a pedal corrected alike', () => {
        expect([...sidesOf(remark([], ['choice', 'pedal-line']), nameOf)]).toEqual(['text']);
        expect([...sidesOf(remark([], ['tempo']), nameOf)]).toEqual(['interpretation']);
    });

    it('is on both where it came to calls of both', () => {
        expect(sidesOf(remark([{ name: 'Modify' }], ['tempo']), nameOf)).toEqual(new Set(['text', 'interpretation']));
    });

    it('is on neither while nothing has come of it, nor of a call the document no longer holds', () => {
        expect(sidesOf(remark([]), nameOf).size).toBe(0);
        expect(sidesOf(remark([], ['gone']), nameOf).size).toBe(0);
    });
});

describe('a remark under a filter', () => {
    it('is shown where it is on the side asked for, or under all', () => {
        expect(passes('text', new Set(['text']))).toBe(true);
        expect(passes('interpretation', new Set(['text']))).toBe(false);
        expect(passes('interpretation', new Set(['text', 'interpretation']))).toBe(true);
        expect(passes('all', new Set(['text']))).toBe(true);
    });

    it('is shown under any while it is on neither side', () => {
        expect(passes('text', new Set())).toBe(true);
        expect(passes('interpretation', new Set())).toBe(true);
    });
});
