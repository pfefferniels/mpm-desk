import { describe, expect, test } from 'vitest';
import {
  createMpm,
  type Fields,
  insertInstruction,
  type Mpm,
} from '../../../src/fitting/instructions/index';
import { generateId } from '../../../src/fitting/transformers/Transformer';

const tempo = (date: number, id: string): Fields<'tempo'> => ({
  id,
  date,
  bpm: 60,
  beatLength: 0.25,
});

const addTempo = (mpm: Mpm, id: string) => insertInstruction(mpm, 'tempo', 'global', tempo(0, id));

const withTempos = (...ids: string[]) => {
  const mpm = createMpm();
  for (const id of ids) addTempo(mpm, id);
  return mpm;
};

/** An `xml:id` suffix is the first free index at the date, not the count of instructions there. */
describe('generateId', () => {
  test('takes the bare name when the date holds nothing', () => {
    expect(generateId('tempo', 0, createMpm())).toBe('tempo_0');
  });

  test('counts up while ids are taken', () => {
    const mpm = withTempos('tempo_0');
    expect(generateId('tempo', 0, mpm)).toBe('tempo_0_1');

    addTempo(mpm, 'tempo_0_1');
    expect(generateId('tempo', 0, mpm)).toBe('tempo_0_2');
  });

  test('does not reissue an id a removal left a hole before', () => {
    // Two instructions at the date, so counting answers `tempo_0_2`, which is taken.
    const mpm = withTempos('tempo_0_1', 'tempo_0_2');

    expect(generateId('tempo', 0, mpm)).toBe('tempo_0');
  });

  test('skips over a hole in the middle of the run', () => {
    const mpm = withTempos('tempo_0', 'tempo_0_2');

    expect(generateId('tempo', 0, mpm)).toBe('tempo_0_1');
  });

  test('a different date is a different name, not a different suffix', () => {
    const mpm = withTempos('tempo_0');

    expect(generateId('tempo', 720, mpm)).toBe('tempo_720');
  });

  test('an id taken in another scope is taken here too', () => {
    // An id is unique only if it is unique across the whole document
    const mpm = createMpm();
    insertInstruction(mpm, 'tempo', 0, tempo(0, 'tempo_0'));

    expect(generateId('tempo', 0, mpm)).toBe('tempo_0_1');
  });
});
