import { describe, expect, test } from 'vitest';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import { createMpm, insertInstruction } from '../../../src/fitting/instructions/index';
import { deriveResidual } from '../../../src/fitting/residual';
import { MakeChoice } from '../../../src/fitting/transformers/choice/MakeChoice';
import { runFit } from '../../../src/fitting/fit';
import { EMPTY_WORK } from '../../../src/model/workReducer';
import '../../../src/fitting/transformers/Order';

/** A recording still two recordings, before its base text is chosen: two rows under one id. */

const note = (position: number, source: string, onset: number, velocity: number): AlignedNote =>
  ({
    'xml:id': `n_${String(position)}`,
    date: position * 4 * 720,
    part: 1,
    pitchname: 'g',
    octave: 4,
    accidentals: 0,
    duration: 0.25 * 4 * 720,
    'midi.pitch': 67,
    'milliseconds.date': onset,
    'milliseconds.date.end': onset + 1000,
    velocity,
    source,
  }) as AlignedNote;

/** Three quarter notes read twice, the second take quieter and a little later. */
const twoTakes = () =>
  new Alignment(
    [0, 0.25, 0.5].flatMap((position) => [
      note(position, 'welte', position * 4000, 100),
      note(position, 'hupfeld', position * 4000 + 40, 60),
    ]),
    [{ date: 0, numerator: 4, denominator: 4 }],
  );

const withTempo = () => {
  const mpm = createMpm();
  insertInstruction(mpm, 'tempo', 'global', { id: 't1', date: 0, bpm: 60, beatLength: 0.25 });
  return mpm;
};

describe('deriveResidual over readings that still stand', () => {
  test('refuses rather than answering off whichever row it kept', () => {
    expect(() => deriveResidual(twoTakes(), withTempo())).toThrow(/more than one reading/);
  });

  test('says how many notes are still to be chosen, and what would settle it', () => {
    expect(() => deriveResidual(twoTakes(), withTempo())).toThrow(/3 notes/);
    expect(() => deriveResidual(twoTakes(), withTempo())).toThrow(/base text/);
  });

  // espressivo sounds a note at 100 without dynamics, so the second take's 60 reads -40
  test('answers the chosen take once a choice has been made', () => {
    const msm = twoTakes();
    new MakeChoice({ prefer: 'hupfeld' }).run(msm, createMpm());

    const derived = deriveResidual(msm, withTempo());

    expect(derived.notes.map((n) => n.velocity)).toEqual([-40, -40, -40]);
  });
});

/** The fold runs over an unchosen document, asking for no residual. */
describe('the fold over a document waiting for its base text', () => {
  test('runs, and hands back both readings as the ground', () => {
    const result = runFit(EMPTY_WORK, twoTakes());

    expect(result.ground.notes).toHaveLength(6);
    expect(result.mpm).toContain('<mpm');
  });
});
