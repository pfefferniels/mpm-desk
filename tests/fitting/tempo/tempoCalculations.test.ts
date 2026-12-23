import { describe, expect, test } from 'vitest';
import {
  dateAtMilliseconds,
  getTempoAt,
  millisecondsAt,
  resolveSpan,
  type TempoWithEndDate,
} from '../../../src/fitting/transformers/tempo/tempoCalculations';

const QUARTER = 720;
const START = 2160;

const span = (over: Partial<TempoWithEndDate> = {}): TempoWithEndDate =>
  ({
    id: 't',
    date: START,
    endDate: START + 4 * QUARTER,
    beatLength: 0.25,
    bpm: 60,
    ...over,
  }) as TempoWithEndDate;

/**
 * The shapes a `<tempo>` can take, as the renderer resolves them. The last two are the ones a
 * truthiness check gets backwards.
 */
const SHAPES: [string, TempoWithEndDate][] = [
  ['a constant tempo', span()],
  ['a very slow constant tempo', span({ bpm: 2 })],
  ['a linear accelerando', span({ transitionTo: 90, meanTempoAt: 0.5 })],
  ['a convex accelerando', span({ transitionTo: 90, meanTempoAt: 0.3 })],
  ['a concave accelerando', span({ transitionTo: 90, meanTempoAt: 0.75 })],
  ['a ritardando', span({ bpm: 144, transitionTo: 72, meanTempoAt: 0.4 })],
  ['a transition between very slow tempi', span({ bpm: 2, transitionTo: 3, meanTempoAt: 0.6 })],
  ['a half-note beat unit', span({ beatLength: 0.5, transitionTo: 100, meanTempoAt: 0.35 })],
  [
    '@meanTempoAt="0", which resolves to a constant at the target',
    span({ transitionTo: 90, meanTempoAt: 0 }),
  ],
  [
    'a @transition.to with no @meanTempoAt, which resolves to a linear ramp',
    span({ transitionTo: 90 }),
  ],
];

/**
 * The times a walk over a real score asks about, as fractions of the span: negative for a note
 * sounding ahead of its predecessor, past 1 for a release after the last modelled moment.
 */
const FRACTIONS = [-0.5, -0.1, -0.001, 0, 0.001, 0.05, 0.25, 0.5, 0.75, 0.999, 1, 1.2, 2];

/** An order of magnitude over `dateAtMilliseconds`'s stopping tolerance of a microsecond. */
const TOLERANCE_MS = 1e-5;

describe('dateAtMilliseconds inverts millisecondsAt', () => {
  /** A round trip, since a table of expected ticks would share the arithmetic under test. */
  test.each(SHAPES)('over %s, for times inside and outside the span', (_, tempo) => {
    const resolved = resolveSpan(tempo);
    const spanMs = millisecondsAt(resolved.endDate, resolved);

    for (const fraction of FRACTIONS) {
      const target = fraction * spanMs;
      const date = dateAtMilliseconds(target, resolved);

      expect(Number.isFinite(date), `${target} ms gave ${date}`).toBe(true);
      expect(Math.abs(millisecondsAt(date, resolved) - target)).toBeLessThan(TOLERANCE_MS);
    }
  });

  /** 200 ms before a 60 bpm quarter-note span is 144 ticks before its start, whatever its shape. */
  test('a time before the span is placed at the tempo the span departs from', () => {
    for (const meanTempoAt of [0.3, 0.5, 0.75]) {
      const resolved = resolveSpan(span({ transitionTo: 90, meanTempoAt }));
      expect(dateAtMilliseconds(-200, resolved)).toBeCloseTo(START - 144, 9);
    }
  });

  /** Past `endDate` the continuation is at the tempo the resolved transition arrives at. */
  test('a time after the span is placed at the tempo the span arrives at', () => {
    const resolved = resolveSpan(span({ transitionTo: 120, meanTempoAt: 0.4 }));
    const spanMs = millisecondsAt(resolved.endDate, resolved);
    // 200 ms at 120 bpm with a quarter-note beat is 288 ticks.
    expect(dateAtMilliseconds(spanMs + 200, resolved)).toBeCloseTo(resolved.endDate + 288, 6);
  });

  test('a tempo slow enough to make the old fixed step diverge', () => {
    const resolved = resolveSpan(span({ bpm: 2, transitionTo: 3, meanTempoAt: 0.6 }));
    const date = dateAtMilliseconds(5000, resolved);
    expect(millisecondsAt(date, resolved)).toBeCloseTo(5000, 6);
  });

  test('an unknown time gives NaN rather than a plausible tick', () => {
    const resolved = resolveSpan(span({ transitionTo: 90, meanTempoAt: 0.3 }));
    expect(dateAtMilliseconds(NaN, resolved)).toBeNaN();
    expect(dateAtMilliseconds(Infinity, resolved)).toBeNaN();
  });
});

describe('millisecondsAt is defined everywhere and increases', () => {
  /** 200 ms before a 60 bpm quarter-note span is 144 ticks before it, whatever its shape. */
  test.each(SHAPES)('over %s, on both sides of both boundaries', (_, tempo) => {
    const resolved = resolveSpan(tempo);
    const { startDate, endDate } = resolved;

    const dates = [
      startDate - 1000,
      startDate - 1,
      startDate,
      startDate + 1,
      endDate - 1,
      endDate,
      endDate + 1,
      endDate + 1000,
    ];

    let previous = -Infinity;
    for (const date of dates) {
      const ms = millisecondsAt(date, resolved);
      expect(Number.isFinite(ms), `date ${date} gave ${ms}`).toBe(true);
      expect(ms).toBeGreaterThan(previous);
      previous = ms;
    }

    // Times before the span's start are negative
    expect(millisecondsAt(startDate, resolved)).toBe(0);
    expect(millisecondsAt(startDate - 1, resolved)).toBeLessThan(0);
  });

  /** No step at either boundary: the continuation starts where the curve leaves off. */
  test.each(SHAPES)('continuously, over %s', (_, tempo) => {
    const resolved = resolveSpan(tempo);
    const spanMs = millisecondsAt(resolved.endDate, resolved);

    expect(Math.abs(millisecondsAt(resolved.startDate - 1e-9, resolved))).toBeLessThan(
      TOLERANCE_MS,
    );
    expect(Math.abs(millisecondsAt(resolved.endDate + 1e-9, resolved) - spanMs)).toBeLessThan(
      TOLERANCE_MS,
    );
  });
});

test('getTempoAt clamps to the span rather than continuing the curve past it', () => {
  const tempo = span({ transitionTo: 90, meanTempoAt: 0.3 });

  expect(getTempoAt(tempo.date - 1000, tempo)).toBe(60);
  expect(getTempoAt(tempo.date, tempo)).toBe(60);
  expect(getTempoAt(tempo.endDate, tempo)).toBe(90);
  expect(getTempoAt(tempo.endDate + 1000, tempo)).toBe(90);
});
