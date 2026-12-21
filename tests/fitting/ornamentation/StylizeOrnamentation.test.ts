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
  InsertDynamicsGradient,
  InsertTemporalSpread,
  StylizeOrnamentation,
  TranslatePhysicalTimeToTicks,
} from '../../../src/fitting/transformers/index';
import { validate } from '../../../src/fitting/transformers/Order';
import { only } from '../../support/at';

/**
 * `StylizeOrnamentation` moves the def fields an ornament was fitted with into an
 * `<ornamentDef>` and points the ornament at it. The failure mode this file pins is the one in
 * issue #28: the two halves coming apart, so that the map names a definition that was never
 * written and the ornament has been emptied of the fields that would have described it.
 *
 * These drive the transformer directly with ornaments already in the MPM, because that is where
 * the fitters leave them and the shapes below are ones the ordinary chain no longer produces.
 */

const callTransform = (transformer: StylizeOrnamentation, msm: Alignment, mpm: Mpm) => {
  interface Transformable {
    transform(msm: Alignment, mpm: Mpm): void;
  }
  (transformer as unknown as Transformable).transform(msm, mpm);
};

const run = (mpm: Mpm) =>
  callTransform(
    new StylizeOrnamentation({
      tickTolerance: 10,
      gradientTolerance: 0.1,
      intensityTolerance: 0.3,
    }),
    new Alignment([], [{ date: 0, numerator: 4, denominator: 4 }]),
    mpm,
  );

const defNames = (mpm: Mpm) =>
  getDefinitions(mpm, 'ornamentDef', 'global').map((def) => def.name);

const ornaments = (mpm: Mpm) => getInstructions(mpm, 'ornament', 'global');

/**
 * An `<ornament>` as the fitters leave it — in the two goes it takes to write one.
 *
 * What MPM lets the instruction say goes through `fillInAt`, which is what the fitters
 * themselves write through; the frame, the ramp and the intensity are `<ornamentDef>` fields with
 * no place on an `<ornament>`, so they are kept in the ornament's provisional def for
 * `StylizeOrnamentation` to collect. Both halves are the fixture, and a test that stated only
 * the first would describe an ornament nothing had fitted.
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

    // `InsertDynamicsGradient` fits exactly this shape. Clustering keys on the frame, so
    // these used to fall out of it and keep pointing at a name no definition carried.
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

  /**
   * The hinge's ms-to-ticks round trip leaves a roll that began on its beat a few 1e-9 ticks off
   * it. Written as is, that is `7.3e-9ticks`, which the v3 grammar refuses, so every later parse
   * logged an error and dropped the attribute.
   */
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
  /**
   * The Styles desk labels its axes and its frame tolerance from this. It said milliseconds for
   * frames the hinge had put into ticks, which is every frame of a chain a tempo covers.
   */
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

    const styles = new StylizeOrnamentation().stylesOf(mpm, 'global');

    expect(styles.points).toHaveLength(3);
    expect([...styles.units].sort()).toEqual([FrameDomain.Milliseconds, FrameDomain.Ticks]);
  });
});

/**
 * Two fitters write a provisional def for this to collect, one of them for a roll and for a
 * grace figure, and any one of the three is enough to stylize. It used to `require` both fitters
 * by name, which asks for both: a chain could not stylize its rolls, or its grace figures,
 * without also fitting a gradient.
 */
describe('what a chain needs before it can stylize', () => {
  test.each([
    ['rolls', () => new InsertTemporalSpread()],
    ['gradients', () => new InsertDynamicsGradient()],
    ['grace figures', () => new InsertTemporalSpread({ scope: 'global', graces: 'all' })],
  ])('%s alone will do', (_, fitter) => {
    expect(
      validate([fitter(), new TranslatePhysicalTimeToTicks(), new StylizeOrnamentation()]),
    ).toEqual([]);
  });
});
