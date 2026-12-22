import { beforeAll, describe, expect, it, type Mock } from 'vitest';
import { transcribe } from '../../alignment/transcription';
import { strictRecordings } from '../../alignment/transcription/strictRecordings';
import { click, mountOnce, settle, wait } from '../../test/desk';
import { SOURCE, added, aligned, missing, scoreMei, span } from '../../../tests/alignment/transcription/fixture';
import { AlignmentDesk } from './AlignmentDesk';

// The desk over a document saved and opened again, whose recording holds only what sounded.

const octave = span('x1', 5, 36);
const start = strictRecordings(
    transcribe({
        mei: aligned(scoreMei(), { extra: [octave], unplayed: ['n6'] }),
        source: SOURCE,
        divergences: [added('a', [octave], 'added-octave'), missing('m', ['n6'])],
        spans: [octave],
    }).mei,
);

let desk: HTMLElement;
let setMei: Mock<(mei: string) => void>;
/** Every text the document has been, the latest last */
const written = () => setMei.mock.calls.map(([text]) => text);

const kind = (name: string) =>
    [...document.querySelectorAll('.MuiPopover-paper button')].find(
        (entry) => entry.textContent?.trim() === name,
    );

beforeAll(async () => {
    ({ desk, setMei } = await mountOnce(AlignmentDesk, start, { live: true }));
    await settle(() => desk.querySelector('.alignment-added') !== null);
}, 120_000);

describe('the alignment desk, over a document that was saved', () => {
    it('is handed a recording of notes that sounded and nothing else', () => {
        expect(start).toContain('type="match"');
        expect(start).not.toMatch(/type="(insertion|deletion|substitution|transcribed)"/);
    });

    it('shows what was played differently all the same', () => {
        expect(desk.querySelector('.alignment-added')).not.toBeNull();
    });

    it('writes nothing for being looked at', async () => {
        await wait(1500);
        expect(written()).toHaveLength(0);
    });

    it('takes a change of mind, writes it once, and is quiet again', async () => {
        await click(desk.querySelector('.alignment-added'));
        await settle(() => document.querySelector('.MuiPopover-paper .alignment-bar svg') !== null);

        await click(kind('Grace'));
        await settle(() => written().length > 0);
        expect(written().at(-1)).toContain('grace=');

        const count = written().length;
        await wait(1500);
        expect(written()).toHaveLength(count);
    });

    it('saves what it wrote as the same kind of document again', () => {
        const saved = strictRecordings(written().at(-1)!);

        expect(saved).not.toMatch(/type="(insertion|deletion|substitution|transcribed)"/);
        expect(saved).toContain('grace=');
        // The note that was not played is still said so by nothing pointing at it
        expect(saved).not.toContain('data="#n6"');
    });
});
