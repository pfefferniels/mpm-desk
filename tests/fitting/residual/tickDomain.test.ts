import { expect, test } from 'vitest';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import { createMpm, insertInstruction, type Mpm } from '../../../src/fitting/instructions/index';
import {
  computeTickTimes,
  emptyTickTimes,
} from '../../../src/fitting/transformers/tempo/tickTimes';
import { removeRubatoDistortion } from '../../../src/fitting/transformers/rubato/rubatoMath';

const QUARTER = 720;
const FRAME = 4 * QUARTER;

/** Eight quarters at a nominal 60 bpm with a push and pull in each bar, in ms off the beat. */
const OFFSETS = [0, -60, 90, 20, 0, -50, 80, 30];

/**
 * With `heldOverTheBoundary`, `n3` lasts two quarters, so its end falls in the second frame while
 * its onset stays in the first.
 */
const fixture = (heldOverTheBoundary = false) =>
  new Alignment(
    OFFSETS.map(
      (offset, beat) =>
        ({
          'xml:id': `n${beat}`,
          date: beat * QUARTER,
          part: 1,
          pitchname: 'g',
          octave: 4,
          accidentals: 0,
          duration: heldOverTheBoundary && beat === 3 ? 2 * QUARTER : QUARTER,
          'midi.pitch': 67,
          'milliseconds.date': beat * 1000 + offset,
          'milliseconds.date.end': beat * 1000 + offset + 1000,
          velocity: 100,
        }) as AlignedNote,
    ),
    [{ date: 0, numerator: 4, denominator: 4 }],
  );

const withTempo = () => {
  const mpm = createMpm();
  insertInstruction(mpm, 'tempo', 'global', { id: 't1', date: 0, bpm: 60, beatLength: 0.25 });
  return mpm;
};

const rubatoAt = (mpm: Mpm, date: number) =>
  insertInstruction(mpm, 'rubato', 'global', {
    id: `r${date}`,
    date,
    frameLength: FRAME,
    intensity: 0.65,
  });

/** The tick walk takes the rubato warp back off. */
test('a rubato in the document comes back off the derived positions', () => {
  const msm = fixture();

  const tempoOnly = computeTickTimes(msm, withTempo());

  const mpm = withTempo();
  rubatoAt(mpm, 0);
  const compensated = computeTickTimes(msm, mpm);

  const before = msm.allNotes.map((n) => tempoOnly.notes.get(n['xml:id'])!.tickDate);
  const after = msm.allNotes.map((n) => compensated.notes.get(n['xml:id'])!.tickDate);

  expect(after).not.toEqual(before);
  // The frame's start is the warp's fixed point
  expect(after[0]).toEqual(before[0]);
});

test('the walk leaves the score exactly as it found it', () => {
  const msm = fixture();
  const before = JSON.stringify(msm.allNotes);

  const mpm = withTempo();
  rubatoAt(mpm, 0);
  computeTickTimes(msm, mpm);

  expect(JSON.stringify(msm.allNotes)).toEqual(before);
});

/** `removeRubatoDistortion`'s second correction reads the rubato in force where a note ends. */
test('the second duration correction depends on which frames are present', () => {
  const held = () => {
    const times = emptyTickTimes();
    fixture().allNotes.forEach((note, beat) => {
      times.notes.set(note['xml:id'], { tickDate: beat * QUARTER, tickDuration: QUARTER * 2 });
    });
    return times;
  };

  const oneFrame = withTempo();
  rubatoAt(oneFrame, 0);

  const twoFrames = withTempo();
  rubatoAt(twoFrames, 0);
  rubatoAt(twoFrames, FRAME);

  const a = held();
  removeRubatoDistortion(fixture(true), oneFrame, 'global', a);
  const b = held();
  removeRubatoDistortion(fixture(true), twoFrames, 'global', b);

  // The note whose end crosses out of frame 1 is corrected in one and not the other...
  expect(a.notes.get('n3')!.tickDuration).not.toEqual(b.notes.get('n3')!.tickDuration);
  // ... while one sitting wholly inside frame 1 is untouched by the difference.
  expect(a.notes.get('n0')!.tickDuration).toEqual(b.notes.get('n0')!.tickDuration);
});

/** A boundary is a fixed point of the warp, so the two routes agree exactly. */
test('a note ending on a frame boundary is corrected the same either way', () => {
  const held = () => {
    const times = emptyTickTimes();
    fixture().allNotes.forEach((note, beat) => {
      times.notes.set(note['xml:id'], { tickDate: beat * QUARTER, tickDuration: QUARTER * 2 });
    });
    return times;
  };

  const oneFrame = withTempo();
  rubatoAt(oneFrame, 0);

  const twoFrames = withTempo();
  rubatoAt(twoFrames, 0);
  rubatoAt(twoFrames, FRAME);

  const a = held();
  removeRubatoDistortion(fixture(), oneFrame, 'global', a);
  const b = held();
  removeRubatoDistortion(fixture(), twoFrames, 'global', b);

  // n3 ends at 2880, which is where frame 1 stops and frame 2 begins.
  expect(a.notes.get('n3')!.tickDuration).toEqual(b.notes.get('n3')!.tickDuration);
});
