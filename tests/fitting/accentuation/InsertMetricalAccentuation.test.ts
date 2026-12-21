import { describe, expect, test } from 'vitest';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import {
  Mpm,
  accentuationTuplesOf,
  createMpm,
  getDefinitions,
  getInstructions,
  insertInstruction,
} from '../../../src/fitting/instructions/index';
import { InsertMetricalAccentuation } from '../../../src/fitting/transformers/accentuation/index';
import { PULSES_PER_QUARTER, PULSES_PER_WHOLE } from '../../../src/fitting/ppq';
import { at } from '../../support/at';

/** One flat dynamics volume: the residual the fitter reads is `velocity - VOLUME`. */
const VOLUME = 64;

const note = (index: number, velocity: number): AlignedNote =>
  ({
    'xml:id': `n_${index}`,
    date: index * PULSES_PER_QUARTER,
    part: 1,
    pitchname: 'c',
    octave: 4,
    accidentals: 0,
    duration: PULSES_PER_QUARTER,
    'midi.pitch': 60,
    'milliseconds.date': index * 500,
    'milliseconds.date.end': index * 500 + 500,
    velocity,
  }) as AlignedNote;

/**
 * The residual shape one bar carries, as a fraction of that bar's scale. The peak is off the
 * downbeat so that each cell's scale is its own, which holds while no bar is more than three
 * times the one before it. Rounded, it is `[0, 1, 1, 0]`: every bar is the same pattern.
 */
const SHAPE = [0.3, 1, 0.5, 0.2];

/**
 * One bar per entry of `scales`, each carrying `SHAPE` at that strength, then a closing downbeat
 * with no residual. Without it (`closingDownbeat: false`) the piece ends flush with the last bar
 * line, and the loop runs out of piece rather than out of pattern.
 */
const fixture = (scales: number[], { closingDownbeat = true } = {}) => {
  const notes: AlignedNote[] = [];
  for (let bar = 0; bar < scales.length; bar++) {
    for (let beat = 0; beat < 4; beat++) {
      notes.push(
        note(bar * 4 + beat, VOLUME + at(SHAPE, beat, 'beat shape') * at(scales, bar, 'bar scale')),
      );
    }
  }
  if (closingDownbeat) notes.push(note(scales.length * 4, VOLUME));

  const msm = new Alignment(notes, [{ date: 0, numerator: 4, denominator: 4 }]);

  const mpm = createMpm();
  insertInstruction(mpm, 'tempo', 'global', { id: 't1', date: 0, bpm: 120, beatLength: 0.25 });
  insertInstruction(mpm, 'dynamics', 'global', { id: 'd1', date: 0, volume: VOLUME });

  return { msm, mpm };
};

/** Call the protected `transform` method for testing */
const run = (msm: Alignment, mpm: Mpm, scaleTolerance: number) => {
  const transformer = new InsertMetricalAccentuation({
    scope: 'global',
    name: 'metre',
    from: 0,
    to: 4 * PULSES_PER_QUARTER,
    beatLength: 0.25,
    scaleTolerance,
  });
  interface Transformable {
    transform(msm: Alignment, mpm: Mpm): void;
  }
  (transformer as unknown as Transformable).transform(msm, mpm);
};

const fitted = (mpm: Mpm) =>
  getInstructions(mpm, 'accentuationPattern', 'global').find(
    (p) => p.accentuationPatternDefName === 'metre',
  )!;

describe('the fixture drives the loop it claims to', () => {
  test('three bars of the same shape are folded into one looping pattern', () => {
    const { msm, mpm } = fixture([10, 20, 30]);
    run(msm, mpm, 25);

    const pattern = fitted(mpm);
    expect(pattern.date).toBe(0);
    expect(pattern.loop).toBe(true);

    // The neutral pattern closing the loop marks where the fold stopped: after bar 3.
    const neutral = getInstructions(mpm, 'accentuationPattern', 'global').find(
      (p) => p.accentuationPatternDefName === 'neutral',
    )!;
    expect(neutral.date).toBe(12 * PULSES_PER_QUARTER);

    // The prototype's shape over its own scale, read from espressivo's `[beat, value, …]` tuples
    const def = getDefinitions(mpm, 'accentuationPatternDef', 'global').find(
      (d) => d.name === 'metre',
    )!;
    const accentuations = accentuationTuplesOf(def);
    expect(accentuations.map(([beat]) => beat)).toEqual([1, 2, 3, 4]);
    expect(accentuations.map(([, value]) => value)).toEqual(SHAPE);
  });
});

describe('the cell is the cycle, not the bar', () => {
  /** MPM defaults `stickToMeasures` to true; a fitted cell cycles on `@length` instead. */
  test('every pattern written says it does not re-align at the barline', () => {
    const { msm, mpm } = fixture([10, 20, 30]);
    run(msm, mpm, 25);

    const written = getInstructions(mpm, 'accentuationPattern', 'global');
    expect(written.length).toBeGreaterThan(1);
    expect(written.map((pattern) => pattern.stickToMeasures)).toEqual(written.map(() => false));
  });
});

/** espressivo counts a pattern from the time signature's date, in steps of its length. */
describe('a cell that starts mid-cycle', () => {
  const EIGHTH = PULSES_PER_QUARTER / 2;
  /** The residual at 360, 720, 1080 and 1440 ticks. Distinct, so each beat names its own sample. */
  const RESIDUALS = [3, 9, 6, 3];

  const offsetFixture = () => {
    const notes = RESIDUALS.map(
      (residual, index) =>
        ({
          ...note(0, VOLUME + residual),
          'xml:id': `o_${index}`,
          date: (index + 1) * EIGHTH,
          'milliseconds.date': (index + 1) * 250,
          'milliseconds.date.end': (index + 1) * 250 + 250,
        }) as AlignedNote,
    );

    const msm = new Alignment(notes, [{ date: 0, numerator: 4, denominator: 4 }]);
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', { id: 't1', date: 0, bpm: 120, beatLength: 0.25 });
    insertInstruction(mpm, 'dynamics', 'global', { id: 'd1', date: 0, volume: VOLUME });
    return { msm, mpm };
  };

  test('numbers its beats on the cycle the renderer reads, and writes them ascending', () => {
    const { msm, mpm } = offsetFixture();

    const transformer = new InsertMetricalAccentuation({
      scope: 'global',
      name: 'hemiola',
      // A dotted quarter, starting an eighth after the signature: 360 ⇒ beat 1.5 of the cycle.
      from: EIGHTH,
      to: EIGHTH + 3 * EIGHTH,
      beatLength: 0.125,
      scaleTolerance: 0,
    });
    interface Transformable {
      transform(msm: Alignment, mpm: Mpm): void;
    }
    (transformer as unknown as Transformable).transform(msm, mpm);

    const def = getDefinitions(mpm, 'accentuationPatternDef', 'global').find(
      (d) => d.name === 'hemiola',
    )!;
    const accentuations = accentuationTuplesOf(def);

    // Ascending, as `getAccentuationAt` walks; the cell opens on 1.5 and wraps to 1
    expect(accentuations.map(([beat]) => beat)).toEqual([1, 1.5, 2]);

    // Beat 1 is the sample at 1080, beat 1.5 at 360, beat 2 at 720, over a scale of 9
    expect(accentuations.map(([, value]) => value)).toEqual([6 / 9, 3 / 9, 1]);
  });
});

describe('@scale, the running mean over the cells the pattern covers', () => {
  // The prototype's 10 is in the mean
  test('counts the cell the pattern was derived from', () => {
    const { msm, mpm } = fixture([10, 20, 30]);
    run(msm, mpm, 25);

    expect(fitted(mpm).scale).toBe(20);
  });

  test("is the prototype's own scale when no repeat is taken in", () => {
    // A second bar well outside the tolerance breaks the loop on its first pass
    const { msm, mpm } = fixture([10, 25]);
    run(msm, mpm, 5);

    const pattern = fitted(mpm);
    expect(pattern.scale).toBe(10);
    expect(pattern.loop).toBeUndefined();
  });

  test('weights every cell equally, however many there are', () => {
    const { msm, mpm } = fixture([10, 20, 30, 40, 50]);
    run(msm, mpm, 45);

    expect(fitted(mpm).scale).toBe(30);
  });
});

describe('the scale tolerance is measured against the prototype', () => {
  test("a drifting run is cut where it leaves the prototype's window", () => {
    // Steps of 2, tolerance 5: 12 and 14 join, 16 is 6 from the prototype and does not
    const { msm, mpm } = fixture([10, 12, 14, 16, 18, 20]);
    run(msm, mpm, 5);

    const pattern = fitted(mpm);
    expect(pattern.scale).toBe(12);

    const neutral = getInstructions(mpm, 'accentuationPattern', 'global').find(
      (p) => p.accentuationPatternDefName === 'neutral',
    )!;
    expect(neutral.date).toBe(12 * PULSES_PER_QUARTER);
  });

  test('a cell more than the tolerance from the prototype is refused', () => {
    const { msm, mpm } = fixture([10, 12, 30]);
    run(msm, mpm, 5);

    // Bar 2 is within 5 of the prototype and joins; bar 3 is 20 away and does not.
    expect(fitted(mpm).scale).toBe(11);
  });
});

describe('the closing neutral marks the end of the last accepted cell', () => {
  const neutralsIn = (mpm: Mpm) =>
    getInstructions(mpm, 'accentuationPattern', 'global').filter(
      (p) => p.accentuationPatternDefName === 'neutral',
    );

  test('a piece ending on the bar line closes the loop after the last bar, not before it', () => {
    // Without the closing downbeat `msm.end` is the bar line, and the last pass accepts bar 3
    const { msm, mpm } = fixture([10, 10, 10], { closingDownbeat: false });
    expect(msm.end).toBe(12 * PULSES_PER_QUARTER);

    run(msm, mpm, 1);

    // All three bars are in: the pattern loops and reports their common scale.
    const pattern = fitted(mpm);
    expect(pattern.loop).toBe(true);
    expect(pattern.scale).toBe(10);

    // So the neutral belongs after bar 3, not on its downbeat at 8 quarters.
    expect(neutralsIn(mpm).map((n) => n.date)).toEqual([12 * PULSES_PER_QUARTER]);
  });

  test('a following desk on the bar line does not pull the neutral back into the loop', () => {
    const { msm, mpm } = fixture([10, 10, 10]);

    // A second accentuation desk at bar 4, as two adjacent desks are
    insertInstruction(mpm, 'accentuationPattern', 'global', {
      id: 'next_desk',
      accentuationPatternDefName: 'other',
      date: 12 * PULSES_PER_QUARTER,
      scale: 7,
    });

    run(msm, mpm, 1);

    const pattern = fitted(mpm);
    expect(pattern.loop).toBe(true);
    expect(pattern.scale).toBe(10);

    // The run is accepted up to the next desk, so nothing cancels it and the desk survives.
    // [knowledge] Not covered: the neutral appended at the desk's own date, 12 quarters.
    expect(neutralsIn(mpm).filter((n) => n.date < 12 * PULSES_PER_QUARTER)).toEqual([]);

    const nextDesk = getInstructions(mpm, 'accentuationPattern', 'global').find(
      (p) => p.id === 'next_desk',
    )!;
    expect(nextDesk.accentuationPatternDefName).toBe('other');
    expect(nextDesk.scale).toBe(7);
  });
});

/** Beats are counted as integers and converted to ticks once, rather than accumulated. */
describe('a beat grid that is not a power of two', () => {
  const TRIPLET = 1 / 6;
  const TRIPLET_TICKS = 4 * PULSES_PER_QUARTER * TRIPLET;
  const TRIPLET_SHAPE = [0.3, 1, 0.5, 0.9, 0.4, 0.6, 0.2];

  const tripletFixture = () => {
    const notes = TRIPLET_SHAPE.map(
      (shape, index) =>
        ({
          ...note(0, VOLUME + shape * 10),
          'xml:id': `t_${index}`,
          date: index * TRIPLET_TICKS,
        }) as AlignedNote,
    );

    const msm = new Alignment(notes, [{ date: 0, numerator: 4, denominator: 4 }]);
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', { id: 't1', date: 0, bpm: 120, beatLength: 0.25 });
    insertInstruction(mpm, 'dynamics', 'global', { id: 'd1', date: 0, volume: VOLUME });
    return { msm, mpm };
  };

  test('every beat of the cell reaches the pattern', () => {
    const { msm, mpm } = tripletFixture();

    const transformer = new InsertMetricalAccentuation({
      scope: 'global',
      name: 'triplets',
      from: 0,
      to: 6 * TRIPLET_TICKS,
      beatLength: TRIPLET,
      scaleTolerance: 0,
    });
    interface Transformable {
      transform(msm: Alignment, mpm: Mpm): void;
    }
    (transformer as unknown as Transformable).transform(msm, mpm);

    const def = getDefinitions(mpm, 'accentuationPatternDef', 'global').find(
      (d) => d.name === 'triplets',
    )!;

    // An accentuation for every sample but the last, at the tick it was taken divided by the beat,
    // as the renderer computes it (`getAccentuationAt` compares with `===`).
    const beatTicks = PULSES_PER_WHOLE / 4;
    const beats = accentuationTuplesOf(def).map(([beat]) => beat);
    expect(beats).toHaveLength(6);
    expect(beats).toEqual(
      [0, 1, 2, 3, 4, 5].map(
        (index) => 1 + Math.round(index * TRIPLET * PULSES_PER_WHOLE) / beatTicks,
      ),
    );
  });
});
