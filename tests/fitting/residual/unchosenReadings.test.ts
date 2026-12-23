import { describe, expect, test } from 'vitest';
import type { AlignedNote } from '../../../src/fitting/alignment';
import { createMpm } from '../../../src/fitting/instructions/index';
import { deriveResidual } from '../../../src/fitting/residual';
import { MakeChoice } from '../../../src/fitting/transformers/choice/MakeChoice';
import { runFit } from '../../../src/fitting/fit';
import { EMPTY_WORK } from '../../../src/model/workReducer';
import { G4, alignedNote, inCommonTime } from '../../support/alignment';
import { atSixtyBpm } from '../../support/mpm';

/** A recording still two recordings, before its base text is chosen: two rows under one id. */

const note = (position: number, source: string, onset: number, velocity: number): AlignedNote =>
  alignedNote(`n_${String(position)}`, {
    ...G4,
    date: position * 4 * 720,
    'milliseconds.date': onset,
    'milliseconds.date.end': onset + 1000,
    velocity,
    source,
  });

/** Three quarter notes read twice, the second take quieter and a little later. */
const twoTakes = () =>
  inCommonTime(
    [0, 0.25, 0.5].flatMap((position) => [
      note(position, 'welte', position * 4000, 100),
      note(position, 'hupfeld', position * 4000 + 40, 60),
    ]),
  );

describe('deriveResidual over readings that still stand', () => {
  test('refuses rather than answering off whichever row it kept', () => {
    expect(() => deriveResidual(twoTakes(), atSixtyBpm())).toThrow(/more than one reading/);
  });

  test('says how many notes are still to be chosen, and what would settle it', () => {
    expect(() => deriveResidual(twoTakes(), atSixtyBpm())).toThrow(/3 notes/);
    expect(() => deriveResidual(twoTakes(), atSixtyBpm())).toThrow(/base text/);
  });

  // espressivo sounds a note at 100 without dynamics, so the second take's 60 reads -40
  test('answers the chosen take once a choice has been made', () => {
    const msm = twoTakes();
    MakeChoice.run({ prefer: 'hupfeld' }, msm, createMpm());

    const derived = deriveResidual(msm, atSixtyBpm());

    expect(derived.notes.map((n) => n.velocity)).toEqual([-40, -40, -40]);
  });
});

/** The fold runs over an unchosen document, asking for no residual. */
describe('the fold over a document waiting for its base text', () => {
  test('runs, and hands back both readings as the ground', () => {
    const result = runFit(EMPTY_WORK, twoTakes());

    expect(result.ground.notes).toHaveLength(6);
    expect(result.mpm).toContain('<mpm');
  });
});
