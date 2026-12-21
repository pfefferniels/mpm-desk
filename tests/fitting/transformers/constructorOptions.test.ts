import { describe, expect, test } from 'vitest';
import { StylizeOrnamentation } from '../../../src/fitting/transformers/ornamentation/StylizeOrnamentation';

/** A tolerance of `0` is a request (exact matches only), not a missing argument. */
describe('StylizeOrnamentation options', () => {
  test('defaults stand when nothing is passed', () => {
    expect(new StylizeOrnamentation().options).toEqual({
      tickTolerance: 10,
      intensityTolerance: 0.3,
      gradientTolerance: 0.1,
    });
  });

  test('all three are read, not only the first', () => {
    expect(
      new StylizeOrnamentation({
        tickTolerance: 5,
        intensityTolerance: 0.9,
        gradientTolerance: 0.9,
      }).options,
    ).toEqual({
      tickTolerance: 5,
      intensityTolerance: 0.9,
      gradientTolerance: 0.9,
    });
  });

  test('a tolerance of 0 is kept', () => {
    expect(
      new StylizeOrnamentation({
        tickTolerance: 0,
        intensityTolerance: 0,
        gradientTolerance: 0,
      }).options,
    ).toEqual({
      tickTolerance: 0,
      intensityTolerance: 0,
      gradientTolerance: 0,
    });
  });
});
