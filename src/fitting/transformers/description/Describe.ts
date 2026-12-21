import { Alignment } from '../../alignment';
import type { Range } from '../range';
import { transformer } from '../Transformer';

/** What a remark was made about: the whole piece, a passage, a set of notes, or a direction. */
export interface DescribedPlace {
  kind: 'piece' | 'span' | 'notes' | 'box' | 'arrow';
  /** Ticks. `to` is exclusive: the next onset after the last note described. */
  from: number;
  to: number;
  /** The notes named: all of a set, the two ends of an arrow, none for a passage or the piece. */
  notes: string[];
}

/**
 * Where the words of a remark about the whole piece were written on the describe desk's roll: the
 * score date, in ticks, and the staff position, in roll rows (middle C is 28).
 */
export interface WrittenAt {
  date: number;
  step: number;
}

export interface DescribeOptions {
  /** The remark, in the words it was made in. */
  text: string;
  /**
   * The passage, notes, box or arrow the remark was drawn about. Absent on a remark said only of
   * calls made by hand (`pointsTo`).
   */
  about?: DescribedPlace;
  /** Where a remark about the whole piece was written on the roll; absent: the piece's start. */
  at?: WrittenAt;
  /** The model that turned the remark into calls; null where they were written by hand. */
  model: string | null;
  /** When the remark was made, ISO 8601. */
  date: string | null;
  /**
   * The steps the remark became: registered transformers, or the fitted steps of
   * `src/fitting/description`. Absent in older saved files, which read as none.
   */
  steps: { name: string; options: Record<string, unknown> }[];
  /** The ids of the calls these steps resolve to; rewritten whenever the remarks are resolved. */
  calls: string[];
  /**
   * The ids of calls made by hand that the remark speaks of, without owning them: a run neither
   * passes over nor remakes them. Absent where it points to none.
   */
  pointsTo?: string[];
}

/**
 * A remark in words, the steps it was turned into, and the calls those resolve to. Writes
 * nothing; the calls it names do.
 */
export const Describe = transformer({
  name: 'Describe',

  /** Where it was drawn; none for the whole piece, or for a remark drawn nowhere. */
  range: ({ about }: DescribeOptions): Range | undefined =>
    !about || about.kind === 'piece' ? undefined : { from: about.from, to: about.to },

  /** The notes the remark was drawn over, the end of its passage excluded. */
  evidence({ about }: DescribeOptions, msm: Alignment): string[] {
    if (!about) return [];
    const { kind, from, to, notes } = about;
    if (kind === 'piece') return [];
    if (kind === 'notes' || kind === 'box') return notes;
    return msm.allNotes.filter((note) => note.date >= from && note.date < to).map((note) => note['xml:id']);
  },

  run(): void {
    // Nothing to write.
  },
});
