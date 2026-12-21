import { describe, expect, test } from 'vitest';
import { isMalformed } from 'espressivo';
import {
  createMpm,
  exportMPM,
  getInstructions,
  insertInstruction,
  mapOf,
  type Mpm,
  parseMPM,
  updateInstruction,
} from '../../../src/fitting/instructions/index';
import { Alignment } from '../../../src/fitting/alignment';
import { at } from '../../support/at';
import { runCall, transformer } from '../../../src/fitting/transformers/Transformer';

/** mpmify never authors a non-finite attribute, but still reads one so old files open. */

type WritesTempoOptions = { bpm: number; id?: string };

/** A transformer that writes exactly what it is told, so the guard is what is under test. */
const WritesTempo = transformer({
  name: 'WritesTempo',
  range: (): undefined => undefined,
  run({ bpm, id }: WritesTempoOptions, _msm: Alignment, mpm: Mpm): void {
    insertInstruction(mpm, 'tempo', 'global', { id, date: 0, bpm, beatLength: 0.25 });
  },
});

const run = (options: WritesTempoOptions, mpm: Mpm) =>
  runCall(
    WritesTempo,
    { options },
    new Alignment([], [{ date: 0, numerator: 4, denominator: 4 }]),
    mpm,
  );

/** A document an earlier version wrote, with `attributes` on its one `<tempo>`. */
const read = (attributes: string) =>
  parseMPM(
    '<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0"><performance name="p" pulsesPerQuarter="720">' +
      '<global><dated><tempoMap>' +
      `<tempo xml:id="t1" date="0" ${attributes} beatLength="0.25"/>` +
      '</tempoMap></dated></global></performance></mpm>',
  );

describe('a non-finite number never survives a transformer', () => {
  test('NaN is refused, and the message names the transformer and the attribute', () => {
    const mpm = createMpm();

    expect(() => run({ bpm: NaN, id: 't1' }, mpm)).toThrow(
      /^WritesTempo wrote <tempo @bpm>="NaN"/,
    );
    // Refused, not written: the document is as it was before the write.
    expect(getInstructions(mpm, 'tempo', 'global')).toEqual([]);
  });

  test('an infinity is refused too', () => {
    expect(() => run({ bpm: Infinity, id: 't1' }, createMpm())).toThrow(
      /must be a finite number/,
    );
  });

  test('finite numbers are untouched, including zero and negatives', () => {
    const mpm = createMpm();
    const tempo = insertInstruction(mpm, 'tempo', 'global', {
      id: 't1',
      date: 0,
      bpm: 60,
      beatLength: 0.25,
    });

    expect(() =>
      updateInstruction(mpm, tempo, { transitionTo: 0, meanTempoAt: -0.5 }),
    ).not.toThrow();
    expect(exportMPM(mpm)).toContain('transition.to="0"');
    expect(exportMPM(mpm)).toContain('meanTempoAt="-0.5"');
  });

  test('an instruction with no xml:id is refused for the same reason', () => {
    // One without an id cannot be named in a call's `elements`
    expect(() => run({ bpm: 60 }, createMpm())).toThrow(/^WritesTempo wrote <tempo> has no @xml:id/);
  });
});

describe('a non-finite number already in a document', () => {
  test('a number attribute reads as absent, and is written back as it was found', () => {
    const mpm = read('bpm="60" meanTempoAt="NaN"');

    // `@meanTempoAt` is a number only, so "NaN" is kept as malformed and read as unstated
    const tempo = at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo');
    expect(tempo.meanTempoAt).toBeUndefined();
    const node = at(mapOf(mpm, 'tempo', 'global')!.entries, 0, 'tempo node');
    expect(isMalformed((node as { meanTempoAt: unknown }).meanTempoAt)).toBe(true);
    // Not lost: what the file said is still there to be diagnosed.
    expect(exportMPM(mpm)).toContain('meanTempoAt="NaN"');
  });

  test('@bpm is number-or-name, so a NaN there reads back as NaN, and an edit is refused', () => {
    const mpm = read('bpm="NaN"');

    // `@bpm` may name a tempo, but "NaN" reads as the number it spells
    const tempo = at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo');
    expect(tempo.bpm).toBeNaN();
    // Any write of the instruction is a write of its `@bpm` as well, and is refused for it.
    expect(() => updateInstruction(mpm, tempo, { beatLength: 0.5 })).toThrow(
      '<tempo @bpm>="NaN"',
    );
  });
});
