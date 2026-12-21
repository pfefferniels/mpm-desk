import { describe, expect, test } from 'vitest';
import { Alignment } from '../../src/fitting/alignment';
import { runFit } from '../../src/fitting/fit';
import type { WorkFile } from '../../src/model/Work';
import '../../src/fitting/transformers/Order';

/**
 * What `runFit` keeps of the recording for the corrections desk: the recording as the corrections
 * left it, before the fitters that read it write back into it.
 *
 * Over the recording as the whole chain left it, WM 225 drew one velocity for every chord: the
 * gradient reduces a rolled chord to the velocity its ramp starts from once it has written the
 * ramp into an ornament. A correction is a claim about the roll, so the desk that makes one has
 * to see what the roll recorded.
 */

/** Two notes of one chord, struck a second apart and at different velocities. */
const rolledChord = () =>
  new Alignment(
    [
      { pitch: 60, velocity: 40 },
      { pitch: 67, velocity: 60 },
    ].map(({ pitch, velocity }, i) => ({
      'xml:id': `n_${pitch}`,
      date: 0,
      part: 1,
      staff: '1',
      layer: '1',
      pitchname: 'g',
      octave: 4,
      duration: 720,
      accidentals: 0,
      'midi.pitch': pitch,
      'milliseconds.date': 500 + i * 1000,
      'milliseconds.date.end': 1500 + i * 1000,
      velocity,
    })),
    [{ date: 0, numerator: 1, denominator: 4 }],
  );

/** A correction by hand, then the ramp and the spread that read the chord after it. */
const work: WorkFile = {
  name: '',
  mei: '',
  mpm: '',
  provenance: [
    {
      id: 'gradient',
      name: 'InsertDynamicsGradient',
      options: {
        scope: 'global',
        crescendo: { from: -1, to: 0 },
        decrescendo: { from: 0, to: -1 },
        sortVelocities: false,
      },
    },
    {
      id: 'spread',
      name: 'InsertTemporalSpread',
      options: {
        scope: 'global',
        placement: 'estimate',
        durationThreshold: 200,
        noteOffShiftTolerance: 0.2,
      },
    },
    // Written last, and run before both: the chain runs in registry order, not in file order.
    {
      id: 'louder',
      name: 'Modify',
      options: { scope: 'global', aspect: 'velocity', change: 4, noteIDs: ['n_60'] },
    },
  ],
};

const byId = (notes: readonly { 'xml:id': string }[]) => new Map(notes.map((note) => [note['xml:id'], note]));

describe('the recording as the corrections left it', () => {
  test('keeps the velocities of a chord apart, with the correction made', () => {
    const { ground, corrected } = runFit(work, rolledChord());

    const before = byId(corrected.notes);
    expect(before.get('n_60')).toMatchObject({ velocity: 44 });
    expect(before.get('n_67')).toMatchObject({ velocity: 60 });

    // What the fitters left, for contrast: one velocity for the whole chord.
    const after = ground.notes.map((note) => note.velocity);
    expect(new Set(after).size).toBe(1);
  });

  test('keeps the onsets of a rolled chord apart', () => {
    const { corrected } = runFit(work, rolledChord());

    const onsets = corrected.notes.map((note) => note['milliseconds.date']).sort((a, b) => a - b);
    expect(onsets[1] - onsets[0]).toBe(1000);
  });

  test('is a copy, which the chain does not go on writing into', () => {
    const { ground, corrected } = runFit(work, rolledChord());

    for (const note of corrected.notes) expect(ground.notes).not.toContain(note);
  });
});

describe('the recording as the choice left it', () => {
  test('is the roll as read, before the correction made to it', () => {
    const { chosen, corrected } = runFit(work, rolledChord());

    expect(byId(chosen.notes).get('n_60')).toMatchObject({ velocity: 40 });
    expect(byId(corrected.notes).get('n_60')).toMatchObject({ velocity: 44 });
  });

  test('is on the clock of the other copies, and a copy of its own', () => {
    // The correction and a tempo, which moves the first onset to zero after both copies are taken.
    // Without the spread, which would collapse the chord onto its later onset and move the zero
    // further.
    const tempo: WorkFile = {
      ...work,
      provenance: [
        ...work.provenance.filter((call) => call.id === 'louder'),
        { id: 'tempo', name: 'InsertTempo', options: { scope: 'global', from: 0, to: 720, bpm: 60, beatLength: 0.25 } },
      ],
    };
    const { chosen, corrected } = runFit(tempo, rolledChord());

    const onsets = (notes: typeof chosen.notes) => notes.map((note) => note['milliseconds.date']).sort((a, b) => a - b);
    expect(onsets(chosen.notes)).toEqual([0, 1000]);
    expect(onsets(corrected.notes)).toEqual([0, 1000]);
    for (const note of chosen.notes) expect(corrected.notes).not.toContain(note);
  });
});

describe('the zero the chain moves the recording to', () => {
  test('is recorded, so a copy taken before can be moved by as much', () => {
    const alignment = rolledChord();
    alignment.shiftToFirstOnset();

    expect(alignment.shifted).toBe(500);
    expect(alignment.allNotes.map((note) => note['milliseconds.date'])).toEqual([0, 1000]);
  });

  test('adds up over several moves', () => {
    const alignment = rolledChord();
    alignment.shiftBy(200);
    alignment.shiftToFirstOnset();

    expect(alignment.shifted).toBe(500);
  });
});
