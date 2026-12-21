import { beforeEach, describe, expect, it } from 'vitest';
import { Alignment, type AlignedNote } from './alignment';
import { clearResidualCache, deriveResidual, residualStats } from './residual';
import { createMpm, getInstructions } from './instructions/index';
import { InsertTempo } from './transformers/tempo/InsertTempo';
import { InsertMetricalAccentuation } from './transformers/accentuation/InsertMetricalAccentuation';
import { InsertDynamics } from './transformers/dynamics/InsertDynamics';
import { PULSES_PER_QUARTER } from './ppq';

const BEAT = PULSES_PER_QUARTER;

/** Sixteen notes at a steady 500 ms apart, swelling, so both halves of a residual have work. */
const buildAlignment = () => {
    const notes: AlignedNote[] = Array.from({ length: 16 }, (_, i) => ({
        'xml:id': `n_${String(i)}`,
        part: 1,
        staff: '1',
        layer: '1',
        date: i * BEAT,
        duration: BEAT,
        pitchname: 'g',
        accidentals: 0,
        octave: 4,
        'midi.pitch': 67,
        'milliseconds.date': i * 500,
        'milliseconds.date.end': i * 500 + 400,
        velocity: 50 + i,
    }));
    return new Alignment(notes, [{ date: 0, numerator: 4, denominator: 4 }]);
};

describe('deriveResidual caching', () => {
    beforeEach(() => {
        clearResidualCache();
    });

    it('answers a repeated question from cache, without deriving again', () => {
        const msm = buildAlignment();
        const mpm = createMpm();
        InsertTempo.run(
            { scope: 'global', from: 0, to: 16 * BEAT, bpm: 120, beatLength: 0.25 },
            msm,
            mpm,
        );

        const first = deriveResidual(msm, mpm, { without: ['rubato'] });
        const second = deriveResidual(msm, mpm, { without: ['rubato'] });

        expect(second).toBe(first);
        expect(residualStats.asks).toBe(2);
        expect(residualStats.hits).toBe(1);
    });

    it('does NOT reuse a residual once the tempo has changed', () => {
        const msm = buildAlignment();
        const mpm = createMpm();
        InsertTempo.run(
            { scope: 'global', from: 0, to: 16 * BEAT, bpm: 120, beatLength: 0.25 },
            msm,
            mpm,
        );
        const at120 = deriveResidual(msm, mpm, { without: ['rubato'] });
        const ticksAt120 = at120.notes.map((n) => n.tickDate);

        InsertTempo.run(
            { scope: 'global', from: 0, to: 16 * BEAT, bpm: 60, beatLength: 0.25 },
            msm,
            mpm,
        );
        const at60 = deriveResidual(msm, mpm, { without: ['rubato'] });

        expect(at60).not.toBe(at120);
        expect(at60.notes.map((n) => n.tickDate)).not.toEqual(ticksAt120);
    });

    it('reuses the tick walk when only a header def changed, and still re-renders', () => {
        // `InsertMetricalAccentuation` writes a header def: the probe changes, tempo maps do not.
        const msm = buildAlignment();
        const mpm = createMpm();
        InsertTempo.run(
            { scope: 'global', from: 0, to: 16 * BEAT, bpm: 120, beatLength: 0.25 },
            msm,
            mpm,
        );
        InsertDynamics.run({
            scope: 'global',
            from: 0,
            to: 16 * BEAT,
            guides: new Map(),
        }, msm, mpm);

        deriveResidual(msm, mpm, { without: ['accentuationPattern'] });
        const ticksBefore = residualStats.ticksMs;
        const tickHitsBefore = residualStats.tickHits;

        InsertMetricalAccentuation.run({
            scope: 'global',
            name: 'first',
            from: 0,
            to: 4 * BEAT,
            beatLength: 0.25,
            scaleTolerance: 0.5,
        }, msm, mpm);

        deriveResidual(msm, mpm, { without: ['accentuationPattern'] });

        expect(residualStats.hits).toBe(0);
        // More than one hit: `InsertMetricalAccentuation` derives a residual of its own as it runs.
        expect(residualStats.tickHits).toBeGreaterThan(tickHitsBefore);
        expect(residualStats.ticksMs).toBeGreaterThanOrEqual(ticksBefore);
        expect(getInstructions(mpm, 'accentuationPattern').length).toBeGreaterThan(0);
    });

    it('does not answer one alignment from another alignment’s cache', () => {
        const mpm = createMpm();
        const a = buildAlignment();
        InsertTempo.run(
            { scope: 'global', from: 0, to: 16 * BEAT, bpm: 120, beatLength: 0.25 },
            a,
            mpm,
        );
        const forA = deriveResidual(a, mpm, { without: ['rubato'] });

        const b = buildAlignment();
        for (const note of b.allNotes) note['milliseconds.date'] += 250;
        const forB = deriveResidual(b, mpm, { without: ['rubato'] });

        expect(forB).not.toBe(forA);
    });

    it('clearResidualCache forgets the document and zeroes the counters', () => {
        const msm = buildAlignment();
        const mpm = createMpm();
        InsertTempo.run(
            { scope: 'global', from: 0, to: 16 * BEAT, bpm: 120, beatLength: 0.25 },
            msm,
            mpm,
        );
        const first = deriveResidual(msm, mpm, { without: ['rubato'] });

        clearResidualCache();
        expect(residualStats.asks).toBe(0);

        const afterClear = deriveResidual(msm, mpm, { without: ['rubato'] });
        expect(afterClear).not.toBe(first);
        expect(residualStats.hits).toBe(0);
    });
});
