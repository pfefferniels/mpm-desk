import { describe, expect, test } from 'vitest';
import { runFit } from '../../src/fitting/fit';
import {
  getInstructions,
  type Mpm,
  ornamentFitOf,
} from '../../src/fitting/instructions/index';
import type { WorkFile } from '../../src/model/Work';
import { only } from '../support/at';
import { rolledChord } from '../support/alignment';

/** What `runFit` keeps of a run for the two style desks: the document as a call found it. */

/** The ramp and the spread fitted, then stylized: the reconstruction's arpeggiation in small. */
const work: WorkFile = {
  name: '',
  mei: '',
  mpm: '',
  provenance: [
    {
      id: 'gradient',
      name: 'InsertDynamicsGradient',
      options: {
        scope: 'global',
        crescendo: { from: -1, to: 0 },
        decrescendo: { from: 0, to: -1 },
        sortVelocities: true,
      },
    },
    {
      id: 'spread',
      name: 'InsertTemporalSpread',
      options: {
        scope: 'global',
        placement: 'estimate',
        durationThreshold: 200,
        noteOffShiftTolerance: 0.2,
      },
    },
    {
      id: 'style',
      name: 'StylizeOrnamentation',
      options: { tickTolerance: 10, intensityTolerance: 0.3, gradientTolerance: 0.1 },
    },
  ],
};

const frameOf = (mpm: Mpm | undefined) => {
  if (mpm === undefined) throw new Error('nothing was kept');
  const ornament = only(getInstructions(mpm, 'ornament', 'global'), 'ornament');
  return ornamentFitOf(mpm, ornament);
};

describe('the document as a call found it', () => {
  test('still carries the frame the style call went on to clear', () => {
    const result = runFit(work, rolledChord(), { before: ['StylizeOrnamentation'] });

    expect(frameOf(result.before.StylizeOrnamentation)).toMatchObject({
      frameStart: -500,
      frameLength: 1000,
    });
    expect(frameOf(result.document)).toEqual({});
  });

  test('is kept only for a call the chain holds, and only when asked for', () => {
    expect(runFit(work, rolledChord(), { before: ['StylizeArticulation'] }).before).toEqual({});
    expect(runFit(work, rolledChord()).before).toEqual({});
  });

  /** It is read off the run, so it must not be able to change what the run writes. */
  test('leaves the finished document as it is', () => {
    expect(runFit(work, rolledChord(), { before: ['StylizeOrnamentation'] }).mpm).toBe(
      runFit(work, rolledChord()).mpm,
    );
  });
});
