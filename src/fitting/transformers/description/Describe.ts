import { Alignment } from '../../alignment';
import type { Range } from '../range';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';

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
 * score date they begin at, in ticks, and the staff position they stand on, as the roll counts its
 * rows (middle C is 28). It says where they are drawn and nothing of what the remark is about.
 */
export interface WrittenAt {
  date: number;
  step: number;
}

export interface DescribeOptions extends TransformationOptions {
  /** The remark, in the words it was made in. */
  text: string;
  /**
   * Where the reader drew the remark on the describe desk: the passage, the notes, the box or the
   * arrow the expert is asked about, which nothing else in the document holds.
   *
   * Absent on a remark said of calls made by hand (`pointsTo`): it holds no place of its own, and
   * is where they are. One drawn and then said of calls is where they are too, and is still drawn
   * as it was drawn on the describe desk.
   */
  about?: DescribedPlace;
  /**
   * Where a remark about the whole piece was written on the roll, by a click on the paper there.
   * Absent where it was not written at a place: it is then written at the start of the piece.
   */
  at?: WrittenAt;
  /** The model that turned the remark into calls; null where they were written by hand. */
  model: string | null;
  /** When the remark was made, ISO 8601. */
  date: string | null;
  /**
   * The steps the remark became, as they were written: registered transformers, or the fitted
   * steps of `src/fitting/description` (`FitTempo`, `FitDynamics`, `FitSpread`, `Repeat`).
   *
   * Absent on a call saved before November 2026, which reads as none.
   */
  steps: { name: string; options: Record<string, unknown> }[];
  /**
   * The ids of the calls in the document those steps resolve to. Derived: written again whenever
   * the remarks are resolved.
   */
  calls: string[];
  /**
   * The ids of calls made by hand that the remark speaks of. It points to them and does not own
   * them: a run neither passes over them nor makes them again, and they stay where the remark is
   * said anew or taken out. A pointer to a call the document no longer holds goes with that call.
   *
   * The remark is where they are: its range and its evidence are theirs, as the run that placed
   * them reports them (`fit.ts`), and `about` is read only where none of them names a place.
   *
   * Absent where it points to none.
   */
  pointsTo?: string[];
}

const NOTHING: DescribeOptions = {
  text: '',
  model: null,
  date: null,
  steps: [],
  calls: [],
};

/**
 * A remark in words, the steps it was turned into, and the calls those resolve to.
 *
 * It writes nothing: the calls it names do. It is a step of the chain so that the list of calls
 * stays flat and still says which of them came from which remark, by whom and when. Its steps
 * are resolved against the recording by `src/fitting/description`, never by the chain.
 *
 * A remark can also be about calls made by hand on the other desks (`pointsTo`): words said of
 * what was drawn there, not turned into steps. Those calls are not its own and stay made by hand,
 * and the remark is where they are. `range` and `evidence` below say only where it was drawn: a
 * run puts where those calls are in their place (`fit.ts`).
 */
export class Describe extends AbstractTransformer<DescribeOptions> {
  readonly name = 'Describe';
  requires = [];

  constructor(options?: DescribeOptions) {
    super(options ?? NOTHING);
  }

  /** Where it was drawn; none for the whole piece, or for a remark drawn nowhere. */
  range(): Range | undefined {
    const { about } = this.options;
    return !about || about.kind === 'piece' ? undefined : { from: about.from, to: about.to };
  }

  /** The notes the remark was drawn over, the end of its passage excluded. */
  evidence(msm: Alignment): string[] {
    if (!this.options.about) return [];
    const { kind, from, to, notes } = this.options.about;
    if (kind === 'piece') return [];
    if (kind === 'notes' || kind === 'box') return notes;
    return msm.allNotes.filter((note) => note.date >= from && note.date < to).map((note) => note['xml:id']);
  }

  protected transform(): void {
    // Nothing to write.
  }
}
