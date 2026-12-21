import { describe, expect, test } from 'vitest';
import { performMsmToData } from 'espressivo';
import { Alignment } from '../../../src/fitting/alignment';
import {
  FrameDomain,
  type Fields,
  type Mpm,
  NoteOffShift,
  type OrnamentFit,
  type Scope,
  createMpm,
  exportMPM,
  fillInAt,
  getInstructions,
  insertInstruction,
  ornamentFitOf,
  setOrnamentFit,
} from '../../../src/fitting/instructions/index';
import { TranslatePhysicalTimeToTicks } from '../../../src/fitting/transformers/tempo/TranslatePhysicalTimeToTicks';
import { StylizeOrnamentation } from '../../../src/fitting/transformers/ornamentation/StylizeOrnamentation';
import { deriveResidual } from '../../../src/fitting/residual';

/** A simple MSM note, position and duration in wholes (0.25 is a quarter). */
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

/** Call the protected `transform` method for testing */
const callTransform = (transformer: TranslatePhysicalTimeToTicks, msm: Alignment, mpm: Mpm) => {
  interface Transformable {
    transform(msm: Alignment, mpm: Mpm): void;
  }
  (transformer as unknown as Transformable).transform(msm, mpm);
};

const msmFixture = new Alignment(
  [
    {
      ...generateNote(0, 0.5), // half note ...
      'milliseconds.date': 0,
      'milliseconds.date.end': 2000, // lasting 2000 ms (i.e. 60bpm)
      velocity: 100,
    },
    {
      ...generateNote(0.5, 0.25), // quarter note ...
      'milliseconds.date': 2000,
      'milliseconds.date.end': 3000, // lasting 1000 ms (i.e. 60bpm too)
      velocity: 100,
    },
    {
      ...generateNote(0.75, 0.25),
      'milliseconds.date': 3000,
      'milliseconds.date.end': 4000,
      velocity: 100,
    },
  ],
  [{ date: 0, numerator: 4, denominator: 4 }],
);

test('at 60bpm a recorded onset lands on the tick the beat length implies', () => {
  const mpm = createMpm();
  insertInstruction(mpm, 'tempo', 'global', {
    id: 'tempo_el',
    bpm: 60,
    beatLength: 0.25,
    date: 0,
  });

  const residual = deriveResidual(msmFixture, mpm);

  expect(residual.notes.map((n) => n.tickDate)).toEqual([0, 1440, 2160]);
});

test('it translates existing physical modifiers into tick modifiers', () => {
  // At 60 bpm with beatLength 0.25 a quarter (720 ticks) lasts 1000 ms: 0.72 ticks per ms
  const msm = new Alignment(
    [
      {
        ...generateNote(0, 0.25),
        'milliseconds.date': 0,
        'milliseconds.date.end': 1000,
        velocity: 100,
      },
      {
        ...generateNote(0.25, 0.25),
        'milliseconds.date': 1000,
        'milliseconds.date.end': 2000,
        velocity: 100,
      },
      {
        ...generateNote(0.5, 0.25),
        'milliseconds.date': 2000,
        'milliseconds.date.end': 3000,
        velocity: 100,
      },
    ],
    [{ date: 0, numerator: 4, denominator: 4 }],
  );

  const mpm = createMpm();
  insertInstruction(mpm, 'tempo', 'global', {
    date: 0,
    id: 'tempo_1',
    beatLength: 0.25,
    bpm: 60,
  });

  // The frame is in the ornament's provisional def, as `InsertTemporalSpread` writes it
  const physicalArpeggios: [Fields<'ornament'>, OrnamentFit][] = [
    [
      { date: 720, id: 'ornament_720', noteOrder: 'ascending pitch', nameRef: 'arpeggio' },
      { frameStart: -50, frameLength: 100, frameDomain: FrameDomain.Milliseconds },
    ],
    [
      { date: 1440, id: 'ornament_1440', noteOrder: 'ascending pitch', nameRef: 'arpeggio' },
      { frameStart: -25, frameLength: 50, frameDomain: FrameDomain.Milliseconds },
    ],
  ];
  for (const [options, fit] of physicalArpeggios) {
    setOrnamentFit(mpm, fillInAt(mpm, 'ornament', 'global', options), fit);
  }

  const translate = new TranslatePhysicalTimeToTicks({
    translatePhysicalModifiers: true,
  });
  callTransform(translate, msm, mpm);

  const fits = getInstructions(mpm, 'ornament', 'global').map((arpeggio) =>
    ornamentFitOf(mpm, arpeggio),
  );
  expect(fits.every((fit) => fit.frameDomain === FrameDomain.Ticks)).toBeTruthy();
  expect(fits.map((d) => d.frameStart)).toEqual([-36, -18]);
  expect(fits.map((d) => d.frameLength)).toEqual([72, 36]);
});

/**
 * A frame is asserted through the render. Each case has two tempi meeting on tick 1440, the
 * first ending at 2400 ms where the recording has the boundary note at 2000.
 */
describe('a frame in ticks plays back as it was measured in milliseconds', () => {
  const QUARTER = 720;
  const SLOW = 50; // 1200 ms a quarter
  const QUICK = 60000 / 700; // 700 ms a quarter

  const recorded = (id: string, date: number, ms: number, pitch = 60) => ({
    ...generateNote(date / (4 * QUARTER), 0.25),
    'xml:id': id,
    'midi.pitch': pitch,
    'milliseconds.date': ms,
    'milliseconds.date.end': ms + 500,
    velocity: 60,
  });

  /** The first tempo from tick 0, constant or easing off to 40, and the quick one from 1440. */
  const twoTempi = (first: Partial<Fields<'tempo'>> = {}) => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', { id: 'slow', date: 0, bpm: SLOW, beatLength: 0.25, ...first });
    insertInstruction(mpm, 'tempo', 'global', { id: 'quick', date: 2 * QUARTER, bpm: QUICK, beatLength: 0.25 });
    return mpm;
  };

  /** An `<ornament>` with a millisecond frame in its provisional def, as the fitters leave one. */
  const park = (
    mpm: Mpm,
    options: Fields<'ornament'>,
    start: number,
    length: number,
    scope: Scope = 'global',
  ) => {
    setOrnamentFit(mpm, fillInAt(mpm, 'ornament', scope, options), {
        frameStart: start,
        frameLength: length,
      frameDomain: FrameDomain.Milliseconds,
      noteOffShift: NoteOffShift.Monophonic,
    });
  };

  /** The chain from the hinge on, and where the renderer then sounds each note, by id. */
  const perform = (msm: Alignment, mpm: Mpm, scope: Scope = 'global') => {
    callTransform(new TranslatePhysicalTimeToTicks(), msm, mpm);
    const fits = new Map(
      getInstructions(mpm, 'ornament', scope).map((o) => [o.id, ornamentFitOf(mpm, o)]),
    );
    (new StylizeOrnamentation() as unknown as { transform(msm: Alignment, mpm: Mpm): void }).transform(
      msm,
      mpm,
    );
    const onsets = new Map(
      performMsmToData({ msm: msm.serializeScore() ?? '', mpm: exportMPM(mpm) })
        .parts.flatMap((part) => part.notes)
        .map((note) => [note.ornamentSource ?? note.id, note.milliseconds.date]),
    );
    return { fits, at: (id: string) => onsets.get(id) ?? NaN };
  };

  // The renderer times a chord on a `<tempo>`'s date, and the roll's notes, by the tempo before it
  test('a roll on a tempo boundary, either side of the beat', () => {
    const msm = new Alignment(
      [
        recorded('a', 0, 0),
        recorded('b', QUARTER, 1000),
        recorded('low', 2 * QUARTER, 2000, 48),
        recorded('mid', 2 * QUARTER, 2000, 60),
        recorded('top', 2 * QUARTER, 2000, 72),
        recorded('d', 4 * QUARTER, 3400),
      ],
      [{ date: 0, numerator: 4, denominator: 4 }],
    );
    const mpm = twoTempi();
    park(mpm, { id: 'roll', date: 2 * QUARTER, nameRef: 'neutralArpeggio', noteOrder: 'ascending pitch' }, -100, 200);

    const { fits, at } = perform(msm, mpm);

    // 100 ms either side at 50 bpm, which is 0.6 ticks a millisecond.
    expect(fits.get('roll')).toMatchObject({ frameDomain: FrameDomain.Ticks });
    expect(fits.get('roll')?.frameStart).toBeCloseTo(-60, 6);
    expect(fits.get('roll')?.frameLength).toBeCloseTo(120, 6);
    expect(at('low') - at('mid')).toBeCloseTo(-100, 3);
    expect(at('top') - at('mid')).toBeCloseTo(100, 3);
  });

  // Each grace note is timed by the tempo at its tick: the principal 350 ms past the boundary,
  // the grace note 600 ms ahead of it, 250 ms of which are at the slow tempo.
  test('a grace figure that reaches back across a tempo boundary', () => {
    const msm = new Alignment(
      [
        recorded('a', 0, 0),
        recorded('b', QUARTER, 1000),
        recorded('x', 2 * QUARTER, 2000),
        recorded('p', 2.5 * QUARTER, 2350, 72),
        recorded('d', 4 * QUARTER, 3400),
      ],
      [{ date: 0, numerator: 4, denominator: 4 }],
    );
    const mpm = twoTempi();
    park(
      mpm,
      {
        id: 'figure',
        date: 2.5 * QUARTER,
        nameRef: 'neutralArpeggio',
        noteid: '#p',
        noteOrder: '#g #p',
        notes: [{ id: 'g', midiPitch: 74 }],
      },
      -600,
      600,
    );

    const { fits, at } = perform(msm, mpm);

    // 350 ms of the quick tempo is the 360 ticks back to the boundary, and 250 ms of the slow
    // one is 150 more.
    expect(fits.get('figure')?.frameStart).toBeCloseTo(-510, 6);
    expect(fits.get('figure')?.frameLength).toBeCloseTo(510, 6);
    expect(at('p') - at('g')).toBeCloseTo(600, 3);
  });

  // The tempo map starts later than the piece: nothing to measure the frame under
  test('a roll before the tempo map begins stays in milliseconds', () => {
    const msm = new Alignment(
      [
        recorded('low', 0, 0, 48),
        recorded('top', 0, 0, 72),
        recorded('b', 2 * QUARTER, 2000),
        recorded('d', 4 * QUARTER, 3400),
      ],
      [{ date: 0, numerator: 4, denominator: 4 }],
    );
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', { id: 'late', date: 2 * QUARTER, bpm: QUICK, beatLength: 0.25 });
    park(mpm, { id: 'roll', date: 0, nameRef: 'neutralArpeggio', noteOrder: 'ascending pitch' }, 0, 150);

    const { fits, at } = perform(msm, mpm);

    expect(fits.get('roll')).toMatchObject({
      frameStart: 0,
      frameLength: 150,
      frameDomain: FrameDomain.Milliseconds,
    });
    expect(at('top') - at('low')).toBeCloseTo(150, 3);
  });

  // The renderer cannot time a note an ornament moves before the start of its chord's
  // transition, so such a frame stays in milliseconds, added after the tempo map.
  test('a roll that begins before the transition its chord lies in stays in milliseconds', () => {
    const msm = new Alignment(
      [
        recorded('a', 0, 0),
        recorded('b', 0.25 * QUARTER, 300),
        recorded('low', 0.25 * QUARTER, 300, 48),
        recorded('d', 2 * QUARTER, 2000),
        recorded('e', 4 * QUARTER, 3400),
      ],
      [{ date: 0, numerator: 4, denominator: 4 }],
    );
    const mpm = twoTempi({ transitionTo: 40, meanTempoAt: 0.4 });
    // A quarter of a beat in, the roll begins 400 ms ahead: before the tempo does.
    park(mpm, { id: 'roll', date: 0.25 * QUARTER, nameRef: 'neutralArpeggio', noteOrder: 'ascending pitch' }, -400, 400);

    const { fits, at } = perform(msm, mpm);

    expect(fits.get('roll')).toMatchObject({
      frameStart: -400,
      frameLength: 400,
      frameDomain: FrameDomain.Milliseconds,
    });
    expect(at('b') - at('low')).toBeCloseTo(400, 3);
  });

  /** Each case renders an ornament under a rushing rubato of two quarters (intensity 0.6). */
  describe('under a rubato', () => {
    const rush = { id: 'rush', frameLength: 2 * QUARTER, intensity: 0.6, loop: false };

    const figure = (): Fields<'ornament'> => ({
      id: 'figure',
      date: 2.5 * QUARTER,
      nameRef: 'neutralArpeggio',
      noteid: '#p',
      noteOrder: '#g #p',
      notes: [{ id: 'g', midiPitch: 74 }],
    });

    const score = () =>
      new Alignment(
        [
          recorded('a', 0, 0),
          recorded('b', QUARTER, 1000),
          recorded('x', 2 * QUARTER, 2000),
          recorded('p', 2.5 * QUARTER, 2350, 72),
          recorded('d', 4 * QUARTER, 3400),
        ],
        [{ date: 0, numerator: 4, denominator: 4 }],
      );

    // In the global map each note is warped on its own, so the grace note is written where the
    // rushing warp lands it 300 ms before the principal.
    test('a grace figure in the global map is written where the warp lands it', () => {
      const mpm = twoTempi();
      insertInstruction(mpm, 'rubato', 'global', { ...rush, date: 2 * QUARTER });
      park(mpm, figure(), -300, 300);

      const { fits, at } = perform(score(), mpm);

      // 300 ms of the quick tempo is 308.6 ticks, which is what the frame was without the rubato.
      expect(fits.get('figure')?.frameStart).toBeGreaterThan(-300);
      expect(
        (fits.get('figure')?.frameStart ?? NaN) + (fits.get('figure')?.frameLength ?? NaN),
      ).toBeCloseTo(0, 6);
      expect(at('p') - at('g')).toBeCloseTo(300, 3);
    });

    // In a part's map the notes move with the principal, so the frame is the 300 ms in ticks
    test('a grace figure in a part\'s map moves with its principal', () => {
      const mpm = createMpm();
      insertInstruction(mpm, 'tempo', 0, { id: 'quick', date: 0, bpm: QUICK, beatLength: 0.25 });
      insertInstruction(mpm, 'rubato', 0, { ...rush, date: 2 * QUARTER });
      park(mpm, figure(), -300, 300, 0);

      const { fits, at } = perform(score(), mpm, 0);

      expect(fits.get('figure')?.frameStart).toBeCloseTo((-300 * 720) / 700, 6);
      expect(fits.get('figure')?.frameLength).toBeCloseTo((300 * 720) / 700, 6);
      expect(at('p') - at('g')).toBeCloseTo(300, 3);
    });

    // Under an easing tempo that is a slower place, so the same milliseconds are fewer ticks
    test('a roll is counted from where the rubato puts its chord', () => {
      const msm = new Alignment(
        [
          recorded('a', 0, 0),
          recorded('low', QUARTER, 1000, 48),
          recorded('top', QUARTER, 1000, 72),
          recorded('held', QUARTER, 1000, 60),
          recorded('d', 2 * QUARTER, 2000),
          recorded('e', 4 * QUARTER, 3400),
        ],
        [{ date: 0, numerator: 4, denominator: 4 }],
      );
      const mpm = twoTempi({ transitionTo: 40, meanTempoAt: 0.4 });
      insertInstruction(mpm, 'rubato', 'global', { ...rush, date: 0 });
      // Two of the chord's three notes are rolled; the third stays on the date and says where
      // the renderer has it.
      park(mpm, { id: 'roll', date: QUARTER, nameRef: 'neutralArpeggio', noteOrder: '#low #top' }, -100, 200);

      const { at } = perform(msm, mpm);

      expect(at('low') - at('held')).toBeCloseTo(-100, 3);
      expect(at('top') - at('held')).toBeCloseTo(100, 3);
    });
  });
});
