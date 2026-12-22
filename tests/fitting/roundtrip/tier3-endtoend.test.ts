import { describe, test } from 'vitest';
import { tierThreeCases } from './cases';
import { expectCase } from './expectations';

/** Tier 3: several aspects at once, segmentation handed in, compared in performance space. */

describe('several aspects at once, rendered back', () => {
  for (const spec of tierThreeCases) {
    test(spec.name, () => {
      expectCase(spec);
    });
  }
});
