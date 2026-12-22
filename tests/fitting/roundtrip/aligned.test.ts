import { beforeAll, describe, expect, test } from 'vitest';
import { type AlignedRun, runAligned } from './aligned';
import { describe as describeErrors } from './harness';
import { assertWellFormed } from './invariants';

/**
 * The round trip on a real recording: a Welte roll, and the chain a person wrote for this passage.
 * The bounds are measured, not chosen; tighten one when fixed, never loosen one without a reason.
 */

/**
 * Measured, with headroom for platforms whose floats anneal differently. Print the current values
 * with `ROUNDTRIP_REPORT=1 npx vitest run tests/fitting/roundtrip/report.test.ts`.
 */
const BOUNDS = {
  /** Onset, in ms. */
  onset: { mean: 45, max: 160 },
  /** Sounding duration, in ms: mostly the notes no `<articulation>` covers. */
  duration: { mean: 230, max: 1100 },
  /** Velocity. */
  velocity: { mean: 2.3, max: 12 },
};

/** The share of each aspect's departure from the bare score that the fitted MPM accounts for. */
const EXPLAINED = { onset: 0.97, duration: 0.5, velocity: 0.95 };

/** What the fixture holds: 58 aligned notes, less two the MSM conversion doubles. */
const NOTES = 56;

let run: AlignedRun;

beforeAll(() => {
  run = runAligned();
}, 120_000);

describe('an aligned recording, fitted and rendered back', () => {
  test('the chain runs in full', () => {
    // `buildChain` reports a call it cannot build rather than running it
    expect(run.calls.ran, 'calls in chain.json that did not survive the import').toBe(
      run.calls.declared,
    );
  });

  test('the fixture still carries a performance', () => {
    // A fixture without `milliseconds.*` would compare the score against itself
    expect(run.exercised.onset.mean).toBeGreaterThan(1000);
    expect(run.exercised.velocity.mean).toBeGreaterThan(10);
    expect(run.errors.matched).toBe(NOTES);
  });

  test('every note the recording holds comes back out of the render', () => {
    expect(
      run.errors.missing,
      `notes the render failed to produce\n  ${describeErrors(run.errors)}`,
    ).toBe(0);
  });

  test('the fitted MPM is structurally sound', () => {
    assertWellFormed(run.mpmXml, 'the MPM fitted for the aligned fixture');
  });

  for (const aspect of ['onset', 'duration', 'velocity'] as const) {
    test(`${aspect} error stays inside its recorded bound`, () => {
      const context = `${aspect}\n  measured: ${describeErrors(run.errors)}`;
      expect(run.errors[aspect].mean, context).toBeLessThanOrEqual(BOUNDS[aspect].mean);
      expect(run.errors[aspect].max, context).toBeLessThanOrEqual(BOUNDS[aspect].max);
    });

    test(`the MPM accounts for the ${aspect} the recording departs by`, () => {
      const context =
        `${aspect}: bare score off by ${run.exercised[aspect].mean.toFixed(1)},` +
        ` the fit by ${run.errors[aspect].mean.toFixed(1)}`;
      expect(run.explained[aspect], context).toBeGreaterThanOrEqual(EXPLAINED[aspect]);
    });
  }
});
