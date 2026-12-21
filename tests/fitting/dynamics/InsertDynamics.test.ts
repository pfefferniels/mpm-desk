import { expect, test } from 'vitest';
import { Alignment } from '../../../src/fitting/alignment';
import {
  Mpm,
  createMpm,
  exportMPM,
  getInstructions,
} from '../../../src/fitting/instructions/index';
import { InsertDynamics } from '../../../src/fitting/transformers/index';
import { deriveResidual } from '../../../src/fitting/residual';
import { at } from '../../support/at';

/** A simple aligned note, position and duration in wholes (0.25 is a quarter). */
const generateNote = (position: number, duration: number, part = 1) => ({
  'xml:id': `n_${part}_${position}`,
  date: position * 4 * 720,
  part: part,
  staff: String(part),
  layer: '1',
  pitchname: 'g',
  octave: 4,
  duration: duration * 4 * 720,
  accidentals: 0,
  'midi.pitch': 67,
});

const msmFixture = () =>
  new Alignment(
    [
      {
        ...generateNote(0, 0.25),
        'milliseconds.date': 1000,
        'milliseconds.date.end': 2000,
        velocity: 50,
      },
      {
        ...generateNote(0.25, 0.25),
        'milliseconds.date': 2000,
        'milliseconds.date.end': 4000,
        velocity: 75,
      },
      {
        ...generateNote(0.5, 0.25),
        'milliseconds.date': 3000,
        'milliseconds.date.end': 6000,
        velocity: 100,
      },
    ],
    [{ date: 0, numerator: 3, denominator: 4 }],
  );

/** Call the protected `transform` method for testing */
const callTransform = (transformer: InsertDynamics, msm: Alignment, mpm: Mpm) => {
  interface Transformable {
    transform(msm: Alignment, mpm: Mpm): void;
  }
  (transformer as unknown as Transformable).transform(msm, mpm);
};

const run = (msm: Alignment, mpm: Mpm) =>
  callTransform(
    new InsertDynamics({
      scope: 'global',
      from: 0,
      to: msm.lastDate(),
      guides: new Map(),
    }),
    msm,
    mpm,
  );

test('it fits one <dynamics> across the range, from the first velocity to the last', () => {
  const msm = msmFixture();
  const mpm = createMpm();

  run(msm, mpm);

  const dynamics = getInstructions(mpm, 'dynamics', 'global');
  expect(at(dynamics, 0, 'dynamics').date).toBe(0);
  expect(at(dynamics, 0, 'dynamics').volume).toBe(50);
  expect(at(dynamics, 0, 'dynamics').transitionTo).toBe(100);
});

test('the fitted curve explains the notes at both ends of its span exactly', () => {
  const msm = msmFixture();
  const mpm = createMpm();

  run(msm, mpm);

  // The reduction: recorded minus explained, asked of the document
  const residual = deriveResidual(msm, mpm);

  // The curve starts at the instruction's own volume, so the note under it is fully explained.
  expect(residual.of(at(msm.allNotes, 0, 'note'))!.velocity).toBeCloseTo(0, 5);
  expect(residual.of(at(msm.allNotes, msm.allNotes.length - 1, 'note'))!.velocity).toBeCloseTo(
    0,
    5,
  );
});

test('the fitting window is not written into the document', () => {
  const msm = msmFixture();
  const mpm = createMpm();

  run(msm, mpm);

  // `endDate` is a working field of the fit, not an MPM attribute.
  expect(exportMPM(mpm)).not.toContain('endDate');
});

/** A guide of 0 is a guide: a dynamics fading to silence is where a caller reaches for one. */
test('a guide of 0 is used, not read as an absent one', () => {
  const msm = msmFixture();
  const mpm = createMpm();

  callTransform(
    new InsertDynamics({
      scope: 'global',
      from: 0,
      to: msm.lastDate(),
      guides: new Map([[msm.lastDate(), 0]]),
    }),
    msm,
    mpm,
  );

  expect(at(getInstructions(mpm, 'dynamics', 'global'), 0, 'dynamics').transitionTo).toBe(0);
});

/** A guide over a rest or inside a held note is a point of the fit all the same. */
test('a guide at a date no chord sounds at is a point of its own', () => {
  const msm = msmFixture();
  const mpm = createMpm();

  // 360 is halfway through the fixture's first quarter: no chord, and the note is still held.
  callTransform(
    new InsertDynamics({
      scope: 'global',
      from: 360,
      to: msm.lastDate(),
      guides: new Map([[360, 10]]),
    }),
    msm,
    mpm,
  );

  const fitted = getInstructions(mpm, 'dynamics', 'global').filter((d) => d.date === 360);
  expect(at(fitted, 0, 'the guide-anchored curve').volume).toBe(10);
  expect(at(fitted, 0, 'the guide-anchored curve').transitionTo).toBe(100);
});

test('a chord with no measured velocity contributes no point rather than a NaN one', () => {
  const msm = msmFixture();
  for (const note of msm.allNotes) {
    (note as Partial<typeof note>).velocity = undefined;
  }
  const mpm = createMpm();

  run(msm, mpm);

  expect(getInstructions(mpm, 'dynamics', 'global')).toHaveLength(0);
});
