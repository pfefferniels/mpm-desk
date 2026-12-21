import { beforeAll, describe, expect, it, type Mock } from 'vitest';
import { writtenIdOf } from '../../alignment/transcription';
import type { WorkHistoryAction } from '../../model/workReducer';
import { click, mountOnce, settle } from '../../test/desk';
import { aligned, scoreMei, span } from '../../../tests/alignment/transcription/fixture';
import { AlignmentDesk } from './AlignmentDesk';

// Bar 2 has two loose halves: the e5 due at 2500 ms was not played; an f5 came 300 ms later.

const late = span('x1', 2800, 77);
const mei = aligned(scoreMei(), { extra: [late], unplayed: ['n6'] });

let desk: HTMLElement;
let dispatch: Mock<(action: WorkHistoryAction) => void>;

const TOOL = 'button[aria-label="Match a written note"]';
const bar = () => document.querySelector('.MuiPopover-paper .alignment-bar');

beforeAll(async () => {
    ({ desk, dispatch } = await mountOnce(AlignmentDesk, mei));
    await settle(() => desk.querySelector('.alignment-added') !== null);
    await click(desk.querySelector('.alignment-added'));
    await settle(() => bar()?.querySelector('svg') !== null);
}, 120_000);

describe('matching a played note to a written one', () => {
    it('offers it where the bar holds a written note nothing played', () => {
        expect(document.querySelector(TOOL)).not.toBeNull();
        // Nothing is ringed until it is asked for
        expect(bar()?.querySelector('.alignment-pickable')).toBeNull();
    });

    it('rings the written note it could be, once asked', async () => {
        await click(document.querySelector(TOOL));

        expect(document.querySelector(TOOL)?.getAttribute('aria-pressed')).toBe('true');
        expect([...bar()!.querySelectorAll('.alignment-pickable')].map((note) => note.getAttribute('data-id'))).toEqual([
            'n6',
        ]);
    });

    it('records the two as one note when that note is clicked', async () => {
        await click(bar()?.querySelector('[data-id="n6"]'));

        const recorded = dispatch.mock.calls
            .map(([action]) => action as { type: string; alignment?: { edits: Map<string, { is?: string }> } })
            .filter((action) => action.type === 'set-alignment')
            .at(-1)?.alignment;
        expect(recorded?.edits.get(writtenIdOf(late))).toEqual({ is: 'n6' });
    });
});
