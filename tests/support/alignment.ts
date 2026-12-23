/**
 * The rows of an alignment as the tests build them. Each builder states a plain default once; a
 * test overrides only what it is about.
 */
import {
  Alignment,
  type AlignedGrace,
  type AlignedNote,
  type AlignedPedal,
  type ScoreNote,
} from '../../src/fitting/alignment';

/**
 * A note as the score writes it: a quarter-note middle C on the first tick, in layer 1 of the
 * staff its part is numbered after.
 */
export const scoreNote = (id: string, over: Partial<ScoreNote> = {}): ScoreNote => ({
  'xml:id': id,
  part: 1,
  staff: String(over.part ?? 1),
  layer: '1',
  date: 0,
  duration: 720,
  pitchname: 'c',
  accidentals: 0,
  octave: 4,
  'midi.pitch': 60,
  ...over,
});

/** The G above middle C, the pitch most transformer fixtures are written at. */
export const G4 = { pitchname: 'g', accidentals: 0, octave: 4, 'midi.pitch': 67 };

/** A {@link G4} `position` wholes into the piece and `duration` wholes long: 0.25 is a quarter. */
export const inWholes = (
  id: string,
  position: number,
  duration: number,
  over: Partial<ScoreNote> = {},
): ScoreNote => scoreNote(id, { ...G4, date: position * 4 * 720, duration: duration * 4 * 720, ...over });

/** A {@link scoreNote} as a recording played it: struck a second in, held a second, at 64. */
export const alignedNote = (id: string, over: Partial<AlignedNote> = {}): AlignedNote => ({
  ...scoreNote(id, over),
  'milliseconds.date': 1000,
  'milliseconds.date.end': 2000,
  velocity: 64,
  ...over,
});

/** A press of the sustain pedal, from a second into the recording to three. */
export const alignedPedal = (id: string, over: Partial<AlignedPedal> = {}): AlignedPedal => ({
  'xml:id': id,
  type: 'sustain',
  'milliseconds.date': 1000,
  'milliseconds.date.end': 3000,
  ...over,
});

/** A pitch's letter and alteration, spelled with sharps where a test has no score to ask. */
export const sharpSpelling = (pitch: number): Pick<AlignedGrace, 'pitchname' | 'accidentals'> => {
  const [pitchname, accidentals] = SHARPS[((pitch % 12) + 12) % 12];
  return { pitchname, accidentals };
};
const SHARPS: readonly (readonly [string, number])[] = [
  ['c', 0], ['c', 1], ['d', 0], ['d', 1], ['e', 0], ['f', 0], ['f', 1], ['g', 0], ['g', 1], ['a', 0], ['a', 1], ['b', 0],
];

/**
 * A grace note of `group`, the only one before `principal` on the beat at 720: a D struck at 900 ms
 * and let go at 950, at 40.
 */
export const alignedGrace = (
  id: string,
  over: Partial<AlignedGrace> & Pick<AlignedGrace, 'group' | 'principal'>,
): AlignedGrace => ({
  'xml:id': id,
  tied: false,
  part: 1,
  date: 720,
  slot: 0,
  'midi.pitch': 62,
  pitchname: 'd',
  accidentals: 0,
  'milliseconds.date': 900,
  'milliseconds.date.end': 950,
  velocity: 40,
  ...over,
});

/** The alignment of `notes` in 4/4 from the first tick. */
export const inCommonTime = (notes: AlignedNote[] = []): Alignment =>
  new Alignment(notes, [{ date: 0, numerator: 4, denominator: 4 }]);

/**
 * Two notes of one chord, C4 and G4 on the first tick of a bar of 1/4, struck a second apart from
 * 500 ms and each held a second: a rolled chord, seen from the recording. `${prefix}${pitch}` names
 * each note.
 */
export const rolledChord = (velocities: readonly [number, number] = [50, 50], prefix = 'n_') =>
  new Alignment(
    ([60, 67] as const).map((pitch, i) =>
      alignedNote(`${prefix}${pitch}`, {
        ...G4,
        'midi.pitch': pitch,
        'milliseconds.date': 500 + i * 1000,
        'milliseconds.date.end': 1500 + i * 1000,
        velocity: velocities[i],
      }),
    ),
    [{ date: 0, numerator: 1, denominator: 4 }],
  );
