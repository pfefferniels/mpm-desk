import { describe, expect, test, vi } from 'vitest';
import { Alignment, type AlignedNote } from '../../../src/fitting/alignment';
import {
  ProcessVoices,
  type ProcessVoicesOptions,
} from '../../../src/fitting/transformers/voices/index';
import { runCall } from '../../../src/fitting/transformers/Transformer';
import { call } from '../../../src/fitting/calls';
import { createMpm, getInstructions, performanceOf } from '../../../src/fitting/instructions/index';

const note = (
  id: string,
  staff: string,
  layer: string,
  date: number,
  part = Number(staff),
): AlignedNote => ({
  'xml:id': id,
  part,
  staff,
  layer,
  date,
  duration: 720,
  pitchname: 'c',
  accidentals: 0,
  octave: 4,
  'midi.pitch': 60,
  velocity: 64,
  'milliseconds.date': date,
  'milliseconds.date.end': date + 500,
});

/** Two staves of two voices each, one note per voice per beat. */
const score = () =>
  new Alignment([
    note('a1', '1', '1', 0),
    note('a2', '1', '2', 0),
    note('b1', '2', '1', 720),
    note('b2', '2', '2', 720),
  ]);

const partsOf = (msm: Alignment) =>
  Object.fromEntries(msm.allNotes.map((n) => [n['xml:id'], n.part]));

describe('ProcessVoices', () => {
  test('an empty layout is the identity, down to the note objects', () => {
    const msm = score();
    const before = [...msm.allNotes];

    ProcessVoices.run({ parts: [] }, msm, createMpm());

    // `toBe`: an untouched file must not reallocate, or every memo keyed on a note is invalidated
    expect(msm.allNotes).toHaveLength(before.length);
    before.forEach((original, index) => {
      expect(msm.allNotes[index]).toBe(original);
    });
  });

  test('folds voices into the parts a layout names', () => {
    const msm = score();
    ProcessVoices.run({
      parts: [
        { number: 1, name: 'melody', voices: ['1/1'] },
        { number: 2, name: 'accompaniment', voices: ['1/2', '2/1', '2/2'] },
      ],
      moves: [],
    }, msm, createMpm());

    expect(partsOf(msm)).toEqual({ a1: 1, a2: 2, b1: 2, b2: 2 });
  });

  // It has no row, but the rendered score holds it, and in the part its voice is laid out in.
  test('lays a tied principal out with its voice', () => {
    const msm = score();
    msm.tiedPrincipals = [
      {
        'xml:id': 'p',
        part: 1,
        staff: '1',
        layer: '2',
        date: 720,
        duration: 2160,
        pitchname: 'f',
        accidentals: 0,
        octave: 3,
        'midi.pitch': 53,
      },
    ];
    ProcessVoices.run({
      parts: [
        { number: 1, name: 'melody', voices: ['1/1'] },
        { number: 2, name: 'accompaniment', voices: ['1/2', '2/1', '2/2'] },
      ],
      moves: [],
    }, msm, createMpm());

    expect(msm.tiedPrincipals.map((n) => n.part)).toEqual([2]);
  });

  test('a voice no part names keeps the part it was in', () => {
    const msm = score();
    ProcessVoices.run({
      parts: [{ number: 3, name: '', voices: ['1/1'] }],
      moves: [],
    }, msm, createMpm());

    expect(partsOf(msm)).toEqual({ a1: 3, a2: 1, b1: 2, b2: 2 });
  });

  test('a move by id overrides the voice layout', () => {
    const msm = score();
    ProcessVoices.run({
      parts: [{ number: 1, name: '', voices: ['1/1', '1/2', '2/1', '2/2'] }],
      moves: [{ part: 1, select: { noteIDs: ['b1'] } }],
    }, msm, createMpm());

    expect(partsOf(msm)).toEqual({ a1: 1, a2: 1, b1: 1, b2: 1 });
  });

  test('a move by voice and range takes that voice over a half-open interval', () => {
    // `to` is the first tick after the stretch, so `late` is outside it
    const msm = new Alignment([
      note('early', '2', '2', 0),
      note('inside', '2', '2', 720),
      note('late', '2', '2', 1440),
      note('other', '2', '1', 720),
    ]);

    ProcessVoices.run({
      parts: [
        { number: 1, name: 'melody', voices: [] },
        { number: 2, name: '', voices: ['2/1', '2/2'] },
      ],
      moves: [{ part: 1, select: { voice: '2/2', from: 720, to: 1440 } }],
    }, msm, createMpm());

    expect(partsOf(msm)).toEqual({ early: 2, inside: 1, late: 2, other: 2 });
  });

  test('the later of two moves over one note wins', () => {
    const msm = score();
    ProcessVoices.run({
      parts: [
        { number: 1, name: '', voices: ['1/1', '1/2'] },
        { number: 2, name: '', voices: ['2/1', '2/2'] },
      ],
      moves: [
        { part: 2, select: { noteIDs: ['a1'] } },
        { part: 1, select: { noteIDs: ['a1'] } },
      ],
    }, msm, createMpm());

    expect(partsOf(msm)['a1']).toBe(1);
  });

  test('leaves the notes sorted by date, which NotesProvider binary-searches', () => {
    const msm = score();
    ProcessVoices.run({
      parts: [{ number: 1, name: '', voices: ['1/1', '1/2', '2/1', '2/2'] }],
      moves: [],
    }, msm, createMpm());

    const dates = msm.allNotes.map((n) => n.date);
    expect(dates).toEqual([...dates].sort((a, b) => a - b));
  });

  test('names the MPM part of a part that holds notes, and no other', () => {
    const msm = score();
    const mpm = createMpm();

    ProcessVoices.run({
      parts: [
        { number: 1, name: 'melody', voices: ['1/1', '1/2'] },
        { number: 2, name: 'accompaniment', voices: ['2/1', '2/2'] },
        // Named, but empty: an empty `<part>` in the performance describes nothing
        { number: 4, name: 'nobody', voices: [] },
      ],
      moves: [],
    }, msm, mpm);

    const part = (number: number) =>
      performanceOf(mpm.record)?.parts.find((candidate) => candidate.number === number);
    expect(part(1)?.name).toBe('melody');
    expect(part(2)?.name).toBe('accompaniment');
    expect(part(4)).toBeUndefined();
  });

  test('is answerable for nothing: it writes no instruction', () => {
    const msm = score();
    const mpm = createMpm();
    const layout: ProcessVoicesOptions = {
      parts: [{ number: 1, name: 'melody', voices: ['1/1', '1/2', '2/1', '2/2'] }],
      moves: [],
    };

    // `runCall` diffs every instruction, and naming a part writes no instruction
    const created = runCall(ProcessVoices, call('ProcessVoices', layout), msm, mpm);

    expect(created).toEqual([]);
    expect(getInstructions(mpm)).toEqual([]);
  });

  test('has no range — a layout is not a place in the score', () => {
    // Even with a move selecting notes: a call that writes no instruction is about no place
    const layout: ProcessVoicesOptions = {
      parts: [{ number: 1, name: '', voices: ['1/1'] }],
      moves: [{ part: 1, select: { noteIDs: ['a1'] } }],
    };

    expect(ProcessVoices.range(layout, score())).toBeUndefined();
  });

  describe('reports a layout it will not repair', () => {
    const layoutIsReported = (options: ProcessVoicesOptions) => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      ProcessVoices.run(options, score(), createMpm());
      const said = errors.mock.calls.map((args) => String(args[0])).join('\n');
      errors.mockRestore();
      return said;
    };

    test('a part numbered below one, which is no scope at all', () => {
      expect(
        layoutIsReported({ parts: [{ number: 0, name: '', voices: ['1/1'] }], moves: [] }),
      ).toContain('is not a part');
    });

    test('a part on the drum channel', () => {
      // `Alignment.build` writes `midiChannel: number - 1` with no channel-10 skip
      expect(
        layoutIsReported({ parts: [{ number: 10, name: '', voices: ['1/1'] }], moves: [] }),
      ).toContain('drum channel');
    });

    test('two parts under one number', () => {
      expect(
        layoutIsReported({
          parts: [
            { number: 1, name: '', voices: ['1/1'] },
            { number: 1, name: '', voices: ['1/2'] },
          ],
          moves: [],
        }),
      ).toContain('two parts are numbered 1');
    });

    test('a voice two parts both claim', () => {
      expect(
        layoutIsReported({
          parts: [
            { number: 1, name: '', voices: ['1/1'] },
            { number: 2, name: '', voices: ['1/1'] },
          ],
          moves: [],
        }),
      ).toContain('is claimed by parts 1 and 2');
    });

    test('a move naming a part the layout has no entry for', () => {
      expect(
        layoutIsReported({
          parts: [{ number: 1, name: '', voices: ['1/1'] }],
          moves: [{ part: 7, select: { noteIDs: ['a1'] } }],
        }),
      ).toContain('names part 7');
    });
  });
});
