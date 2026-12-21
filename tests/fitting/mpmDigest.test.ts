/**
 * A structural digest of what the chain produces: a recorder, not an assertion.
 *
 * `MIGRATION_DIGEST=1 npx vitest run tests/fitting/mpmDigest.test.ts` writes one line per
 * instruction element of every round-trip case to `tests/fitting/fixtures/mpm-digest.txt`, with
 * attributes sorted. A digest taken before and after a behaviour-preserving change must match,
 * except for attributes espressivo omits at their default and last-digit float noise.
 */
// [knowledge] The shipped digest describes espressivo's chain, not this one: re-record it before
// comparing against it.
import { describe, test } from 'vitest';
import { writeFileSync } from 'fs';
import { join } from 'path';
// The platform parser, not espressivo's `Builder`, which cannot list an element's attributes.
import { allCases } from './roundtrip/cases';
import { roundTrip } from './roundtrip/harness';

const OUT = join(import.meta.dirname, 'fixtures', 'mpm-digest.txt');

/**
 * Renames each distinct uuid to `#0`, `#1`, … in first-seen order: `ensureDefaultStyle` mints the
 * `<style>` switch's `@xml:id` with `v4()`.
 */
const canonicalIds = (attributes: string[], seen: Map<string, string>): string[] =>
  attributes.map((a) =>
    a.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, (id) => {
      const known = seen.get(id);
      if (known !== undefined) return known;
      const fresh = `#${String(seen.size)}`;
      seen.set(id, fresh);
      return fresh;
    }),
  );

/** Every element of an MPM document, as `path :: name attr=value …` with attributes sorted. */
const digest = (xml: string): string[] => {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const lines: string[] = [];
  const seen = new Map<string, string>();

  const walk = (element: Element, path: string) => {
    const here = `${path}/${element.localName}`;
    const attributes = canonicalIds(
      [...element.attributes].map((a) => `${a.name}="${a.value}"`).sort(),
      seen,
    );
    // Containers carry no information of their own; only leaves and named things are listed.
    if (attributes.length > 0) lines.push(`${here} ${attributes.join(' ')}`);
    for (const child of [...element.childNodes]) if (child instanceof Element) walk(child, here);
  };

  const root = doc.documentElement;
  if (root) walk(root, '');
  return lines;
};

describe('mpm digest', () => {
  test.runIf(process.env.MIGRATION_DIGEST)(
    'records what the chain writes',
    () => {
      const lines: string[] = [];
      for (const spec of allCases) {
        lines.push(`### ${spec.name}`);
        const result = roundTrip(spec);
        lines.push(...digest(result.fittedXml).map((l) => `  ${l}`));
      }
      writeFileSync(OUT, `${lines.join('\n')}\n`);
      console.log(`wrote ${String(lines.length)} lines to ${OUT}`);
    },
    300_000,
  );
});
