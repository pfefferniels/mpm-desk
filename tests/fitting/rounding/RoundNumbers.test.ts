/**
 * Rounding, over the shipped fitted document, an older run that also carries attributes MPM does
 * not name. The published `performance.mpm` is read beside it for attributes added since.
 */
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { publishedPath } from '../../../src/test/published';
import { Alignment } from '../../../src/fitting/alignment';
import { exportMPM, getInstructions, parseMPM } from '../../../src/fitting/instructions/index';
import { RoundNumbers } from '../../../src/fitting/transformers/rounding/RoundNumbers';
import { runCall } from '../../../src/fitting/transformers/Transformer';
import { buildChain } from '../../../src/fitting/chain';
import { at } from '../../support/at';

const source = readFileSync('src/test/fixtures/performance.mpm', 'utf-8');

/** The transformer, run the way the chain runs it. `RoundNumbers` reads no note. */
const rounded = (xml: string): string => {
  const mpm = parseMPM(xml);
  runCall(RoundNumbers, { options: {} }, new Alignment([]), mpm);
  return exportMPM(mpm);
};

/** Every element of a serialized document, in document order, with its attributes in theirs. */
const walk = (xml: string) => {
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  return [...document.getElementsByTagName('*')].map((element) => ({
    name: element.localName,
    attributes: [...element.attributes].map((attribute) => ({
      name: attribute.name,
      value: attribute.value,
    })),
  }));
};

/** The fixture as espressivo reads and writes it back, since a parse re-sorts maps by date. */
const baseline = exportMPM(parseMPM(source));
const once = rounded(source);

/** What this fixture carries that MPM does not name, which rounding leaves as it was found. */
const NOT_MPM = ['tempo@endDate', 'dynamics@endDate', 'ornament@intensity'];

/** `element@attribute` for every attribute of a document, so a pair can be named. */
const pairs = (xml: string) =>
  walk(xml).flatMap(({ name, attributes }) =>
    attributes.map((attribute) => ({ key: `${name}@${attribute.name}`, value: attribute.value })),
  );

/** Numeric attributes with more than four decimals; a date-built id is a name, not a number. */
const overPrecise = (xml: string) =>
  pairs(xml).filter(
    ({ value }) => Number.isFinite(Number(value)) && /\.\d{5,}/.test(value),
  );

describe('RoundNumbers', () => {
  test('leaves no number with more than four decimal places', () => {
    expect(overPrecise(once).filter(({ key }) => !NOT_MPM.includes(key))).toEqual([]);
  });

  test('rounds a time value and keeps its unit', () => {
    const lengths = pairs(once)
      .filter(({ key }) => key === 'temporalSpread@frameLength')
      .map(({ value }) => value);
    expect(pairs(source).map(({ value }) => value)).toContain('49.666666666666664ticks');
    expect(lengths).toContain('49.6667ticks');
    expect(lengths.filter((value) => !/^\d+(\.\d{1,4})?ticks$/.test(value))).toEqual([]);
  });

  test('rounds every number the chain writes today', () => {
    const shipped = readFileSync(publishedPath('performance'), 'utf-8');
    expect(overPrecise(rounded(shipped))).toEqual([]);
  });

  test('leaves an attribute MPM does not name exactly as it found it', () => {
    const before = pairs(baseline).filter(({ key }) => NOT_MPM.includes(key));
    // The fixture has to hold them, or this asserts nothing.
    expect(before.length).toBeGreaterThan(0);
    expect(pairs(once).filter(({ key }) => NOT_MPM.includes(key))).toEqual(before);
  });

  test('moves no value by more than half of the last place it keeps', () => {
    const before = walk(baseline);
    const after = walk(once);

    const moved = before.flatMap(({ attributes }, index) =>
      attributes.flatMap((attribute, position) => {
        const twin = at(at(after, index, 'element').attributes, position, 'attribute');
        const original = Number(attribute.value);
        const written = Number(twin.value);
        if (!Number.isFinite(original) || !Number.isFinite(written)) return [];
        // Strictly `<= 0.00005`; the tolerance is for the double arithmetic, not for the rule.
        return Math.abs(written - original) > 0.00005 + 1e-12
          ? [`@${attribute.name}: ${attribute.value} became ${twin.value}`]
          : [];
      }),
    );
    expect(moved).toEqual([]);
  });

  test('changes the shape of the document in no way at all', () => {
    const before = walk(baseline);
    const after = walk(once);

    expect(after.map((element) => element.name)).toEqual(before.map((element) => element.name));
    expect(after.map((element) => element.attributes.map((a) => a.name))).toEqual(
      before.map((element) => element.attributes.map((a) => a.name)),
    );
  });

  test('leaves alone what is not a measurement', () => {
    const before = walk(baseline);
    const after = walk(once);

    const named = ['id', 'name', 'name.ref', 'noteid', 'note.order', 'controller', 'time.unit'];
    const changed = before.flatMap(({ attributes }, index) =>
      attributes.flatMap((attribute, position) => {
        if (!named.some((name) => attribute.name === name || attribute.name.endsWith(`:${name}`)))
          return [];
        const twin = at(at(after, index, 'element').attributes, position, 'attribute');
        return twin.value === attribute.value ? [] : [`@${attribute.name}: ${twin.value}`];
      }),
    );
    expect(changed).toEqual([]);
  });

  test('is idempotent', () => {
    expect(rounded(once)).toBe(once);
  });

  test('is answerable for nothing it restates', () => {
    const mpm = parseMPM(source);
    const created = runCall(RoundNumbers, { options: {} }, new Alignment([]), mpm);
    // Otherwise `runCall` credits this call with every instruction it rewrote
    expect(getInstructions(mpm).length).toBeGreaterThan(0);
    expect(created).toEqual([]);
  });

  test('the chain runs it last, and runs it whether or not a file asked for it', () => {
    const names = buildChain([]).calls.map((call) => call.name);
    expect(names).toContain('RoundNumbers');
    expect(names.at(-1)).toBe('RoundNumbers');
  });

  test('a saved call naming it is dropped rather than run twice', () => {
    const { calls } = buildChain([{ id: 'saved', name: 'RoundNumbers', options: {} }]);
    expect(calls.filter((call) => call.name === 'RoundNumbers')).toHaveLength(1);
    expect(calls.map((call) => call.id)).not.toContain('saved');
  });
});
