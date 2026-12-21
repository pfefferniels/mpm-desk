import { describe, expect, test } from 'vitest';
import {
  createMpm,
  exportMPM,
  getInstructions,
  insertInstruction,
  type Mpm,
  parseMPM,
  updateInstruction,
} from '../../../src/fitting/instructions/index';
import { at } from '../../support/at';

/** The attribute names of the first `<tempo>`, in serialized order. */
const tempoAttributeOrder = (mpm: Mpm) => {
  const tag = exportMPM(mpm).match(/<tempo [^>]*\/>/)![0];
  return [...tag.matchAll(/([a-zA-Z:.]+)=/g)].map((m) => m[1]);
};

const written = () => {
  const mpm = createMpm();
  const tempo = insertInstruction(mpm, 'tempo', 'global', {
    id: 't1',
    date: 0,
    bpm: 120,
    beatLength: 0.25,
  });
  return { mpm, tempo };
};

/**
 * Attribute order is espressivo's, and it is stable under editing.
 *
 * The order itself moved with the port: mpmify's own writer put `xml:id` second, because its
 * schema table listed the attributes every dated instruction shares before the ones a `<tempo>`
 * adds. espressivo writes a node's modelled attributes in the order of its record table, the
 * instruction's own attributes first and `xml:id` last, whether the node is new or was read.
 * Neither is more correct — MPM does not order attributes — and nothing downstream reads the
 * document positionally, so what is pinned here is not the order but that *editing does not
 * disturb it*.
 */
describe('editing an instruction', () => {
  test('leaves the attribute where it was in the document', () => {
    const { mpm, tempo } = written();

    const before = tempoAttributeOrder(mpm);
    expect(before).toEqual(['date', 'bpm', 'beatLength', 'xml:id']);

    updateInstruction(mpm, tempo, { bpm: 132 });

    // The edit replaces the node by value, and the writer places every attribute by the
    // table: changing a value cannot move it.
    expect(tempoAttributeOrder(mpm)).toEqual(before);
    expect(exportMPM(mpm)).toContain('bpm="132"');
  });

  // `xml:id` is the attribute an edit can change the identity of the instruction with, and the
  // one most easily written apart from the rest: it lives in the XML namespace.
  test('holds for the namespaced xml:id too', () => {
    const { mpm, tempo } = written();

    updateInstruction(mpm, tempo, { id: 't2' });

    expect(tempoAttributeOrder(mpm)).toEqual(['date', 'bpm', 'beatLength', 'xml:id']);
    expect(exportMPM(mpm)).toContain('xml:id="t2"');
  });

  test('a new attribute lands at its place in the table, displacing none of the others', () => {
    const { mpm, tempo } = written();

    updateInstruction(mpm, tempo, { transitionTo: 90 });

    expect(tempoAttributeOrder(mpm)).toEqual([
      'date',
      'bpm',
      'transition.to',
      'beatLength',
      'xml:id',
    ]);
  });

  test('a document read from text is written back in one order, which an edit keeps', () => {
    const mpm = parseMPM(
      '<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0"><performance name="p" pulsesPerQuarter="720">' +
        '<global><dated><tempoMap>' +
        '<tempo xml:id="t1" bpm="120" date="0" beatLength="0.25"/>' +
        '</tempoMap></dated></global></performance></mpm>',
    );
    const before = tempoAttributeOrder(mpm);

    updateInstruction(mpm, at(getInstructions(mpm, 'tempo', 'global'), 0, 'tempo'), { bpm: 132 });

    expect(tempoAttributeOrder(mpm)).toEqual(before);
    expect(exportMPM(mpm)).toContain('bpm="132"');
  });
});
