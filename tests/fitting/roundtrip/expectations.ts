import { expect } from 'vitest';
import {
  type Bound,
  type Case,
  describe as describeErrors,
  roundTrip,
  type RoundTripResult,
} from './harness';
import { assertWellFormed, findViolations } from './invariants';

/**
 * What every render-tier case asserts, in order: the truth moves the render, the fitted MPM is
 * structurally sound, and the rendered error stays inside the case's bounds.
 */
export const expectCase = (spec: Case): RoundTripResult => {
  const result = roundTrip(spec);

  // (1) A truth MPM the renderer ignores would make this case a tautology.
  const moved = Math.max(
    result.exercised.onset.max,
    result.exercised.duration.max,
    result.exercised.velocity.max,
  );
  expect(
    moved,
    `the truth MPM for "${spec.name}" renders the same as no MPM at all`,
  ).toBeGreaterThan(0);

  // (2) Structure before measurement.
  if (spec.knownViolations?.length) {
    expectExactlyTheKnownViolations(spec, result.fittedXml);
  } else {
    assertWellFormed(result.fittedXml, `the MPM fitted for "${spec.name}"`);
  }

  // (3) Every note the truth sounded has to come back.
  expect(result.errors.missing, `notes the refit failed to produce in "${spec.name}"`).toBe(0);
  expect(result.errors.matched).toBeGreaterThan(0);

  checkBound(spec, 'onset', result.errors.onset, spec.bounds.onset, result);
  checkBound(spec, 'duration', result.errors.duration, spec.bounds.duration, result);
  checkBound(spec, 'velocity', result.errors.velocity, spec.bounds.velocity, result);

  return result;
};

const checkBound = (
  spec: Case,
  aspect: string,
  measured: { mean: number; max: number },
  bound: Bound | undefined,
  result: RoundTripResult,
) => {
  if (!bound) return;
  const context = `${spec.name} — ${aspect}${
    spec.note ? ` (${spec.note})` : ''
  }\n  measured: ${describeErrors(result.errors)}`;

  if (bound.mean !== undefined) {
    expect(measured.mean, context).toBeLessThanOrEqual(bound.mean);
  }
  if (bound.max !== undefined) {
    expect(measured.max, context).toBeLessThanOrEqual(bound.max);
  }
};

/** A case that declares known violations must produce exactly those and no others. */
const expectExactlyTheKnownViolations = (spec: Case, xml: string) => {
  const found = [...new Set(findViolations(xml).map((violation) => violation.check))].sort();
  const declared = [...new Set(spec.knownViolations)].sort();
  const detail = findViolations(xml)
    .map((v) => `  [${v.check}] ${v.detail}`)
    .join('\n');

  expect(
    found,
    `"${spec.name}" declares ${JSON.stringify(declared)}${
      spec.note ? ` for ${spec.note}` : ''
    }\n  found:\n${detail}`,
  ).toEqual(declared);
};
