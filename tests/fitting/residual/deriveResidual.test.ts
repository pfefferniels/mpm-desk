import { describe, expect, test } from 'vitest';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import {
  createMpm,
  getInstructions,
  insertInstruction,
} from '../../../src/fitting/instructions/index';
import { deriveResidual } from '../../../src/fitting/residual';
import {
  InsertDynamicsGradient,
  StylizeOrnamentation,
} from '../../../src/fitting/transformers/index';
import { computeTickTimes } from '../../../src/fitting/transformers/tempo/tickTimes';
import { at } from '../../support/at';
import { G4, alignedNote, inCommonTime } from '../../support/alignment';
import { atSixtyBpm } from '../../support/mpm';

const note = (position: number, onset: number, velocity = 100, duration = 1000): AlignedNote =>
  alignedNote(`n_${position}`, {
    ...G4,
    date: position * 4 * 720,
    'milliseconds.date': onset,
    'milliseconds.date.end': onset + duration,
    velocity,
  });

/** Three quarter notes at 60bpm, the last one late and quiet. */
const fixture = () => inCommonTime([note(0, 0), note(0.25, 1000), note(0.5, 2100, 80)]);

describe('deriveResidual, tick domain', () => {
  test('hands back exactly what the tick walk computed', () => {
    const mpm = atSixtyBpm();

    const msm = fixture();
    const computed = computeTickTimes(msm, mpm);
    const derived = deriveResidual(msm, mpm);

    expect(derived.notes.map((n) => n.tickDate)).toEqual(
      msm.allNotes.map((n) => computed.notes.get(n['xml:id'])?.tickDate),
    );
    expect(derived.notes.map((n) => n.tickDuration)).toEqual(
      msm.allNotes.map((n) => computed.notes.get(n['xml:id'])?.tickDuration),
    );
  });

  test('leaves the score it measured untouched', () => {
    const msm = fixture();
    const before = JSON.stringify(msm.allNotes);

    deriveResidual(msm, atSixtyBpm());

    expect(JSON.stringify(msm.allNotes)).toEqual(before);
  });

  test('an MPM with no tempo leaves the tick figures unknown, not zero', () => {
    const derived = deriveResidual(fixture(), createMpm());
    expect(derived.notes.map((n) => n.tickDate)).toEqual([undefined, undefined, undefined]);
  });
});

describe('deriveResidual, velocity', () => {
  // meico sounds a note at 100 where no dynamics instruction covers it
  test('measures against 100 when the MPM says nothing about dynamics', () => {
    const derived = deriveResidual(fixture(), atSixtyBpm());
    expect(derived.notes.map((n) => n.velocity)).toEqual([0, 0, -20]);
  });

  test('without holds a dimension out of the measurement', () => {
    const mpm = atSixtyBpm();
    insertInstruction(mpm, 'dynamics', 'global', { id: 'd1', date: 0, volume: 80 });

    const withDynamics = deriveResidual(fixture(), mpm);
    const withoutDynamics = deriveResidual(fixture(), mpm, { without: ['dynamics'] });

    expect(withDynamics.notes.map((n) => n.velocity)).toEqual([20, 20, 0]);
    expect(withoutDynamics.notes.map((n) => n.velocity)).toEqual([0, 0, -20]);
  });
});

describe('deriveResidual lookups', () => {
  test('of() finds a note by identity', () => {
    const msm = fixture();
    const derived = deriveResidual(msm, atSixtyBpm());

    expect(derived.of(at(msm.allNotes, 2, 'note'))?.velocity).toBe(-20);
  });
});

/**
 * The arpeggio is the one thing the chain still takes out of the recording, so the probe must not
 * put it back. Only removing the ornament map does that; `expandOrnaments: false` does not.
 */
describe('deriveResidual, ornamentation', () => {
  const rolled = (position: number, pitch: number, onset: number, velocity: number): AlignedNote =>
    alignedNote(`n_${String(pitch)}`, {
      ...G4,
      'midi.pitch': pitch,
      date: position * 4 * 720,
      'milliseconds.date': onset,
      'milliseconds.date.end': onset + 1000,
      velocity,
    });

  /** A chord rolled from the bottom up, each note louder than the last. */
  const arpeggio = () =>
    inCommonTime([rolled(0, 60, 1000, 40), rolled(0, 64, 1060, 50), rolled(0, 67, 1120, 60)]);

  /** The two transformers that between them write one `<ornament>` and its definition. */
  const fitArpeggio = (msm: Alignment) => {
    const mpm = createMpm();
    InsertDynamicsGradient.run(
      {
        scope: 'global',
        crescendo: { from: -1, to: 0 },
        decrescendo: { from: 0, to: -1 },
        sortVelocities: true,
      },
      msm,
      mpm,
    );
    StylizeOrnamentation.run(
      { tickTolerance: 10, gradientTolerance: 0.1, intensityTolerance: 0.3 },
      msm,
      mpm,
    );
    return mpm;
  };

  test('the fit really does flatten the chord it wrote a gradient for', () => {
    const msm = arpeggio();
    const mpm = fitArpeggio(msm);

    // The premise of the test below: the transformer rewrites the recording
    expect(getInstructions(mpm, 'ornament', 'global')).toHaveLength(1);
    expect(new Set(msm.allNotes.map((n) => n.velocity)).size).toBe(1);
  });

  test('an arpeggio the chain has already accounted for leaves a flat residual', () => {
    const msm = arpeggio();
    const derived = deriveResidual(msm, fitArpeggio(msm));

    const velocities = derived.notes.map((n) => n.velocity);
    expect(velocities).toHaveLength(3);
    expect(new Set(velocities).size).toBe(1);
  });

  test('the ornamentation map changes no residual at all', () => {
    const msm = arpeggio();
    const mpm = fitArpeggio(msm);

    const withOrnaments = deriveResidual(msm, mpm).notes.map((n) => n.velocity);
    const withoutOrnaments = deriveResidual(msm, mpm, { without: ['ornament'] }).notes.map(
      (n) => n.velocity,
    );

    expect(withOrnaments).toEqual(withoutOrnaments);
  });
});
