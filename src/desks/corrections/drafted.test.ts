/**
 * The recording as a correction not yet fitted leaves it: what the corrections desk plays as the
 * draft, and as corrected while a call it sent is on its way.
 */
import { describe, expect, it } from 'vitest';
import type { AlignedNote, AlignedPedal } from '../../fitting/alignment';
import { drafted } from './drafted';

const note = (id: string, ms: number, velocity: number) =>
    ({
        'xml:id': id,
        date: 0,
        'midi.pitch': 60,
        velocity,
        'milliseconds.date': ms,
        'milliseconds.date.end': ms + 400,
    }) as AlignedNote;

const press = (id: string, ms: number, length: number) =>
    ({ 'xml:id': id, type: 'sustain', 'milliseconds.date': ms, 'milliseconds.date.end': ms + length }) as AlignedPedal;

const events = { notes: [note('a', 0, 50), note('b', 500, 60)], pedals: [press('p', 100, 900)] };

describe('a correction before the fit has it', () => {
    it('shifts the velocity of the notes it reaches, never below silence, and leaves the rest as they are', () => {
        const after = drafted(events, [{ shift: { aspect: 'velocity', change: -55 }, ids: new Set(['a', 'p']) }]);
        expect(after.notes.map((n) => n.velocity)).toEqual([0, 60]);
        expect(after.notes[1]).toBe(events.notes[1]);
        expect(after.pedals).toBe(events.pedals);
        expect(events.notes[0].velocity).toBe(50);
    });

    it('moves an onset with its release, and a release on its own', () => {
        const moved = drafted(events, [{ shift: { aspect: 'onset', change: 30 }, ids: new Set(['b', 'p']) }]);
        expect(moved.notes[1]).toMatchObject({ 'milliseconds.date': 530, 'milliseconds.date.end': 930 });
        expect(moved.pedals[0]).toMatchObject({ 'milliseconds.date': 130, 'milliseconds.date.end': 1030 });

        const held = drafted(events, [{ shift: { aspect: 'duration', change: -500 }, ids: new Set(['b']) }]);
        expect(held.notes[1]).toMatchObject({ 'milliseconds.date': 500, 'milliseconds.date.end': 500 });
    });

    it('applies the sent correction, then the draft over it', () => {
        const after = drafted(events, [
            { shift: { aspect: 'velocity', change: 5 }, ids: new Set(['b']) },
            { shift: { aspect: 'velocity', change: 3 }, ids: new Set(['b']) },
        ]);
        expect(after.notes[1].velocity).toBe(68);
    });

    it('takes away a press the line removes', () => {
        const after = drafted(events, [
            { line: { aspect: 'line', change: { pedal: 'p', remove: true }, before: [] } },
        ]);
        expect(after.pedals).toEqual([]);
        expect(after.notes).toBe(events.notes);
    });
});
