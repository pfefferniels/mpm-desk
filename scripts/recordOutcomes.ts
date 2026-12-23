/**
 * Writes the three files welte225.org publishes beside the MEI into a checkout of it.
 *
 * Run after any change to the chain, a fitter or the MEI made outside the editor, then commit
 * there.
 *
 *     npx vite-node scripts/recordOutcomes.ts
 */
import { writeFileSync } from 'node:fs';
import { publishedPath } from '../src/test/published';
import { recordArtefacts } from './recordArtefacts';

const recorded = recordArtefacts();

const written = [
    { file: publishedPath('work'), text: recorded.work },
    { file: publishedPath('performance'), text: recorded.performance },
    { file: publishedPath('score'), text: recorded.score },
];
written.forEach(({ file, text }) => writeFileSync(file, text, 'utf-8'));

console.log(`${String(recorded.calls)} calls`);
console.log(`  ${String(recorded.withElements)} carry elements, ${String(recorded.withRange)} carry a range`);
console.log(`wrote ${written.map(({ file }) => file).join(', ')}`);
