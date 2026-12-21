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
import {
  AbstractTransformer,
  type TransformationOptions,
} from '../../../src/fitting/transformers/Transformer';

/**
 * mpmify never authors a non-finite attribute; it still reads one.
 *
 * `String(NaN)` is `'NaN'`, and `'NaN'` is a perfectly well-formed attribute value — the
 * document stays schema-valid while saying something no renderer can act on, and the fit that
 * produced it is several steps away by the time anyone notices.
 *
 * The guard is espressivo's authoring: every write is a call that returns a new document or a
 * fault, and a NaN or an infinity, like an instruction with no `xml:id`, is a fault. There is no
 * way into the document around it — no live map to write through — so a check at the write
 * covers every path in. `AbstractTransformer.run` names the transformer that made the write.
 *
 * Reading is deliberately not symmetrical: files written before the guard existed contain such
 * values, and refusing to parse them would make old work unopenable rather than diagnosable.
 */

/** A transformer that writes exactly what it is told, so the guard is what is under test. */
class WritesTempo extends AbstractTransformer<TransformationOptions> {
  readonly name = 'WritesTempo';
  readonly requires = [];
  constructor(
    private readonly bpm: number,
    // Not `id` — the base class has a public one. No default: a default fires on an
    // explicit `undefined`, which is exactly the case one of these tests is about.
    private readonly elementId?: string,
  ) {
    super({});
  }
  range() {
    return undefined;
  }
  protected transform(_msm: Alignment, mpm: Mpm) {
    insertInstruction(mpm, 'tempo', 'global', {
      id: this.elementId,
      date: 0,
      bpm: this.bpm,
      beatLength: 0.25,
    });
  }
}

const run = (transformer: AbstractTransformer<TransformationOptions>, mpm: Mpm) =>
  transformer.run(new Alignment([], [{ date: 0, numerator: 4, denominator: 4 }]), mpm);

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

    expect(() => run(new WritesTempo(NaN, 't1'), mpm)).toThrow(
      /^WritesTempo wrote <tempo @bpm>="NaN"/,
    );
    // Refused, not written: the document is as it was before the write.
    expect(getInstructions(mpm, 'tempo', 'global')).toEqual([]);
  });

  test('an infinity is refused too', () => {
    expect(() => run(new WritesTempo(Infinity, 't1'), createMpm())).toThrow(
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
    // Not about finiteness, but the same guard and the same moment: one without an id
    // cannot be named in a call's `elements`, so the call that wrote it goes unattributed and
    // the editor cannot select it from the plot.
    expect(() => run(new WritesTempo(60), createMpm())).toThrow(/^WritesTempo wrote <tempo> has no @xml:id/);
  });
});

describe('a non-finite number already in a document', () => {
  test('a number attribute reads as absent, and is written back as it was found', () => {
    const mpm = read('bpm="60" meanTempoAt="NaN"');

    // `@meanTempoAt` is a number and nothing else, so `NaN` is text that spells no value of its
    // kind: the record keeps it as malformed, and the instruction reads it as unstated.
    const tempo = at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo');
    expect(tempo.meanTempoAt).toBeUndefined();
    const node = at(mapOf(mpm, 'tempo', 'global')!.entries, 0, 'tempo node');
    expect(isMalformed((node as { meanTempoAt: unknown }).meanTempoAt)).toBe(true);
    // Not lost: what the file said is still there to be diagnosed.
    expect(exportMPM(mpm)).toContain('meanTempoAt="NaN"');
  });

  test('@bpm is number-or-name, so a NaN there reads back as NaN, and an edit is refused', () => {
    const mpm = read('bpm="NaN"');

    // `@bpm` may name a tempo ("Allegro"), but "NaN" is not taken for one: it reads as the
    // number it spells, and the document says something no renderer can act on.
    const tempo = at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo');
    expect(tempo.bpm).toBeNaN();
    // Any write of the instruction is a write of its `@bpm` as well, and is refused for it.
    expect(() => updateInstruction(mpm, tempo, { beatLength: 0.5 })).toThrow(
      '<tempo @bpm>="NaN"',
    );
  });
});
