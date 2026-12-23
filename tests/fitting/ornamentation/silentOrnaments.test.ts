import { describe, expect, test } from 'vitest';
import {
  FrameDomain,
  Mpm,
  NoteOffShift,
  type OrnamentFit,
  type Scope,
  createMpm,
  silentOrnaments,
} from '../../../src/fitting/instructions/index';
import { StylizeOrnamentation } from '../../../src/fitting/transformers/index';
import { inCommonTime } from '../../support/alignment';
import { insertOrnament } from '../../support/mpm';

/** `silentOrnaments` names ornaments whose `@name.ref` reaches no `<ornamentDef>`. */

const stylize = (mpm: Mpm) =>
  StylizeOrnamentation.run(
    {
      tickTolerance: 10,
      gradientTolerance: 0.1,
      intensityTolerance: 0.3,
    },
    inCommonTime(),
    mpm,
  );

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

    // Each part's definitions are written into that part's own `<header>`
    stylize(mpm);

    expect(silentOrnaments(mpm, 0)).toHaveLength(0);
  });
});
