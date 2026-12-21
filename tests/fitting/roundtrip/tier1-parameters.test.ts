import { describe, expect, test } from 'vitest';
import { performMsmToData } from 'espressivo';
import {
  createMpm,
  exportMPM,
  getDefinitions,
  getInstructions,
} from '../../../src/fitting/instructions/index';
import { compareTransformers } from '../../../src/fitting/transformers/index';
import {
  InsertTempo,
  TranslatePhysicalTimeToTicks,
} from '../../../src/fitting/transformers/tempo/index';
import { InsertDynamics } from '../../../src/fitting/transformers/dynamics/index';
import { InsertArticulation } from '../../../src/fitting/transformers/articulation/InsertArticulation';
import { at, only } from '../../support/at';
import { buildScore, QUARTER } from './score';
import { truthMpm } from './truth';
import { roundTrip, notesOf } from './harness';
import { tierTwoCases } from './cases';

/** Tier 1: MPM parameters against the truth's, on identifiable cases, to name the wrong fitter. */

const caseNamed = (name: string) => tierTwoCases.find((spec) => spec.name === name)!;

describe('the dynamics fitter recovers its own curve', () => {
  test('a linear crescendo comes back with both boundary volumes', () => {
    const { fitted } = roundTrip(caseNamed('dynamics: linear crescendo 40 to 100'));
    const dynamics = getInstructions(fitted, 'dynamics', 'global').sort((a, b) => a.date - b.date);

    expect(dynamics.length).toBeGreaterThanOrEqual(2);
    expect(at(dynamics, 0, 'dynamics').volume as number).toBeCloseTo(40, 0);
    expect(at(dynamics, 0, 'dynamics').transitionTo as number).toBeCloseTo(100, 0);
  });

  test('a constant dynamic comes back flat, with no transition at all', () => {
    const { fitted } = roundTrip(caseNamed('dynamics: constant'));
    const dynamics = getInstructions(fitted, 'dynamics', 'global');

    expect(at(dynamics, 0, 'dynamics').volume as number).toBeCloseTo(70, 4);
    expect(at(dynamics, 0, 'dynamics').transitionTo).toBeUndefined();
  });
});

describe('the articulation fitter recovers its own ratios', () => {
  test('a uniform legato comes back as one def at that relativeDuration', () => {
    const { fitted } = roundTrip(caseNamed('articulation: one legato for every note'));
    const defs = getDefinitions(fitted, 'articulationDef', 'global');

    expect(defs).toHaveLength(1);
    expect(only(defs, 'articulationDef').relativeDuration).toBeCloseTo(1.3, 2);
  });

  /**
   * `relativeVelocity` is a factor on the velocity the dynamics curve prescribes, so with one unit
   * per note the round trip is exact.
   */
  test('per-note articulation units reproduce the performed velocity exactly (#23)', () => {
    const score = buildScore({ beats: 8 });
    const scoreXml = score.serialize()!;
    const scoreNotes = score.allNotes.map((note) => ({ id: note['xml:id'], date: note.date }));

    const truthXml = truthMpm(
      {
        tempo: [{ date: 0, bpm: 120 }],
        dynamics: [{ date: 0, volume: 64 }],
        articulation: {
          defs: [
            { name: 'loud', relativeVelocity: 1.4 },
            { name: 'soft', relativeVelocity: 0.7 },
          ],
          pattern: ['loud', 'soft'],
        },
      },
      scoreNotes,
    );

    const truthPerformance = performMsmToData({ msm: scoreXml, mpm: truthXml });
    const performed = buildScore({ beats: 8 });
    const byId = new Map(notesOf(truthPerformance).map((note) => [note.id, note]));
    for (const note of performed.allNotes) {
      const rendered = byId.get(note['xml:id'])!;
      note['milliseconds.date'] = rendered.milliseconds.date;
      note['milliseconds.date.end'] = rendered.milliseconds.end;
      note.velocity = rendered.velocity;
    }

    const mpm = createMpm();
    const chain = [
      // The truth's flat 120 bpm, stated back so `TranslatePhysicalTimeToTicks` has a tempo map
      new InsertTempo({
        scope: 'global',
        from: 0,
        to: 7 * QUARTER,
        bpm: 120,
        beatLength: 0.25,
      }),
      new TranslatePhysicalTimeToTicks({ translatePhysicalModifiers: true }),
      new InsertDynamics({
        scope: 'global',
        from: 0,
        to: 7 * QUARTER,
        guides: new Map(),
      }),
      ...performed.allNotes.map(
        (note) =>
          new InsertArticulation({
            scope: 'global',
            noteIDs: [note['xml:id']],
            aspects: new Set(['relativeVelocity' as const]),
            name: `unit_${note['xml:id']}`,
          }),
      ),
    ].sort(compareTransformers);
    for (const transformer of chain) transformer.run(performed, mpm);

    const refit = performMsmToData({ msm: scoreXml, mpm: exportMPM(mpm) });
    const truthVelocities = notesOf(truthPerformance).map((note) => note.velocity);
    const refitVelocities = notesOf(refit).map((note) => note.velocity);

    expect(truthVelocities).toEqual([89.6, 44.8, 89.6, 44.8, 89.6, 44.8, 89.6, 44.8]);
    refitVelocities.forEach((velocity, index) => {
      expect(velocity).toBeCloseTo(at(truthVelocities, index, 'truth velocity'), 6);
    });
  });
});
