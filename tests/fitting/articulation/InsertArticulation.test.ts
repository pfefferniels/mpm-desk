import { expect, test } from 'vitest';
import { Alignment } from '../../../src/fitting/alignment';
import {
  Mpm,
  createMpm,
  getDefinition,
  getInstructions,
  insertInstruction,
} from '../../../src/fitting/instructions/index';
import { InsertArticulation } from '../../../src/fitting/transformers/index';

/** A simple MSM note, position and duration in wholes (0.25 is a quarter). */
const generateNote = (position: number, duration: number, id: string, part = 1) => ({
  'xml:id': id,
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

/**
 * Two notes of a chord, one played half as long as written, one twice, at 60 bpm (1000 ms is 720
 * ticks). The rest only gives the piece a second date.
 */
const msmFixture = () =>
  new Alignment(
    [
      {
        ...generateNote(0, 0.25, 'note0'), // duration = 720 ticks
        'milliseconds.date': 0,
        'milliseconds.date.end': 500, // → 360 ticks
        velocity: 50,
      },
      {
        ...generateNote(0, 0.25, 'note1'), // duration = 720 ticks
        'milliseconds.date': 0,
        'milliseconds.date.end': 2000, // → 1440 ticks
        velocity: 50,
      },
      {
        ...generateNote(1, 0.25, 'rest'), // date 2880; not articulated, it only sets msm.end
        'milliseconds.date': 4000,
        'milliseconds.date.end': 5000,
        velocity: 50,
      },
    ],
    [{ date: 0, numerator: 1, denominator: 4 }],
  );

/** The tempo the recorded milliseconds above are read against. */
const atSixtyBpm = () => {
  const mpm = createMpm();
  insertInstruction(mpm, 'tempo', 'global', { id: 't1', date: 0, bpm: 60, beatLength: 0.25 });
  return mpm;
};

/** Call the protected `transform` method for testing */
const callTransform = (transformer: InsertArticulation, msm: Alignment, mpm: Mpm) => {
  interface Transformable {
    transform(msm: Alignment, mpm: Mpm): void;
  }
  (transformer as unknown as Transformable).transform(msm, mpm);
};

const run = (msm: Alignment, mpm: Mpm) =>
  callTransform(
    new InsertArticulation({
      scope: 'global',
      noteIDs: ['note0', 'note1'],
      aspects: new Set(['relativeDuration']),
      name: 'my-articulation',
    }),
    msm,
    mpm,
  );

test('it writes one <articulation> per note, each naming the definition', () => {
  // Two notes sharing a date: `@noteid` is a single reference, so each needs its own
  const msm = msmFixture();
  const mpm = atSixtyBpm();

  run(msm, mpm);

  const articulations = getInstructions(mpm, 'articulation', 'global');
  expect(articulations).toHaveLength(2);
  expect(articulations.map((a) => a.noteid).sort()).toEqual(['#note0', '#note1']);
  expect(articulations.map((a) => a.nameRef)).toEqual(['my-articulation', 'my-articulation']);
  // One id each: they share a date, and `generateId` numbers by what the map already holds.
  expect(new Set(articulations.map((a) => a.id)).size).toBe(2);
  // The values live in the definition; read as options, an absent `@relativeDuration` is undefined
  expect(articulations.map((a) => a.relativeDuration)).toEqual([undefined, undefined]);
});

test('the definition holds the mean of the measured aspect', () => {
  const msm = msmFixture();
  const mpm = atSixtyBpm();

  run(msm, mpm);

  const def = getDefinition(mpm, 'articulationDef', 'my-articulation');
  expect(def).not.toBeNull();
  // 360/720 = 0.5 and 1440/720 = 2 → mean 1.25
  expect(def!.relativeDuration).toBeCloseTo(1.25, 10);
});
