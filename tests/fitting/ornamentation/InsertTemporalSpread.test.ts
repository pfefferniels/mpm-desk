import { expect, test } from 'vitest';
import type { Alignment } from '../../../src/fitting/alignment';
import {
  FrameDomain,
  Mpm,
  createMpm,
  getInstructions,
  ornamentFitOf,
} from '../../../src/fitting/instructions/index';
import { InsertTemporalSpread } from '../../../src/fitting/transformers/index';
import { at, only } from '../../support/at';
import { rolledChord } from '../../support/alignment';

const msmFixture = () => rolledChord([50, 50], 'n_1_');

const run = (msm: Alignment, mpm: Mpm) =>
  InsertTemporalSpread.run(
    {
      scope: 'global',
      placement: 'estimate',
      durationThreshold: 200,
      noteOffShiftTolerance: 0.2,
    },
    msm,
    mpm,
  );

test('it describes the roll as an <ornament> in milliseconds around the estimated onset', () => {
  const msm = msmFixture();
  const mpm = createMpm();

  run(msm, mpm);

  const arpeggios = getInstructions(mpm, 'ornament', 'global');
  expect(arpeggios).toHaveLength(1);
  expect(only(arpeggios, 'ornament').noteOrder).toEqual('ascending pitch');

  // The frame is in the ornament's provisional def, not on the instruction
  const frame = ornamentFitOf(mpm, only(arpeggios, 'ornament'));
  expect(frame.frameStart).toEqual(-500);
  expect(frame.frameLength).toEqual(1000);
  expect(frame.frameDomain).toEqual(FrameDomain.Milliseconds);
});

test('it collapses the rolled chord onto one onset, so a tempo can be read off it', () => {
  const msm = msmFixture();
  const mpm = createMpm();

  run(msm, mpm);

  // The roll is removed before a tempo is measured from the onset
  expect(msm.allNotes.map((note) => note['milliseconds.date'])).toEqual([1000, 1000]);
});

test('a roll shorter than the threshold is left alone', () => {
  const msm = msmFixture();
  // the same note, struck 10 ms after the first rather than a second after it
  at(msm.allNotes, 1, 'note')['milliseconds.date'] = 510;
  at(msm.allNotes, 1, 'note')['milliseconds.date.end'] = 1510;
  const mpm = createMpm();

  run(msm, mpm);

  expect(getInstructions(mpm, 'ornament', 'global')).toHaveLength(0);
});
