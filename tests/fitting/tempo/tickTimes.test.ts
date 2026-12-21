import { describe, expect, test } from 'vitest';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import {
  type Fields,
  createMpm,
  insertInstruction,
} from '../../../src/fitting/instructions/index';
import { computeTickTimes } from '../../../src/fitting/transformers/tempo/tickTimes';
import { placeTempos, segmentAtMs } from '../../../src/fitting/transformers/tempo/placedTempos';
import { at } from '../../support/at';

const QUARTER = 720;
const BOUNDARY = 2 * QUARTER;

/**
 * Four quarters under two tempo instructions, the boundary note recorded 200 ms before the
 * `<tempo>` puts it, so modelled and measured times disagree.
 */
const score = () => {
  const msm = new Alignment(
    [0, 1, 2, 3].map((beat) => {
      // The note on the boundary arrives 200 ms early; the rest are played as written.
      const onset = beat === 2 ? 1800 : beat * 1000;
      return {
        'xml:id': `n${beat}`,
        date: beat * QUARTER,
        part: 1,
        pitchname: 'g',
        octave: 4,
        accidentals: 0,
        duration: QUARTER,
        'midi.pitch': 67,
        velocity: 100,
        'milliseconds.date': onset,
        'milliseconds.date.end': onset + 1000,
      } as AlignedNote;
    }),
    [{ date: 0, numerator: 4, denominator: 4 }],
  );

  msm.pedals = [
    // Down exactly with the boundary note, so its tick position is that note's
    {
      'xml:id': 'ped_boundary',
      type: 'sustain',
      'milliseconds.date': 1800,
      'milliseconds.date.end': 2300,
    },
    // Down after the last modelled moment of the piece, and released later still.
    {
      'xml:id': 'ped_late',
      type: 'sustain',
      'milliseconds.date': 3500,
      'milliseconds.date.end': 3900,
    },
  ];
  return msm;
};

const twoTempi = () => {
  const mpm = createMpm();
  for (const [id, date] of [
    ['t0', 0],
    ['t1', BOUNDARY],
  ] as const) {
    insertInstruction(mpm, 'tempo', 'global', { id, date, bpm: 60, beatLength: 0.25 });
  }
  return mpm;
};

describe('every recorded event gets a position', () => {
  /** The last note is released at 4000 ms, past the final segment's measured 3800. */
  test('a note released after the last modelled moment still gets a tickDuration', () => {
    const msm = score();
    const times = computeTickTimes(msm, twoTempi());

    for (const note of msm.allNotes) {
      const time = times.notes.get(note['xml:id']);
      expect(time?.tickDate, `${note['xml:id']} has no tickDate`).toBeDefined();
      expect(time?.tickDuration, `${note['xml:id']} has no tickDuration`).toBeDefined();
    }
  });

  /** The same for pedals, which are filtered by the millisecond window and nothing else. */
  test('a pedal down after the last modelled moment still gets both', () => {
    const msm = score();
    const times = computeTickTimes(msm, twoTempi());

    for (const pedal of msm.pedals) {
      const time = times.pedals.get(pedal['xml:id']);
      expect(time?.tickDate, `${pedal['xml:id']} has no tickDate`).toBeDefined();
      expect(time?.tickDuration, `${pedal['xml:id']} has no tickDuration`).toBeDefined();
    }
  });

  /** A pedal pressed as a note sounds is at that note's tick, whatever the two segments say. */
  test('a pedal down with a note is placed on that note', () => {
    const msm = score();
    const times = computeTickTimes(msm, twoTempi());

    expect(times.pedals.get('ped_boundary')!.tickDate).toBeCloseTo(
      times.notes.get('n2')!.tickDate!,
      6,
    );
  });

  /** The line goes with the press: its first vertex is the onset and its last the release. */
  test('a press takes its line onto the grid, vertex by vertex', () => {
    const msm = score();
    msm.pedals = [
      {
        'xml:id': 'ped_line',
        type: 'sustain',
        'milliseconds.date': 1800,
        'milliseconds.date.end': 2300,
        travel: [
          { ms: 0, position: 0.5 },
          { ms: 100, position: 1 },
          { ms: 500, position: 0 },
        ],
      },
      ...msm.pedals,
    ];
    const times = computeTickTimes(msm, twoTempi());

    const time = times.pedals.get('ped_line')!;
    expect(time.tickTravel).toHaveLength(3);
    expect(time.tickTravel![0]).toEqual({ date: time.tickDate!, ms: 0, position: 0.5 });
    expect(time.tickTravel![2].date).toBeCloseTo(time.tickDate! + time.tickDuration!, 6);
    // A switch has a line too, of the two vertices a switch is.
    expect(times.pedals.get('ped_boundary')!.tickTravel).toHaveLength(2);
  });
});

/** The walk resolves an instruction as the renderer does, through `resolveSpan`. */
describe('the walk reads an instruction the way the renderer resolves it', () => {
  const under = (tempo: Partial<Fields<'tempo'>>) => {
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 'global', {
      id: 't',
      date: 0,
      bpm: 60,
      beatLength: 0.25,
      ...tempo,
    });
    return computeTickTimes(score(), mpm);
  };

  /**
   * `@meanTempoAt="0"` makes a constant at `@transition.to`: a second at 120 bpm is 1440 ticks,
   * where `@bpm` would give 720.
   */
  test('@meanTempoAt="0" places notes at the target tempo, not the starting one', () => {
    const times = under({ transitionTo: 120, meanTempoAt: 0 });
    expect(times.notes.get('n1')!.tickDate).toBeCloseTo(1440, 6);
  });

  /** Without `@meanTempoAt` the transition is a linear ramp. */
  test('a @transition.to with no @meanTempoAt places notes on the ramp', () => {
    const onRamp = under({ transitionTo: 120 })!.notes.get('n1')!.tickDate!;

    expect(onRamp).toBeGreaterThan(720);
    expect(onRamp).toBeLessThan(1440);
  });
});

describe('the millisecond windows are a partition', () => {
  test('every time from before the piece to after it lands in exactly one segment', () => {
    const segments = placeTempos(score(), twoTempi(), 'global');
    expect(segments).toHaveLength(2);

    const boundaries = segments.flatMap((s) => [s.startMs, s.startMs + s.measuredMs]);
    const times = [-5000, -1, ...boundaries.flatMap((ms) => [ms - 1, ms, ms + 1]), 99_000];

    for (const ms of times) {
      const owners = segments.filter(
        (segment, i) =>
          ms >= (i === 0 ? -Infinity : segment.startMs) &&
          ms < (i === segments.length - 1 ? Infinity : segment.startMs + segment.measuredMs),
      );

      expect(owners, `${ms} ms is owned by ${owners.length} segments`).toHaveLength(1);
      expect(segmentAtMs(segments, ms)).toBe(owners[0]);
    }
  });

  /** The cursor advances by what the recording measured. */
  test('each window ends where the next one starts', () => {
    const segments = placeTempos(score(), twoTempi(), 'global');

    for (let i = 0; i + 1 < segments.length; i++) {
      const window = at(segments, i, 'segment');
      expect(window.startMs + window.measuredMs).toBe(at(segments, i + 1, 'segment').startMs);
    }
    // ... and the recording, not the notation, is what decides where that is.
    const first = at(segments, 0, 'segment');
    expect(first.modelledMs).toBe(2000);
    expect(first.measuredMs).toBe(1800);
  });

  /** With no `<tempo>` in scope there is no timeline to divide, and no position to invent. */
  test('a scope with no tempo yields no segments and no positions', () => {
    const msm = score();
    const times = computeTickTimes(msm, createMpm());

    expect(placeTempos(msm, createMpm(), 'global')).toHaveLength(0);
    expect(times.notes.size).toBe(0);
    expect(times.pedals.size).toBe(0);
  });
});
