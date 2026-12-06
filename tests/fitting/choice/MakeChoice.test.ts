import { describe, expect, test } from 'vitest';
import { Mpm, createMpm } from '../../../src/fitting/instructions/index';
import { Alignment, type AlignedGrace, type AlignedNote, type AlignedPedal } from '../../../src/fitting/alignment';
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

/**
 * A choice of one aspect: the velocity, the timing or the pedalling of a reading, each on its own,
 * so the three can come from different readings over different stretches. Four notes a bar apart,
 * each read by both takes: take1 softer and earlier, take2 louder and 100 ms later.
 */
describe('a choice of one aspect', () => {
  const row = (k: number, source: string): AlignedNote => ({
    ...note(`n${String(k)}`, source, source === 'take1' ? 40 + k : 90 + k),
    date: 720 * k,
    'milliseconds.date': 1000 * k + (source === 'take2' ? 100 : 0),
    'milliseconds.date.end': 1000 * k + 400 + (source === 'take2' ? 100 : 0),
  });
  const notes = (): AlignedNote[] => [0, 1, 2, 3].flatMap((k) => [row(k, 'take1'), row(k, 'take2')]);
  const choice = (
    prefer: string,
    aspect: 'velocity' | 'timing' | 'pedalling',
    range?: { from: number; to: number },
  ): MakeChoice =>
    new MakeChoice(range ? { scope: 'global', prefer, aspect, ...range } : { prefer, aspect });
  const run = (msm: Alignment, ...calls: MakeChoice[]): Alignment => {
    for (const call of [...calls].sort(compareTransformers)) callTransform(call, msm, createMpm());
    return msm;
  };
  /** Each note as the chain left it: the take its timing is from, and its velocity. */
  const played = (msm: Alignment): string[] =>
    msm.allNotes
      .map((n) => `${n['xml:id']} ${n.source ?? ''} ${String(n.velocity)}`)
      .sort();

  test('of the velocity keeps every reading, each at the preferred one’s velocity', () => {
    const msm = run(new Alignment(notes()), choice('take2', 'velocity'));
    expect(msm.allNotes).toHaveLength(8);
    expect(new Set(msm.allNotes.map((n) => n.velocity))).toEqual(new Set([90, 91, 92, 93]));
    expect(msm.allNotes.every((n) => n.velocitySource === 'take2')).toBe(true);
    // Nothing has been taken to play yet: the readings still stand side by side.
    expect(msm.unchosenNotes()).toBe(4);
  });

  test('of the timing keeps one row of each note, at its own velocity where no velocity was chosen', () => {
    const msm = run(new Alignment(notes()), choice('take1', 'timing'));
    expect(played(msm)).toEqual(['n0 take1 40', 'n1 take1 41', 'n2 take1 42', 'n3 take1 43']);
  });

  test('takes the velocity of one reading and the timing of another, whichever was made first', () => {
    const expected = ['n0 take1 90', 'n1 take1 91', 'n2 take1 92', 'n3 take1 93'];
    expect(played(run(new Alignment(notes()), choice('take2', 'velocity'), choice('take1', 'timing')))).toEqual(expected);
    expect(played(run(new Alignment(notes()), choice('take1', 'timing'), choice('take2', 'velocity')))).toEqual(expected);
  });

  test('takes a velocity from a reading that a choice of timing over the stretch already set aside', () => {
    // The timing over bars 0–1 runs first, by its `from`, and keeps take1's rows there; the
    // velocity over bars 1–2 then finds take2's velocity of n1 on what was set aside.
    const msm = run(
      new Alignment(notes()),
      choice('take1', 'timing', { from: 0, to: 720 }),
      choice('take2', 'velocity', { from: 720, to: 1440 }),
      choice('take1', 'timing'),
    );
    expect(played(msm)).toEqual(['n0 take1 40', 'n1 take1 91', 'n2 take1 92', 'n3 take1 43']);
  });

  test('of a stretch decides there, and the choice of the whole piece the rest', () => {
    const msm = run(
      new Alignment(notes()),
      choice('take1', 'velocity'),
      choice('take2', 'velocity', { from: 720, to: 1440 }),
      choice('take2', 'timing'),
    );
    expect(played(msm)).toEqual(['n0 take2 40', 'n1 take2 91', 'n2 take2 92', 'n3 take2 43']);
  });

  test('of the whole piece’s timing leaves a choice of the whole piece’s velocity to decide', () => {
    // The old three-reading form, which the dialog wrote: one call, all three named.
    const msm = run(
      new Alignment(notes()),
      new MakeChoice({ velocity: 'take2', timing: 'take1', pedalling: 'take1' }),
    );
    expect(played(msm)).toEqual(['n0 take1 90', 'n1 take1 91', 'n2 take1 92', 'n3 take1 93']);
  });

  test('stands narrower over wider and one aspect over all three, whatever order they were made in', () => {
    const whole = new MakeChoice({ prefer: 'take1' });
    const wholeTiming = choice('take1', 'timing');
    const wholeVelocity = choice('take1', 'velocity');
    const wholePedalling = choice('take1', 'pedalling');
    const ranged = new MakeChoice({ scope: 'global', prefer: 'take2', from: 0, to: 720 });
    const rangedVelocity = choice('take2', 'velocity', { from: 0, to: 720 });
    const order = [whole, wholeTiming, wholeVelocity, ranged, rangedVelocity].sort(compareTransformers);
    expect(order.slice(0, 2)).toEqual([rangedVelocity, ranged]);
    expect(order.at(-1)).toBe(whole);
    expect(wholeVelocity.precedence()).toBeLessThan(wholeTiming.precedence());
    expect(wholePedalling.precedence()).toBeLessThan(wholeTiming.precedence());
  });

  describe('of the pedalling', () => {
    const press = (id: string, source: string, from: number, to: number): AlignedPedal => ({
      'xml:id': id,
      type: 'soft',
      'milliseconds.date': from,
      'milliseconds.date.end': to,
      source,
    });
    const pedalled = (): Alignment => {
      const msm = new Alignment(notes());
      msm.pedals = [
        press('before', 'take1', 0, 500),
        press('before', 'take2', 100, 600),
        press('there', 'take1', 1200, 1500),
        press('there', 'take2', 1300, 1700),
      ];
      return msm;
    };
    const pressed = (msm: Alignment): string[] =>
      msm.pedals.map((p) => `${p['xml:id']} ${p.source ?? ''}`).sort();

    test('is taken with the timing of the whole piece, where no choice of the pedalling took it', () => {
      expect(pressed(run(pedalled(), choice('take2', 'timing')))).toEqual(['before take2', 'there take2']);
      expect(
        pressed(run(pedalled(), choice('take2', 'timing'), choice('take1', 'pedalling', { from: 720, to: 1440 }))),
      ).toEqual(['before take2', 'there take1']);
      expect(pressed(run(pedalled(), choice('take2', 'timing'), choice('take1', 'pedalling')))).toEqual([
        'before take1',
        'there take1',
      ]);
    });

    test('is not taken with the timing of a stretch', () => {
      const msm = run(pedalled(), choice('take2', 'timing', { from: 720, to: 1440 }));
      expect(msm.pedals).toHaveLength(4);
    });

    test('of a stretch finds where a reading had it after a choice of timing there kept the other', () => {
      // The timing of bars 0–2 runs first, by its `from`, and leaves take2 no row of the notes the
      // pedalling is chosen over: where take2 had them is only on what it set aside.
      const msm = run(
        pedalled(),
        choice('take1', 'timing', { from: 0, to: 1440 }),
        choice('take2', 'pedalling', { from: 720, to: 1440 }),
        choice('take1', 'timing'),
      );
      expect(pressed(msm)).toEqual(['before take1', 'there take2']);
    });

    test('leaves the notes as they are', () => {
      const msm = run(pedalled(), choice('take2', 'pedalling'));
      expect(msm.allNotes).toHaveLength(8);
      expect(msm.allNotes.every((n) => n.velocitySource === undefined)).toBe(true);
    });
  });

  test('of the velocity takes a grace note’s from the reading, as a score note’s', () => {
    const grace = (source: string, velocity: number): AlignedGrace => ({
      'xml:id': 'g',
      group: 'grp',
      principal: 'n1',
      tied: false,
      part: 1,
      date: 720,
      slot: 0,
      'midi.pitch': 62,
      pitchname: 'd',
      accidentals: 0,
      'milliseconds.date': 900,
      'milliseconds.date.end': 950,
      velocity,
      source,
    });
    const msm = new Alignment(notes());
    msm.graces = [grace('take1', 30), grace('take2', 70)];
    run(msm, choice('take1', 'timing'), choice('take2', 'velocity'));
    expect(msm.graces.map((g) => `${g.source ?? ''} ${String(g.velocity)}`)).toEqual(['take1 70']);
  });
});
