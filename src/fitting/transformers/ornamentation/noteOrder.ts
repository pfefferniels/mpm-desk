/** The order an arpeggio's notes were struck in, written the way `@note.order` states it. */
// [knowledge] Both ornament fitters must take `@note.order` from here: `fillInAt` keeps whichever
// writes first. Never omit it: espressivo then sorts by ascending pitch, which puts a ramp fitted
// along onsets on the wrong notes (issue #20).
import { head, isNonEmpty, pairwise } from 'espressivo';
import type { AlignedNote, ScoreNote } from '../../alignment';

/** 1 if `arr` strictly ascends, -1 if it strictly descends, otherwise 0. */
const determineSortDirection = (arr: number[]) => {
  const steps = pairwise(arr);
  if (!isNonEmpty(steps)) return 0;

  const [firstFrom, firstTo] = head(steps);
  const direction = Math.sign(firstTo - firstFrom);
  return steps.every(([from, to]) => Math.sign(to - from) === direction) ? direction : 0;
};

/**
 * `@note.order` for a chord already sorted by onset: `ascending pitch` or `descending pitch`
 * where pitch moves that way at every step, otherwise the notes' ids in onset order.
 *
 * @param unseen notes a keyword would take in besides the chord (`ScopedScore.tiedPrincipalsAt`,
 * `ScopedScore.straysAt`); if there are any, the id list is written.
 */
export const noteOrderOf = (
  sortedByOnset: readonly AlignedNote[],
  unseen: readonly ScoreNote[] = [],
): string => {
  const direction =
    unseen.length > 0 ? 0 : determineSortDirection(sortedByOnset.map((note) => note['midi.pitch']));
  if (direction === 1) return 'ascending pitch';
  if (direction === -1) return 'descending pitch';
  return sortedByOnset.map((note) => `#${note['xml:id']}`).join(' ');
};

/**
 * The notes an `<ornament>` visits, in the order it says to visit them, read as espressivo reads
 * `@note.order`. An absent attribute sorts by ascending pitch, as the renderer does.
 *
 * @param notes every note at the ornament's date, in any order
 * @returns the named notes in the stated order, leaving out those the list does not name; a list
 * naming none of them falls back to ascending pitch.
 */
export const sequenceOf = <N extends Pick<AlignedNote, 'xml:id' | 'midi.pitch'>>(
  noteOrder: string | readonly string[] | undefined,
  notes: readonly N[],
): N[] => {
  const stated = (typeof noteOrder === 'string' ? noteOrder : (noteOrder ?? []).join(' ')).trim();
  const byPitch = (descending: boolean) =>
    [...notes].sort((a, b) =>
      descending ? b['midi.pitch'] - a['midi.pitch'] : a['midi.pitch'] - b['midi.pitch'],
    );

  if (stated === 'descending pitch') return byPitch(true);
  if (stated === '' || stated === 'ascending pitch') return byPitch(false);

  const byId = new Map(notes.map((note) => [note['xml:id'], note]));
  const named = stated
    .replace(/#/g, '')
    .split(/\s+/)
    .map((id) => byId.get(id))
    .filter((note): note is N => note !== undefined);

  return named.length === 0 ? byPitch(false) : named;
};
