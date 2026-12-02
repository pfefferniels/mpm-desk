import { Alignment, type AlignedGrace, type AlignedNote, type AlignedPedal } from '../../alignment';
import { AbstractTransformer, idsOf, type ScopedTransformationOptions } from '../Transformer';
import { type Range, rangeOfNotes } from '../range';

export interface RangeChoice {
  from: number;
  to: number;
  /**
   * The pedals whose pedalling the choice decides over its range; every pedal where it names none.
   * A choice of one pedal's pedalling leaves the other's to the choice of the whole piece.
   */
  pedals?: AlignedPedal['type'][];
}

export interface NoteChoice {
  noteIDs: string[];
}

export type AnyChoice = RangeChoice | NoteChoice;

export type Preference =
  | {
      prefer: string;
    }
  | {
      velocity: string;
      timing: string;
      pedalling: string;
    };

export type MakeChoiceOptions =
  | (ScopedTransformationOptions & ((RangeChoice | NoteChoice) & Preference)) // single choice
  | Preference; // default choice

export class MakeChoice extends AbstractTransformer<MakeChoiceOptions> {
  readonly name = 'MakeChoice';
  requires = [];

  constructor(options?: MakeChoiceOptions) {
    super(
      options || {
        prefer: '',
        scope: 'global',
      },
    );
  }

  /**
   * A choice over a range or of notes before the choice of the whole piece, which leaves to it what
   * it decided: the readings it rejects are no longer there for the default to choose among, and
   * the presses it took are marked as taken.
   */
  override precedence(): number {
    return 'from' in this.options || 'noteIDs' in this.options ? 0 : 1;
  }

  /** The default choice, made for the whole piece, is about no one place in it. */
  range(msm: Alignment): Range | undefined {
    const options = this.options;
    if ('from' in options) return { from: options.from, to: options.to };
    if ('noteIDs' in options) return rangeOfNotes(options.noteIDs, msm);
    return undefined;
  }

  /** The notes it names, where it names them; otherwise its scope over its range. */
  override evidence(msm: Alignment): string[] {
    const options = this.options;
    if (!('noteIDs' in options)) return super.evidence(msm);
    const ids = new Set(options.noteIDs);
    return idsOf(msm.allNotes.filter((note) => ids.has(note['xml:id'])));
  }

  protected transform(msm: Alignment): void {
    let affected: AlignedNote[] = [];
    // where each reading has the range, before the choice leaves one reading of its notes
    const windows = 'from' in this.options ? windowsOf(msm.allNotes, this.options) : null;

    // (1) range mode
    if ('from' in this.options && 'to' in this.options) {
      // select all ntoes within the range
      affected = msm.allNotes.filter((note) => {
        if (!note.source) return false;

        const { from, to } = this.options as RangeChoice;
        return note.date >= from && note.date <= to;
      });
    }

    // (2) note mode
    else if ('noteIDs' in this.options) {
      affected = msm.allNotes.filter((note) => {
        if (!note.source) return false;
        const { noteIDs } = this.options as NoteChoice;
        return noteIDs.includes(note['xml:id']);
      });
    }

    // (3) default choice mode
    else {
      affected = msm.allNotes;
    }

    const velocityPreference =
      'prefer' in this.options ? this.options.prefer : this.options.velocity;
    const timingPreference = 'prefer' in this.options ? this.options.prefer : this.options.timing;
    const pedallingPreference =
      'prefer' in this.options ? this.options.prefer : this.options.pedalling;

    const equivalents = Map.groupBy(
      affected,
      (note) => `${note.date}-${note.duration}-${note['midi.pitch']}`,
    );

    // The removals are collected and applied in one pass. Splicing each variant out
    // individually is an `indexOf` scan plus a shift of the tail per note — quadratic in the
    // score, and every note of every chosen group pays it.
    const discarded = new Set<AlignedNote>();
    const chosen: AlignedNote[] = [];

    for (const notes of equivalents.values()) {
      const prototype = notes.find((note) => note.source === timingPreference);
      if (!prototype) continue;

      if (velocityPreference !== timingPreference) {
        const velocitySource = notes.find((note) => note.source === velocityPreference);
        if (velocitySource) {
          prototype.velocity = velocitySource.velocity;
        }
      }

      // keep only the prototype note and remove all source variants
      for (const note of notes) {
        discarded.add(note);
      }
      chosen.push({ ...prototype });
    }

    if (discarded.size > 0) {
      // Group order is iteration order, so the kept notes land at the end in the order
      // their groups were visited.
      msm.allNotes = msm.allNotes.filter((note) => !discarded.has(note)).concat(chosen);
    }

    if (pedallingPreference && windows && 'from' in this.options) {
      choosePedalling(msm, windows, pedallingPreference, this.options.pedals);
    } else if (pedallingPreference) {
      // The presses a choice over a range took are left as they are; of the rest, the preferred
      // reading's. Filtered rather than spliced: splicing out of the array being iterated skips
      // the element after each removal, so two adjacent pedals from the rejected source would
      // leave the second one in.
      msm.pedals = msm.pedals.filter(
        (pedal) => pedal.chosen === true || pedal.source === pedallingPreference,
      );
    }

    this.chooseGraces(msm, timingPreference, velocityPreference);
  }

  /**
   * A grace note is chosen as a score note is: the timing reading's row, carrying the velocity
   * reading's velocity where the two differ, over the stretch the choice covers — a range by its
   * principal's date, a note list by its principal. Grouped by id rather than by date, duration
   * and pitch as score notes are, because a grace note has no date or duration of its own.
   */
  private chooseGraces(msm: Alignment, timing: string, velocity: string): void {
    const options = this.options;
    const covers = (grace: AlignedGrace): boolean => {
      if (!grace.source) return false;
      if ('from' in options) return grace.date >= options.from && grace.date <= options.to;
      if ('noteIDs' in options) return options.noteIDs.includes(grace.principal);
      return true;
    };

    const dropped = new Set<AlignedGrace>();
    const kept: AlignedGrace[] = [];
    for (const rows of Map.groupBy(msm.graces.filter(covers), (grace) => grace['xml:id']).values()) {
      const prototype = rows.find((grace) => grace.source === timing);
      if (!prototype) continue;
      const voiced = rows.find((grace) => grace.source === velocity) ?? prototype;
      rows.forEach((grace) => dropped.add(grace));
      kept.push({ ...prototype, velocity: voiced.velocity });
    }
    if (dropped.size > 0) {
      msm.graces = msm.graces.filter((grace) => !dropped.has(grace)).concat(kept);
    }
  }
}

/** Where a reading has a range of the score: from its first onset in it to its last, in its milliseconds. */
type Windows = ReadonlyMap<string, readonly [number, number]>;

const windowsOf = (notes: readonly AlignedNote[], { from, to }: RangeChoice): Windows => {
  const windows = new Map<string, [number, number]>();
  for (const note of notes) {
    if (!note.source || note.date < from || note.date > to) continue;
    const onset = note['milliseconds.date'];
    const window = windows.get(note.source);
    if (window) {
      window[0] = Math.min(window[0], onset);
      window[1] = Math.max(window[1], onset);
    } else windows.set(note.source, [onset, onset]);
  }
  return windows;
};

const overlaps = (pedal: AlignedPedal, [from, to]: readonly [number, number]): boolean =>
  pedal['milliseconds.date'] <= to && pedal['milliseconds.date.end'] >= from;

/**
 * The pedalling of a range as one reading has it. A press is placed in milliseconds only, each
 * reading on its own clock, so the range is where each reading has the notes in it. Of the pedals
 * the choice is about, the preferred reading's presses sounding there are taken, and marked, so
 * that a choice of the whole piece leaves them; another reading's are dropped where they sound
 * there too, or sound with a press taken: a press read alike by two readings but released apart
 * is one press, which the reading it is taken from decides.
 */
function choosePedalling(
  msm: Alignment,
  windows: Windows,
  preferred: string,
  pedals: readonly AlignedPedal['type'][] = ['sustain', 'soft'],
): void {
  const about = (pedal: AlignedPedal): boolean => pedals.includes(pedal.type);
  const within = (pedal: AlignedPedal): boolean => {
    const window = pedal.source === undefined ? undefined : windows.get(pedal.source);
    return window !== undefined && overlaps(pedal, window);
  };
  const taken = msm.pedals.filter((pedal) => about(pedal) && pedal.source === preferred && within(pedal));
  const withTaken = (pedal: AlignedPedal): boolean =>
    taken.some(
      (press) =>
        press.type === pedal.type &&
        overlaps(pedal, [press['milliseconds.date'], press['milliseconds.date.end']]),
    );
  msm.pedals = msm.pedals.flatMap((pedal) => {
    if (!about(pedal) || pedal.source === undefined) return [pedal];
    if (taken.includes(pedal)) return [{ ...pedal, chosen: true as const }];
    if (pedal.source === preferred) return [pedal];
    return within(pedal) || withTaken(pedal) ? [] : [pedal];
  });
}
