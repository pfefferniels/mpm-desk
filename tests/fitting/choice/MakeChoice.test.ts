import { describe, expect, test } from 'vitest';
import { Mpm, createMpm } from '../../../src/fitting/instructions/index';
import { Alignment, type AlignedNote, type AlignedPedal } from '../../../src/fitting/alignment';
import { MakeChoice } from '../../../src/fitting/transformers/choice/MakeChoice';
import { compareTransformers } from '../../../src/fitting/transformers/index';
import { only } from '../../support/at';

/**
 * `MakeChoice` collapses the several readings of a passage down to one.
 *
 * Neither half may splice out of the array it is walking. For the notes that is merely
 * expensive, an `indexOf` scan and a tail shift per note, quadratic in the score. For the pedals
 * it is wrong: splicing out of an array a `for…of` is iterating skips the element that slides
 * into the freed slot, so two adjacent pedals from the rejected source leave the second one
 * behind. See issue #49.
 */

const note = (id: string, source: string, velocity: number): AlignedNote => ({
  'xml:id': id,
  part: 1,
  staff: '1',
  layer: '1',
  date: 0,
  duration: 720,
  pitchname: 'c',
  accidentals: 0,
  octave: 4,
  'milliseconds.date': 0,
  'milliseconds.date.end': 1000,
  'midi.pitch': 60,
  velocity,
  source,
});

const pedal = (id: string, source: string): AlignedPedal => ({
  'xml:id': id,
  type: 'sustain',
  'milliseconds.date': 0,
  'milliseconds.date.end': 1000,
  source,
});

/** Call the protected `transform` method for testing */
const callTransform = (transformer: MakeChoice, msm: Alignment, mpm: Mpm) => {
  interface Transformable {
    transform(msm: Alignment, mpm: Mpm): void;
  }
  (transformer as unknown as Transformable).transform(msm, mpm);
};

test('the notes of the rejected reading are gone, the chosen one kept once', () => {
  const msm = new Alignment([note('a', 'take1', 40), note('b', 'take2', 90)]);

  callTransform(new MakeChoice({ scope: 'global', prefer: 'take2' }), msm, createMpm());

  expect(msm.allNotes).toHaveLength(1);
  expect(only(msm.allNotes, 'note').source).toBe('take2');
  expect(only(msm.allNotes, 'note').velocity).toBe(90);
});

test('a split preference takes the velocity from one reading and the timing from the other', () => {
  const msm = new Alignment([note('a', 'take1', 40), note('b', 'take2', 90)]);

  callTransform(
    new MakeChoice({
      scope: 'global',
      timing: 'take2',
      velocity: 'take1',
      pedalling: 'take2',
    }),
    msm,
    createMpm(),
  );

  expect(msm.allNotes).toHaveLength(1);
  expect(only(msm.allNotes, 'note').source).toBe('take2');
  expect(only(msm.allNotes, 'note').velocity).toBe(40);
});

test('adjacent pedals from the rejected reading are both dropped', () => {
  const msm = new Alignment();
  // The two 'take1' pedals are neighbours: splicing the first shifted the second into the slot
  // the iterator had just left, so it was never looked at.
  msm.pedals = [
    pedal('p1', 'take2'),
    pedal('p2', 'take1'),
    pedal('p3', 'take1'),
    pedal('p4', 'take2'),
  ];

  // The choice of the whole piece: one over a range decides only the presses sounding in it.
  callTransform(new MakeChoice({ scope: 'global', prefer: 'take2' }), msm, createMpm());

  expect(msm.pedals.map((p) => p['xml:id'])).toEqual(['p1', 'p4']);
});

/**
 * A choice over a range decides the pedalling there. Pedals have no date in the score, only each
 * reading's milliseconds, so the range is where each reading has its notes: here the bar from 720
 * to 1440, which take1 plays from 1000 ms and take2 from 1100 ms.
 */
describe('a choice of the pedalling over a range', () => {
  const at = (id: string, source: string, date: number, ms: number): AlignedNote => ({
    ...note(id, source, 40),
    date,
    'milliseconds.date': ms,
    'milliseconds.date.end': ms + 400,
  });
  const notes = (): AlignedNote[] =>
    [0, 720, 1440, 2160].flatMap((date, k) => [
      at(`n${String(k)}`, 'take1', date, 1000 * k),
      at(`n${String(k)}`, 'take2', date, 1000 * k + 100),
    ]);
  const press = (id: string, source: string, type: AlignedPedal['type'], from: number, to: number): AlignedPedal => ({
    'xml:id': id,
    type,
    'milliseconds.date': from,
    'milliseconds.date.end': to,
    source,
  });
  const ranged = (pedals?: AlignedPedal['type'][]): MakeChoice =>
    new MakeChoice({
      scope: 'global',
      from: 720,
      to: 1440,
      velocity: 'take1',
      timing: 'take1',
      pedalling: 'take2',
      ...(pedals && { pedals }),
    });
  const whole = new MakeChoice({ scope: 'global', prefer: 'take1' });
  const run = (msm: Alignment, ...calls: MakeChoice[]): string[] => {
    for (const call of [...calls].sort(compareTransformers)) callTransform(call, msm, createMpm());
    return msm.pedals.map((p) => `${p['xml:id']} ${p.source ?? ''}`).sort();
  };

  test('takes the preferred reading’s presses sounding there, and the rest from the whole piece’s choice', () => {
    const msm = new Alignment(notes());
    msm.pedals = [
      press('before', 'take1', 'sustain', 0, 500),
      press('before', 'take2', 'sustain', 100, 600),
      press('there', 'take1', 'sustain', 1200, 1500),
      press('there', 'take2', 'sustain', 1300, 1700),
      press('after', 'take1', 'sustain', 2500, 2900),
      press('after', 'take2', 'sustain', 2600, 3000),
    ];
    expect(run(msm, whole, ranged())).toEqual(['after take1', 'before take1', 'there take2']);
  });

  test('runs before the choice of the whole piece, whatever order the calls were made in', () => {
    expect([whole, ranged()].sort(compareTransformers)[0]).not.toBe(whole);
    expect(ranged().precedence()).toBeLessThan(whole.precedence());
  });

  test('takes one press for another where the two readings release it apart', () => {
    // pressed before the range by both, released in it by take2 only: the same press
    const msm = new Alignment(notes());
    msm.pedals = [press('held', 'take1', 'soft', 0, 800), press('held', 'take2', 'soft', 100, 1500)];
    expect(run(msm, whole, ranged())).toEqual(['held take2']);
  });

  test('decides the pedals it names alone, leaving the other to the whole piece’s choice', () => {
    const msm = new Alignment(notes());
    msm.pedals = [
      press('soft', 'take1', 'soft', 1200, 1500),
      press('soft', 'take2', 'soft', 1300, 1700),
      press('sustain', 'take1', 'sustain', 1200, 1500),
      press('sustain', 'take2', 'sustain', 1300, 1700),
    ];
    expect(run(msm, whole, ranged(['soft']))).toEqual(['soft take2', 'sustain take1']);
  });

  test('marks the presses it takes, and only those', () => {
    const msm = new Alignment(notes());
    msm.pedals = [press('there', 'take2', 'sustain', 1300, 1700), press('after', 'take2', 'sustain', 2600, 3000)];
    callTransform(ranged(), msm, createMpm());
    expect(msm.pedals.map((p) => [p['xml:id'], p.chosen ?? false])).toEqual([
      ['there', true],
      ['after', false],
    ]);
  });
});
