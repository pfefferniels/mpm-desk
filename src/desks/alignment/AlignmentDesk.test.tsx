import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { mountOnce, settle } from '../../test/desk';
import { publishedPath } from '../../test/published';
import { AlignmentDesk } from './AlignmentDesk';

// The desk over an alignment the document already holds, as a reopened project shows it.

const mei = readFileSync(publishedPath('mei'), 'utf-8');

let desk: HTMLElement;
let bar: HTMLElement;

beforeAll(async () => {
    ({ desk, bar } = await mountOnce(AlignmentDesk, mei));
    await settle(() => desk.querySelector('.alignment-matched') !== null, 50);
}, 180_000);

describe('the alignment desk, over a recording the document already holds', () => {
    it('draws the score along the time it was played in', () => {
        expect(desk.querySelectorAll('.note').length).toBeGreaterThan(50);
        expect(desk.querySelector('.performanceRuler')).not.toBeNull();
    });

    it('colours the notes the recording answered to, with no model having run', () => {
        // Read out of the MEI's own <when> elements
        expect(desk.querySelectorAll('.alignment-matched').length).toBeGreaterThan(50);
    });

    it('offers the takes the score itself holds, not only the ones somebody opened', () => {
        const recordings = bar.querySelector<HTMLSelectElement>('[aria-label="Recording"]');
        expect(recordings).not.toBeNull();
        expect(recordings!.options.length).toBe(2);
    });

    it('will not align without a recording to align against', () => {
        expect(bar.textContent).toContain('Align');
        expect(bar.querySelector('button:disabled')).not.toBeNull();
    });
});
