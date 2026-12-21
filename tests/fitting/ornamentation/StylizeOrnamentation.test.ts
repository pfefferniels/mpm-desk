import { describe, expect, test } from 'vitest';
import { Alignment } from '../../../src/fitting/alignment';
import {
  FrameDomain,
  type Fields,
  Mpm,
  NoteOffShift,
  type OrnamentFit,
  createMpm,
  exportMPM,
  fillInAt,
  getDefinitions,
  getInstructions,
  setOrnamentFit,
} from '../../../src/fitting/instructions/index';
import {
  StylizeOrnamentation,
  ornamentStylesOf,
} from '../../../src/fitting/transformers/index';
import { validate } from '../../../src/fitting/transformers/Order';
import { call } from '../../../src/fitting/calls';
import { only } from '../../support/at';

/** `StylizeOrnamentation` moves an ornament's fitted fields into an `<ornamentDef>` it names. */

const tolerances = { tickTolerance: 10, gradientTolerance: 0.1, intensityTolerance: 0.3 };

const run = (mpm: Mpm) =>
  StylizeOrnamentation.run(
    tolerances,
    new Alignment([], [{ date: 0, numerator: 4, denominator: 4 }]),
    mpm,
  );

const defNames = (mpm: Mpm) =>
  getDefinitions(mpm, 'ornamentDef', 'global').map((def) => def.name);

const ornaments = (mpm: Mpm) => getInstructions(mpm, 'ornament', 'global');

/**
 * An `<ornament>` as the fitters leave it: the instruction through `fillInAt`, and the frame, ramp
 * and intensity in its provisional def.
 */
const insertOrnament = (
  mpm: Mpm,
  options: Fields<'ornament'>,
  fit: OrnamentFit,
) => {
  const ornament = fillInAt(mpm, 'ornament', 'global', options);
  setOrnamentFit(mpm, ornament, fit);
  return ornament;
};

/** The one `<temporalSpread>` the document is written with. */
const writtenSpread = (mpm: Mpm) => {
  const document = new DOMParser().parseFromString(exportMPM(mpm), 'application/xml');
  return only([...document.getElementsByTagName('temporalSpread')], 'temporalSpread');
};

describe('an ornament and its definition do not come apart (#28)', () => {
  test('an ornament with a ramp and no roll still gets a definition', () => {
    const mpm = createMpm();
    for (const date of [0, 1440]) {
      insertOrnament(
        mpm,
        { id: `orn_${date}`, date, nameRef: 'neutralArpeggio', scale: 25 },
        { transitionFrom: -1, transitionTo: 0 },
      );
    }

    run(mpm);

    // `InsertDynamicsGradient` fits exactly this shape, and clustering keys on the frame
    const defs = getDefinitions(mpm, 'ornamentDef', 'global');
    expect(defs).toHaveLength(1);
    expect(only(defs, 'ornamentDef').dynamicsGradients).toHaveLength(1);
    expect(only(defs, 'ornamentDef').dynamicsGradients?.[0]?.transitionFrom).toBeCloseTo(-1, 10);
    expect(only(defs, 'ornamentDef').dynamicsGradients?.[0]?.transitionTo).toBeCloseTo(0, 10);
    expect(only(defs, 'ornamentDef').temporalSpreads).toBeUndefined();

    for (const ornament of ornaments(mpm)) {
      expect(ornament.nameRef).toBe(only(defs, 'ornamentDef').name);
    }
  });

  test('every @name.ref a run writes resolves to a definition it wrote', () => {
    const mpm = createMpm();
    // A mixture: two rolls that cluster, and one ramp-only.
    for (const date of [0, 1440]) {
      insertOrnament(
        mpm,
        { id: `roll_${date}`, date, nameRef: 'neutralArpeggio', scale: 25 },
        {
          frameStart: -360,
          frameLength: 720,
          frameDomain: FrameDomain.Ticks,
          intensity: 1,
          noteOffShift: NoteOffShift.False,
          transitionFrom: -1,
          transitionTo: 0,
        },
      );
    }
    insertOrnament(
      mpm,
      { id: 'ramp_only', date: 2880, nameRef: 'neutralArpeggio', scale: 12 },
      { transitionFrom: 0, transitionTo: -1 },
    );

    run(mpm);

    const written = new Set(defNames(mpm));
    for (const ornament of ornaments(mpm)) {
      const reference = ornament.nameRef;
      expect(written.has(reference), `${ornament.id} names ${reference}`).toBe(true);
    }
  });

  test('a gradient is kept when transition.to is 0, which is a legal end (#46)', () => {
    const mpm = createMpm();
    insertOrnament(
      mpm,
      { id: 'crescendo', date: 0, nameRef: 'neutralArpeggio', scale: 25 },
      {
        frameStart: -360,
        frameLength: 720,
        frameDomain: FrameDomain.Ticks,
        intensity: 1,
        noteOffShift: NoteOffShift.False,
        // The end of `InsertDynamicsGradient`'s own default crescendo.
        transitionFrom: -1,
        transitionTo: 0,
      },
    );

    run(mpm);

    const defs = getDefinitions(mpm, 'ornamentDef', 'global');
    expect(defs).toHaveLength(1);
    expect(only(defs, 'ornamentDef').dynamicsGradients).toHaveLength(1);
    expect(only(defs, 'ornamentDef').dynamicsGradients?.[0]?.transitionTo).toBe(0);
  });
});

describe('the definition it writes', () => {
  test('states its frame in MPM v3 notation, each value with its unit', () => {
    const mpm = createMpm();
    for (const date of [0, 1440]) {
      insertOrnament(
        mpm,
        { id: `roll_${date}`, date, nameRef: 'neutralArpeggio', scale: 25 },
        { frameStart: -40, frameLength: 120, frameDomain: FrameDomain.Milliseconds },
      );
    }

    run(mpm);

    only(getDefinitions(mpm, 'ornamentDef', 'global'), 'ornamentDef');
    const spread = writtenSpread(mpm);
    expect(spread.getAttribute('frame.offset')).toBe('-40ms');
    expect(spread.getAttribute('frameLength')).toBe('120ms');
    expect(spread.getAttribute('frame.start')).toBeNull();
    expect(spread.getAttribute('time.unit')).toBeNull();
  });

  /** The hinge's ms-to-ticks round trip leaves a roll a few 1e-9 ticks off its beat. */
  test('writes float noise around zero as zero, which the v3 grammar can read back', () => {
    const mpm = createMpm();
    insertOrnament(
      mpm,
      { id: 'roll', date: 0, nameRef: 'neutralArpeggio', scale: 25 },
      { frameStart: 7.34871719032526e-9, frameLength: 96, frameDomain: FrameDomain.Ticks },
    );

    run(mpm);

    only(getDefinitions(mpm, 'ornamentDef', 'global'), 'ornamentDef');
    const spread = writtenSpread(mpm);
    expect(spread.getAttribute('frame.offset')).toBe('0ticks');
    expect(spread.getAttribute('frameLength')).toBe('96ticks');
  });
});

describe('the styles it previews', () => {
  test('say which unit the frames are in, each once', () => {
    const mpm = createMpm();
    const frames = [
      { date: 0, frameDomain: FrameDomain.Ticks },
      { date: 720, frameDomain: FrameDomain.Ticks },
      { date: 1440, frameDomain: FrameDomain.Milliseconds },
    ];
    for (const { date, frameDomain } of frames) {
      insertOrnament(
        mpm,
        { id: `roll_${date}`, date, nameRef: 'neutralArpeggio', scale: 25 },
        { frameStart: -40, frameLength: 120, frameDomain },
      );
    }

    const styles = ornamentStylesOf(tolerances, mpm, 'global');

    expect(styles.points).toHaveLength(3);
    expect([...styles.units].sort()).toEqual([FrameDomain.Milliseconds, FrameDomain.Ticks]);
  });
});

/** Either fitter's provisional def is enough to stylize. */
describe('what a chain needs before it can stylize', () => {
  test.each([
    [
      'rolls',
      () =>
        call('InsertTemporalSpread', {
          scope: 'global',
          placement: 'estimate',
          durationThreshold: 35,
          noteOffShiftTolerance: 500,
        }),
    ],
    [
      'gradients',
      () =>
        call('InsertDynamicsGradient', {
          scope: 'global',
          crescendo: { from: -1, to: 0 },
          decrescendo: { from: 0, to: -1 },
          sortVelocities: false,
        }),
    ],
    ['grace figures', () => call('InsertTemporalSpread', { scope: 'global', graces: 'all' })],
  ])('%s alone will do', (_, fitter) => {
    expect(
      validate([
        fitter(),
        call('TranslatePhysicalTimeToTicks', {}),
        call('StylizeOrnamentation', tolerances),
      ]),
    ).toEqual([]);
  });
});
