import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import type { VerovioToolkit } from 'verovio/esm';
import { publishedPath } from '../test/published';
import { defaultOptions, loadVerovio, renderScore, supportsOption } from './toolkit';

/** What the vendored build is, asked of the build itself; slow, as it loads the 7 MB module. */
const mei = readFileSync(publishedPath('mei'), 'utf-8');

/** The `@source` of the recording the published `work.json`'s `MakeChoice` prefers. */
const RECORDING = '#take-c9050e75-97a8-4862-9533-0f4b1439802b';

let toolkit: VerovioToolkit;

beforeAll(async () => {
    toolkit = await loadVerovio();
}, 60_000);

describe('the vendored toolkit', () => {
    test('is the fork, which knows the performance options', () => {
        const { groups } = toolkit.getAvailableOptions();

        expect(groups['8-performance'], 'no performance group — is vendor/verovio the fork?')
            .toBeDefined();
        expect(Object.keys(groups['8-performance']!.options)).toContain('performanceAlignment');
    });

    test('was built at or after a1746b1a9, so the clock can divide the systems', () => {
        // If this fails the vendored build is stale: run `npm run verovio:build`.
        expect(supportsOption(toolkit, 'performanceBreaks')).toBe(true);
    });

    test('does not know an option nobody added', () => {
        expect(supportsOption(toolkit, 'performanceNonsense')).toBe(false);
    });
});

describe('rendering the transcription', () => {
    let svg: string;

    beforeAll(() => {
        svg = renderScore(toolkit, mei).join('');
    }, 60_000);

    test('puts the raw MEI xml:id on data-id, and not on id', () => {
        // The colouring rests on this: `[data-id]` carries the MEI `xml:id` verbatim.
        expect(svg).toContain('data-id="npk4lw6"');
        // `[^-]` keeps this from matching the `-id=` of `data-id`.
        expect(svg).not.toMatch(/[^-]id="npk4lw6"/);
    });

    test('marks every note with the voice that drew it', () => {
        expect(svg).toMatch(/<g[^>]*data-class="staff"[^>]*data-n="1"/);
        expect(svg).toMatch(/<g[^>]*data-class="layer"[^>]*data-n="2"/);
        expect(svg).toMatch(/<g[^>]*data-class="measure"[^>]*data-n="1"/);
    });

    test('draws every notehead the MEI has', () => {
        // The MSM has 476: 43 tie ends fold into their start notes, 13 graces are not converted.
        const notes = [...svg.matchAll(/<g[^>]*data-class="note"/g)];
        expect(notes).toHaveLength(532);
    });

    test('leaves the note group unpainted, so the part hue has it to itself', () => {
        // The fork's velocity opacity and unmatched `mark` would paint the note's `<g>`.
        const openings = [...svg.matchAll(/<g[^>]*data-class="note"[^>]*>/g)].map((m) => m[0]);
        expect(openings.length).toBeGreaterThan(0);
        expect(openings.filter((tag) => /\bopacity=/.test(tag))).toEqual([]);
        expect(openings.filter((tag) => /\bfill=/.test(tag))).toEqual([]);
    });
});

describe('the performed layout', () => {
    test('lays the score out along the recording it is pointed at', () => {
        const performed = renderScore(toolkit, mei, {
            performanceAlignment: true,
            performanceRecording: RECORDING,
        }).join('');

        expect(performed).toMatch(/<g[^>]*data-class="note"[^>]*data-perf-onset="\d+"/);
    });

    test('the notated layout carries no performed time at all', () => {
        expect(renderScore(toolkit, mei).join('')).not.toContain('data-perf-onset');
    });

    test('resets options between renders, so one render cannot leak into the next', () => {
        expect(defaultOptions.performanceAlignment).toBe(false);
        expect(renderScore(toolkit, mei).join('')).not.toContain('data-perf-onset');
    });
});
