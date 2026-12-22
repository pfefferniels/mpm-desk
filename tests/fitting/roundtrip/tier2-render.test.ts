import { describe, test } from 'vitest';
import { tierTwoCases } from './cases';
import { expectCase } from './expectations';

/** Tier 2: one aspect at a time, segmentation handed in, compared in performance space. */

describe('one aspect, boundaries given, rendered back', () => {
  for (const spec of tierTwoCases) {
    test(spec.name, () => {
      expectCase(spec);
    });
  }
});
