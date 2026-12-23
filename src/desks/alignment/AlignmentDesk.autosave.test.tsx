import { beforeAll, describe, expect, it, type Mock } from 'vitest';
import { writtenIdOf } from '../../alignment/transcription';
import { click, mountOnce, settle, wait } from '../../test/desk';
import { aligned, scoreMei, span } from '../../../tests/alignment/transcription/fixture';
import { AlignmentDesk } from './AlignmentDesk';

// The desk over a live document: what it writes is what it reads next.

const octave = span('x1', 5, 36);
const start = aligned(scoreMei(), { extra: [octave], unplayed: ['n6'] });

let desk: HTMLElement;
let setMei: Mock<(mei: string) => void>;
/** Every text the document has been, the latest last */
const written = () => setMei.mock.calls.map(([text]) => text);

const kind = (name: string) =>
    [...document.querySelectorAll('.MuiPopover-paper button')].find(
        (entry) => entry.textContent?.trim() === name,
    );

/** The staff the added note stands on, in the latest text of the document */
const staffOfTheNote = () => {
    const doc = new DOMParser().parseFromString(written().at(-1)!, 'application/xml');
    const note = [...doc.querySelectorAll('note')].find(
        (entry) => entry.getAttribute('xml:id') === writtenIdOf(octave),
    );
    return note?.closest('staff')?.getAttribute('n');
};

beforeAll(async () => {
    ({ desk, setMei } = await mountOnce(AlignmentDesk, start, { live: true }));
    await settle(() => desk.querySelector('.alignment-added') !== null);

    await click(desk.querySelector('.alignment-added'));
    await settle(() => document.querySelector('.MuiPopover-paper .alignment-bar svg') !== null);
}, 120_000);

describe('the alignment desk, over a document that takes what it writes', () => {
    it('writes a change of how the note is written, once', async () => {
        await click(kind('Grace'));
        await settle(() => written().length > 0);
        expect(written().at(-1)).toContain('grace=');

        // The document now holds the page, and saying so again is not a change
        const count = written().length;
        await wait(1500);
        expect(written()).toHaveLength(count);
    });

    it('writes the note back as a note', async () => {
        const count = written().length;
        await click(kind('Notes'));
        await settle(() => written().length > count);

        expect(written().at(-1)).not.toContain('grace=');
        expect(staffOfTheNote()).toBe('2');
    });

    it('writes a change of nothing but where the note stands', async () => {
        const count = written().length;
        await click(document.querySelector('.MuiPopover-paper button[aria-label="Other staff"]'));
        await settle(() => written().length > count);

        expect(written().length).toBeGreaterThan(count);
        expect(staffOfTheNote()).toBe('1');
    });

    it('and is quiet again afterwards', async () => {
        const count = written().length;
        await wait(1500);
        expect(written()).toHaveLength(count);
    });
});
