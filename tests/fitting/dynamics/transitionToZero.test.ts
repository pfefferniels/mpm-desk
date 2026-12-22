import { expect, test } from 'vitest';
import type { Normalized } from 'espressivo';
import {
  computeInnerControlPointsXPositions,
  positionAtDate,
  volumeAtDate,
} from '../../../src/fitting/transformers/dynamics/Approximation';
import type { DynamicsWithEndDate } from '../../../src/fitting/transformers/dynamics/InsertDynamics';
import type { Fields } from '../../../src/fitting/instructions/index';

/** A `@transition.to` of 0 is a target, not an absence. */
const straightRamp = computeInnerControlPointsXPositions(0.0, 0.0);

/** A 0..1 quantity as `<movement>` types one; the brand has no runtime converter. */
const normalized = (value: number) => value as Normalized;

const fadeToSilence: DynamicsWithEndDate & typeof straightRamp = {
  id: 'd0',
  date: 0,
  endDate: 720,
  volume: 100,
  transitionTo: 0,
  ...straightRamp,
};

const pedalFullyUp: Fields<'movement'> & {
  position: Normalized;
  endDate: number;
} & typeof straightRamp = {
  id: 'm0',
  date: 0,
  endDate: 720,
  position: normalized(1),
  controller: 'sustain',
  transitionTo: normalized(0),
  ...straightRamp,
};

test('a <dynamics> fading to silence is a transition, not a held level', () => {
  expect(volumeAtDate(fadeToSilence, 0)).toBe(100);
  expect(volumeAtDate(fadeToSilence, 720)).toBe(0);

  // `!0` would read as "no target" and answer 100
  const midpoint = volumeAtDate(fadeToSilence, 360);
  expect(midpoint).toBeLessThan(100);
  expect(midpoint).toBeGreaterThan(0);
  expect(midpoint).toBeCloseTo(50, 6);
});

test('a <movement> lifting the pedal fully is a transition, not a held position', () => {
  expect(positionAtDate(pedalFullyUp, 0)).toBe(1);
  expect(positionAtDate(pedalFullyUp, 720)).toBe(0);

  const midpoint = positionAtDate(pedalFullyUp, 360);
  expect(midpoint).toBeLessThan(1);
  expect(midpoint).toBeGreaterThan(0);
  expect(midpoint).toBeCloseTo(0.5, 6);
});

test('an absent @transition.to is still a held level', () => {
  // Absence still means "no transition"
  const held: DynamicsWithEndDate & typeof straightRamp = {
    ...fadeToSilence,
    transitionTo: undefined,
  };
  expect(volumeAtDate(held, 360)).toBe(100);
  expect(volumeAtDate(held, 720)).toBe(100);
});
