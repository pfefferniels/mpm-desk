/**
 * The shipped reconstruction against the chain that produces it, byte for byte except for
 * espressivo's minted `meico_<uuid>` ids, which nothing references and nothing here can stabilise.
 */
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { publishedPath, type Published } from '../src/test/published';
import { recordArtefacts } from './recordArtefacts';

/** The ids espressivo mints for the elements a conversion invents. */
const withoutMintedIds = (xml: string): string => xml.replace(/ xml:id="meico_[^"]*"/g, '');

const shipped = (file: Published) => readFileSync(publishedPath(file), 'utf-8');

describe('the published files are what the chain produces', () => {
    const recorded = recordArtefacts();

    test('the work file records the outcomes this chain reports', () => {
        expect(shipped('work')).toBe(recorded.work);
    });

    test('the performance is the one this chain writes, id for id', () => {
        expect(shipped('performance')).toBe(recorded.performance);
    });

    test('the score is the one this conversion makes of the MEI', () => {
        expect(withoutMintedIds(shipped('score'))).toBe(withoutMintedIds(recorded.score));
    });
});
