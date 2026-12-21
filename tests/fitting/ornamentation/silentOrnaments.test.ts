import { describe, expect, test } from 'vitest';
import { Alignment } from '../../../src/fitting/alignment';
import {
  FrameDomain,
  type Fields,
  Mpm,
  NoteOffShift,
  type OrnamentFit,
  type Scope,
  createMpm,
  fillInAt,
  setOrnamentFit,
  silentOrnaments,
} from '../../../src/fitting/instructions/index';
import { StylizeOrnamentation } from '../../../src/fitting/transformers/index';

/**
 * `silentOrnaments` says which ornaments the renderer will pass over, and the claim it makes is
 * about espressivo rather than about this application: an `<ornament>` whose `@name.ref` reaches
 * no `<ornamentDef>` sounds as nothing. These tests put it either side of the transformer that
 * writes the definitions, because that is the transition the readouts in the bar are there to
 * report — an ornament a desk has fitted but nothing has stylized.
 */

const callTransform = (transformer: StylizeOrnamentation, msm: Alignment, mpm: Mpm) => {
  interface Transformable {
    transform(msm: Alignment, mpm: Mpm): void;
  }
  (transformer as unknown as Transformable).transform(msm, mpm);
};

const stylize = (mpm: Mpm) =>
  callTransform(
    new StylizeOrnamentation({
      tickTolerance: 10,
      gradientTolerance: 0.1,
      intensityTolerance: 0.3,
    }),
    new Alignment([], [{ date: 0, numerator: 4, denominator: 4 }]),
    mpm,
  );

/** An `<ornament>` with what the fitters measured for it, in a provisional def no style reaches. */
const insertOrnament = (
  mpm: Mpm,
  scope: Scope,
  options: Fields<'ornament'>,
  fit: OrnamentFit,
) => {
  const ornament = fillInAt(mpm, 'ornament', scope, options);
  setOrnamentFit(mpm, ornament, fit);
  return ornament;
};

const roll = {
  frameStart: -360,
  frameLength: 720,
  frameDomain: FrameDomain.Ticks,
  intensity: 1,
  noteOffShift: NoteOffShift.False,
  transitionFrom: -1,
  transitionTo: 0,
} satisfies OrnamentFit;

const ids = (mpm: Mpm, scope?: Scope) => silentOrnaments(mpm, scope).map((o) => o.id);

describe('the ornaments the renderer passes over', () => {
  test('a fitted ornament is silent until it is stylized', () => {
    const mpm = createMpm();
    insertOrnament(mpm, 'global', { id: 'roll', date: 0, nameRef: 'neutralArpeggio' }, roll);

    // `neutralArpeggio` names no definition.
    expect(ids(mpm)).toEqual(['roll']);

    stylize(mpm);

    expect(silentOrnaments(mpm)).toHaveLength(0);
  });

  test('a scope is answered for on its own', () => {
    const mpm = createMpm();
    insertOrnament(mpm, 'global', { id: 'shared', date: 0, nameRef: 'neutralArpeggio' }, roll);
    insertOrnament(mpm, 0, { id: 'first_part', date: 0, nameRef: 'neutralArpeggio' }, roll);

    expect(ids(mpm, 0)).toEqual(['first_part']);
    expect(ids(mpm, 'global')).toEqual(['shared']);
    expect(ids(mpm)).toEqual(['shared', 'first_part']);
  });

  test('a definition in the part header resolves for that part', () => {
    const mpm = createMpm();
    insertOrnament(mpm, 0, { id: 'first_part', date: 0, nameRef: 'neutralArpeggio' }, roll);

    // `StylizeOrnamentation` walks every scope and writes each part's definitions into that
    // part's own `<header>`. Resolution has to reach them there, not only in the global one.
    stylize(mpm);

    expect(silentOrnaments(mpm, 0)).toHaveLength(0);
  });
});
