/**
 * The voices of a score, as the alignment can see them.
 *
 * A voice is one `<layer>` of one `<staff>`, not a part: every layer of a staff arrives in one MSM
 * part.
 */
import { elementAt } from 'espressivo';
import type { AlignedNote, Alignment } from './alignment';

export interface Voice {
  /** `staff@n`. Also the `<part @number>` its notes are in before any layout is applied. */
  staff: string;
  /** `layer@def` else `layer@n` else `''`. */
  layer: string;
  /** {@link voiceKey} of the two above: what a layout names. */
  key: string;
  /** How many distinct notes (`xml:id`s, not alignment rows) are in it. */
  notes: number;
  /** The part holding most of its notes as the alignment stands, 1-based. */
  part: number;
}

/** The name a layout knows a voice by. */
// [knowledge] Keep the separator: concatenating would spell staff 1 / layer 11 and staff 11 /
// layer 1 both `111`.
export const voiceKey = (of: Pick<AlignedNote, 'staff' | 'layer'>): string =>
  `${of.staff}/${of.layer}`;

/** What to call a voice when nothing else does. */
export const voiceLabel = (voice: Voice): string =>
  voice.layer ? `Staff ${voice.staff}, voice ${voice.layer}` : `Staff ${voice.staff}`;

/** Compares two `@n` values numerically where both parse, lexically where they do not. */
const compareN = (a: string, b: string): number => {
  const x = Number(a);
  const y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
  return a.localeCompare(b);
};

/** What a voice's notes were found to be, before it is said in one line. */
interface Tally {
  staff: string;
  layer: string;
  /** Distinct `xml:id`s, which is what {@link Voice.notes} reports. */
  ids: Set<string>;
  /** Part ⇒ how many of the voice's notes are in it, for {@link homePart}. */
  perPart: Map<number, number>;
}

/** Every voice the notes use, in score order: by staff, then by layer. */
export const voicesOf = (msm: Alignment): Voice[] => {
  const tallies = new Map<string, Tally>();

  for (const note of msm.allNotes) {
    const key = voiceKey(note);
    const tally = tallies.get(key) ?? {
      staff: note.staff,
      layer: note.layer,
      ids: new Set<string>(),
      perPart: new Map<number, number>(),
    };
    tallies.set(key, tally);
    tally.ids.add(note['xml:id']);
    tally.perPart.set(note.part, (tally.perPart.get(note.part) ?? 0) + 1);
  }

  return [...tallies]
    .map(([key, tally]) => ({
      staff: tally.staff,
      layer: tally.layer,
      key,
      notes: tally.ids.size,
      part: homePart(tally.perPart),
    }))
    .sort((a, b) => compareN(a.staff, b.staff) || compareN(a.layer, b.layer));
};

/** The part holding most of a voice, the lowest-numbered where two hold as much. */
const homePart = (perPart: ReadonlyMap<number, number>): number =>
  elementAt(
    [...perPart].sort(([aPart, a], [bPart, b]) => b - a || aPart - bPart),
    0,
    'the parts a voice is spread over',
  )[0];
