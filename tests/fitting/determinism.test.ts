import { describe, test, expect } from 'vitest';
import { Alignment } from '../../src/fitting/alignment';
import { createMpm, exportMPM, getInstructions } from '../../src/fitting/instructions/index';
import { InsertDynamics } from '../../src/fitting/transformers/dynamics/InsertDynamics';
import type { Transformer } from '../../src/fitting/transformers/Transformer';
import { at } from '../support/at';

/** The same chain over the same alignment folds to the same document. */
// [knowledge] `Approximation.ts` is the only module drawing a random number: keep it seeded.

const BEAT = 720;

/** Notes whose onsets accelerate and whose velocities swell, enough to make the fitter work. */
const buildMsm = () => {
  const notes = Array.from({ length: 17 }, (_, i) => {
    const x = i / 16;
    // accelerando: beats get closer together
    const onset = 750 * i - 180 * x * i;
    return {
      'xml:id': `n_1_${i}`,
      date: i * BEAT,
      part: 1,
      staff: '1',
      layer: '1',
      pitchname: 'g' as const,
      octave: 4,
      duration: BEAT,
      accidentals: 0,
      'midi.pitch': 67,
      'milliseconds.date': onset,
      'milliseconds.date.end': onset + 500,
      // a swell, so the dynamics fit is neither flat nor a straight line
      velocity: Math.round(50 + 45 * Math.sin(Math.PI * x)),
    };
  });
  return new Alignment(notes, [{ date: 0, numerator: 4, denominator: 4 }]);
};

/** The fitter over one span; `generateId` names minted ids by date, so folds compare exactly. */
const chain = (): Transformer[] => [
  new InsertDynamics({
    scope: 'global',
    from: 0,
    to: 16 * BEAT,
    guides: new Map(),
  }),
];

/** What the worker does: fresh MPM, cloned alignment, run every transformer, serialize. */
const fold = (transformers: Transformer[]) => {
  const msm = buildMsm().deepClone();
  const mpm = createMpm();
  for (const transformer of transformers) transformer.run(msm, mpm);
  return exportMPM(mpm);
};

describe('the pipeline fold is a function of its inputs', () => {
  test('folding the same chain twice yields the same MPM', () => {
    expect(fold(chain())).toBe(fold(chain()));
  });

  test('the fitted dynamics curve does not drift across runs', () => {
    const curves = () => {
      const msm = buildMsm().deepClone();
      const mpm = createMpm();
      at(chain(), 0, 'transformer').run(msm, mpm);
      return getInstructions(mpm, 'dynamics', 'global').map((d) => [
        d.volume,
        d.transitionTo,
        d.curvature,
        d.protraction,
      ]);
    };
    const first = curves();
    expect(first.length).toBeGreaterThan(0);
    expect(curves()).toEqual(first);
    expect(curves()).toEqual(first);
  });
});
