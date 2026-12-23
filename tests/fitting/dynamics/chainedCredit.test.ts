/**
 * What a chain of dynamics fits is credited with, joint by joint: each joint is credited to both
 * calls, the later one leading with it, as `CallSelection` relies on.
 */
import { expect, test } from 'vitest';
import type { Alignment } from '../../../src/fitting/alignment';
import { createMpm, type Mpm } from '../../../src/fitting/instructions/index';
import { InsertDynamics } from '../../../src/fitting/transformers/index';
import { runCall } from '../../../src/fitting/transformers/Transformer';
import { G4, alignedNote, inCommonTime } from '../../support/alignment';

const note = (position: number, velocity: number) =>
  alignedNote(`n_${position}`, {
    ...G4,
    date: position * 720,
    'milliseconds.date': position * 1000,
    'milliseconds.date.end': position * 1000 + 900,
    velocity,
  });

const msm = () => inCommonTime([note(0, 40), note(1, 60), note(2, 80), note(3, 70), note(4, 50)]);

/** Fits dynamics from `from` to `to` and returns what the call is credited with. */
const fit = (alignment: Alignment, mpm: Mpm, from: number, to: number): string[] =>
  runCall(
    InsertDynamics,
    { options: { scope: 'global', from, to, guides: new Map() } },
    alignment,
    mpm,
  );

test('chained fits: the second is credited with the closer it fills in, and leads with it', () => {
  const alignment = msm();
  const mpm = createMpm();
  const first = fit(alignment, mpm, 0, 1440);
  const second = fit(alignment, mpm, 1440, 2880);

  expect(first).toEqual(['dynamics_0', 'dynamics_1440']);
  expect(second).toEqual(['dynamics_1440', 'dynamics_2880']);
});

test('a fit whose window ends on an existing curve leaves that curve to its own call', () => {
  const alignment = msm();
  const mpm = createMpm();
  const later = fit(alignment, mpm, 1440, 2880);
  const earlier = fit(alignment, mpm, 0, 1440);

  expect(later).toEqual(['dynamics_1440', 'dynamics_2880']);
  expect(earlier).toEqual(['dynamics_0']);
});
