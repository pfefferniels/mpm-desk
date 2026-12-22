import type { Case } from './harness';
import { QUARTER } from './score';

/**
 * The coverage matrix. Every case's truth is an MPM document, so a perfect chain round-trips it
 * exactly; `note` says what a bound above zero measures. Bounds are in milliseconds (onset,
 * duration) and MIDI velocity units.
 */
// [knowledge] Bounds are measured: tighten one when its gap is fixed, never loosen one silently.

const END = 7 * QUARTER;
const EIGHT_BEATS = { beats: 8 };

/** A tempo map every case can borrow: constant, so it contributes nothing to the error. */
const STEADY_TEMPO = [{ date: 0, bpm: 120 }];

export const tierTwoCases: Case[] = [
  {
    name: 'dynamics: constant',
    score: EIGHT_BEATS,
    truth: { tempo: STEADY_TEMPO, dynamics: [{ date: 0, volume: 70 }] },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { max: 0.5 } },
  },
  {
    name: 'dynamics: linear crescendo 40 to 100',
    score: EIGHT_BEATS,
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [
        { date: 0, volume: 40, 'transition.to': 100, curvature: 0, protraction: 0 },
        { date: END, volume: 100 },
      ],
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { mean: 0.8, max: 1.8 } },
  },
  {
    name: 'dynamics: curved diminuendo',
    score: EIGHT_BEATS,
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [
        { date: 0, volume: 110, 'transition.to': 45, curvature: 0.4, protraction: 0.3 },
        { date: END, volume: 45 },
      ],
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { mean: 0.9, max: 2.6 } },
  },
  {
    name: 'dynamics: two segments, swell then fall',
    score: { beats: 17 },
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [
        { date: 0, volume: 45, 'transition.to': 105, curvature: 0, protraction: 0 },
        { date: 8 * QUARTER, volume: 105, 'transition.to': 55, curvature: 0, protraction: 0 },
        { date: 16 * QUARTER, volume: 55 },
      ],
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { mean: 0.9, max: 1.9 } },
  },
  {
    name: 'articulation: one legato for every note',
    score: EIGHT_BEATS,
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [{ date: 0, volume: 64 }],
      articulation: {
        defs: [{ name: 'legato', relativeDuration: 1.3 }],
        defaultArticulation: 'legato',
      },
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { max: 0.5 } },
  },
  {
    name: 'articulation: a chord, every note the same shortening',
    // Notes sharing a date and an articulation unit, which need an instruction each
    score: { beats: 8, pitches: [60, 64, 67] },
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [{ date: 0, volume: 64 }],
      articulation: {
        defs: [{ name: 'staccato', relativeDuration: 0.5 }],
        defaultArticulation: 'staccato',
      },
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { max: 0.5 } },
  },
  {
    name: 'articulation: alternating relativeVelocity 1.4 / 0.7',
    score: EIGHT_BEATS,
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [{ date: 0, volume: 64 }],
      articulation: {
        defs: [
          { name: 'loud', relativeVelocity: 1.4 },
          { name: 'soft', relativeVelocity: 0.7 },
        ],
        pattern: ['loud', 'soft'],
      },
    },
    // One articulation ratio per unit cannot fit notes at different points of the descending
    // dynamics ramp: dynamics is fitted before articulation is known.
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { mean: 26, max: 55 } },
  },
  {
    name: 'articulation: alternating relativeDuration 1.4 / 0.5',
    score: EIGHT_BEATS,
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [{ date: 0, volume: 64 }],
      articulation: {
        defs: [
          { name: 'long', relativeDuration: 1.4 },
          { name: 'short', relativeDuration: 0.5 },
        ],
        pattern: ['long', 'short'],
      },
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { max: 0.5 } },
  },
  {
    name: 'rubato: one looping frame, intensity 0.7',
    score: EIGHT_BEATS,
    truth: {
      tempo: STEADY_TEMPO,
      rubato: [{ date: 0, frameLength: 4 * QUARTER, intensity: 0.7, loop: true }],
    },
    // Exact: no tempo is fitted over the onsets the rubato warped
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { max: 0.5 } },
  },
  {
    name: 'accentuation: 4/4 metrical pattern',
    // Nine beats, not eight: a metrical cell is one bar and its last sample is the *next*
    // bar's downbeat, so a piece that stops mid-bar leaves the final cell unable to close.
    score: { beats: 9 },
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [{ date: 0, volume: 64 }],
      accentuation: {
        date: 0,
        name: 'metre',
        length: 4,
        scale: 1,
        loop: true,
        accentuations: [
          { beat: 1, value: 20 },
          { beat: 2, value: 4 },
          { beat: 3, value: 12 },
          { beat: 4, value: 0 },
        ],
      },
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { max: 0.5 } },
  },
  {
    name: 'ornamentation: rolled chords',
    // Three notes to a beat, so there is a chord to roll at all.
    score: { beats: 4, pitches: [60, 64, 67] },
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [{ date: 0, volume: 64 }],
      ornamentation: {
        defs: [
          {
            name: 'roll',
            temporalSpread: {
              'frame.offset': '-250ms',
              frameLength: '500ms',
              intensity: 1,
            },
          },
        ],
        instructions: [
          { date: 0, 'name.ref': 'roll' },
          { date: 2 * QUARTER, 'name.ref': 'roll' },
        ],
      },
    },
    // The fitted frame is exact. espressivo renders a frame that begins before the first
    // <tempo> at 100 bpm, so the roll on beat 1 comes out 20% wide: recorded, not fitted away.
    note:
      'espressivo renders a frame beginning before the first <tempo> at its 100 bpm ' +
      'default, whatever the tempo map says',
    bounds: {
      onset: { mean: 11, max: 60 },
      duration: { mean: 11, max: 60 },
      velocity: { max: 0.5 },
    },
  },
  {
    name: 'ornamentation: velocity gradient across the chord',
    score: { beats: 4, pitches: [60, 64, 67] },
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [{ date: 0, volume: 64 }],
      ornamentation: {
        defs: [
          {
            name: 'ramp',
            dynamicsGradient: { 'transition.from': -1, 'transition.to': 0 },
          },
        ],
        // @scale gates the gradient: without it the def performs nothing
        instructions: [
          { date: 0, 'name.ref': 'ramp', scale: 25 },
          { date: 2 * QUARTER, 'name.ref': 'ramp', scale: 25 },
        ],
      },
    },
    // Exact: a ramp-only ornament keeps its ramp and gets a definition of its own
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { max: 0.5 } },
  },
  {
    name: 'ornamentation: a roll that also swells',
    score: { beats: 4, pitches: [60, 64, 67] },
    truth: {
      tempo: STEADY_TEMPO,
      dynamics: [{ date: 0, volume: 64 }],
      ornamentation: {
        defs: [
          {
            name: 'roll',
            temporalSpread: {
              'frame.offset': '-250ms',
              frameLength: '500ms',
              intensity: 1,
            },
            dynamicsGradient: { 'transition.from': -1, 'transition.to': 0 },
          },
        ],
        instructions: [
          { date: 0, 'name.ref': 'roll', scale: 25 },
          { date: 2 * QUARTER, 'name.ref': 'roll', scale: 25 },
        ],
      },
    },
    // Exact in velocity; the onset bound is the renderer behaviour of the rolled-chords case
    bounds: {
      onset: { mean: 11, max: 60 },
      duration: { mean: 11, max: 60 },
      velocity: { max: 0.5 },
    },
  },
];

/** The truth of the "all five aspects" case. */
const EVERYTHING = {
  tempo: [
    { date: 0, bpm: 105, 'transition.to': 78, meanTempoAt: 0.5 },
    { date: 8 * QUARTER, bpm: 78, 'transition.to': 96, meanTempoAt: 0.5 },
    { date: 16 * QUARTER, bpm: 96 },
  ],
  dynamics: [
    { date: 0, volume: 48, 'transition.to': 98, curvature: 0.2, protraction: 0 },
    { date: 8 * QUARTER, volume: 98, 'transition.to': 60, curvature: 0, protraction: 0 },
    { date: 16 * QUARTER, volume: 60 },
  ],
  rubato: [{ date: 0, frameLength: 4 * QUARTER, intensity: 0.6, loop: true }],
  accentuation: {
    date: 0,
    name: 'metre',
    length: 4,
    scale: 1,
    loop: true,
    accentuations: [
      { beat: 1, value: 14 },
      { beat: 2, value: 2 },
      { beat: 3, value: 8 },
      { beat: 4, value: 0 },
    ],
  },
  articulation: {
    defs: [
      { name: 'loud', relativeVelocity: 1.3, relativeDuration: 1.15 },
      { name: 'soft', relativeVelocity: 0.8, relativeDuration: 0.65 },
    ],
    pattern: ['loud', 'soft'],
  },
};

export const tierThreeCases: Case[] = [
  {
    name: 'tempo + dynamics',
    score: EIGHT_BEATS,
    truth: {
      tempo: [
        { date: 0, bpm: 110, 'transition.to': 75, meanTempoAt: 0.5 },
        { date: END, bpm: 75 },
      ],
      dynamics: [
        { date: 0, volume: 50, 'transition.to': 100, curvature: 0, protraction: 0 },
        { date: END, volume: 100 },
      ],
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { mean: 0.9, max: 2 } },
  },
  {
    name: 'tempo + dynamics + alternating articulation',
    score: EIGHT_BEATS,
    truth: {
      tempo: [
        { date: 0, bpm: 110, 'transition.to': 75, meanTempoAt: 0.5 },
        { date: END, bpm: 75 },
      ],
      dynamics: [
        { date: 0, volume: 50, 'transition.to': 100, curvature: 0, protraction: 0 },
        { date: END, volume: 100 },
      ],
      articulation: {
        defs: [
          { name: 'loud', relativeVelocity: 1.35, relativeDuration: 1.2 },
          { name: 'soft', relativeVelocity: 0.75, relativeDuration: 0.6 },
        ],
        pattern: ['loud', 'soft'],
      },
    },
    // A moving dynamics curve under per-note articulation: the averaging limit of the tier-2 case
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { mean: 17, max: 35 } },
  },
  {
    name: 'tempo + rubato',
    score: EIGHT_BEATS,
    truth: {
      tempo: [
        { date: 0, bpm: 100, 'transition.to': 80, meanTempoAt: 0.5 },
        { date: END, bpm: 80 },
      ],
      rubato: [{ date: 0, frameLength: 4 * QUARTER, intensity: 0.65, loop: true }],
    },
    note: 'one rubato intensity is fitted across a frame the tempo moves through',
    bounds: {
      onset: { mean: 22, max: 80 },
      duration: { mean: 20, max: 80 },
      velocity: { max: 0.5 },
    },
  },
  {
    name: 'tempo + dynamics + accentuation',
    score: { beats: 9 },
    truth: {
      tempo: [
        { date: 0, bpm: 100, 'transition.to': 80, meanTempoAt: 0.5 },
        { date: END, bpm: 80 },
      ],
      dynamics: [
        { date: 0, volume: 55, 'transition.to': 95, curvature: 0, protraction: 0 },
        { date: END, volume: 95 },
      ],
      accentuation: {
        date: 0,
        name: 'metre',
        length: 4,
        scale: 1,
        loop: true,
        accentuations: [
          { beat: 1, value: 16 },
          { beat: 2, value: 2 },
          { beat: 3, value: 9 },
          { beat: 4, value: 0 },
        ],
      },
    },
    bounds: { onset: { max: 0.5 }, duration: { max: 0.5 }, velocity: { mean: 0.7, max: 1.6 } },
  },
  {
    name: 'all five aspects at once',
    score: { beats: 17 },
    truth: EVERYTHING,
    // With a stated tempo, onset is exact: the duration error is the articulation fit alone
    note: 'articulation is fitted over durations the rubato has already stretched',
    bounds: {
      onset: { max: 0.5 },
      duration: { mean: 520, max: 900 },
      velocity: { mean: 8, max: 20 },
    },
  },
  // No end-to-end case withholds the segmentation: that needs transformers this app lacks
];

export const allCases = [...tierTwoCases, ...tierThreeCases];
