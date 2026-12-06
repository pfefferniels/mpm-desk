import {
  Alignment,
  type AlignedGrace,
  type AlignedNote,
  type AlignedPedal,
  type SetAsideReading,
} from '../../alignment';
import { AbstractTransformer, idsOf, type ScopedTransformationOptions } from '../Transformer';
import { type Range, rangeOfNotes } from '../range';

/** Which of the two pedals a choice of the pedalling decides; both where it names neither. */
interface PedalChoice {
  /**
   * The pedals whose pedalling the choice decides; every pedal where it names none. A choice of
   * one pedal's pedalling leaves the other's to another choice.
   */
  pedals?: AlignedPedal['type'][];
}

export interface RangeChoice extends PedalChoice {
  from: number;
  to: number;
}

export interface NoteChoice {
  noteIDs: string[];
}

export type AnyChoice = RangeChoice | NoteChoice;

/**
 * What of a reading a choice takes: the velocities of its notes, where its notes fall and how long
 * they sound, or how its pedals are pressed.
 */
export type ChoiceAspect = 'velocity' | 'timing' | 'pedalling';

export type Preference =
  | {
      prefer: string;
      /** What of the reading the choice takes; all three where it names none. */
      aspect?: ChoiceAspect;
    }
  | {
      velocity: string;
      timing: string;
      pedalling: string;
    };

export type MakeChoiceOptions =
  | (ScopedTransformationOptions & ((RangeChoice | NoteChoice) & Preference)) // single choice
  | (Preference & PedalChoice); // default choice

/** The reading a choice takes each of the three from, where it takes it at all. */
type Takes = Partial<Record<ChoiceAspect, string>>;

/** Whether a choice is about a stretch of the score or some of its notes, not the whole piece. */
const isScoped = (options: MakeChoiceOptions): boolean => 'from' in options || 'noteIDs' in options;

/** One aspect, named on its own, rather than the whole of a reading or a reading per aspect. */
const aspectOf = (options: MakeChoiceOptions): ChoiceAspect | undefined =>
  'prefer' in options ? options.aspect : undefined;

/**
 * What each of the three is taken from.
 *
 * A choice of the timing of the whole piece also takes the pedalling of its reading, wherever no
 * other choice has taken it: it is the base text, and the pedals of every reading left standing
 * after it would all be played. Of the velocities there is nothing to say, since a note it keeps
 * one row of carries that row's velocity wherever no choice of the velocity has written another.
 */
const takesOf = (options: MakeChoiceOptions): Takes => {
  if (!('prefer' in options)) {
    return { velocity: options.velocity, timing: options.timing, pedalling: options.pedalling };
  }
  const { prefer, aspect } = options;
  if (!aspect) return { velocity: prefer, timing: prefer, pedalling: prefer };
  if (aspect === 'timing' && !isScoped(options)) return { timing: prefer, pedalling: prefer };
  return { [aspect]: prefer };
};

/**
 * Chooses between the readings of the score: which one a note's velocity is taken from, which one
 * its timing is, and which one the pedalling around it.
 *
 * ## One aspect at a time, or the three together
 *
 * `{prefer, aspect}` takes one of the three from a reading, so they can come from different
 * readings over different stretches: one take's velocities for the whole piece and another's
 * timing for a few bars, or the una corda of one take over a passage the other takes otherwise.
 * `{prefer}` alone takes all three, and `{velocity, timing, pedalling}` names a reading for each.
 *
 * - **Velocity** keeps every row of a note and writes the reading's velocity onto all of them,
 *   marked as taken (`velocitySource`), so the row a choice of timing keeps carries it.
 * - **Timing** keeps the reading's row of each note and drops the others, as the choice has always
 *   done. What the dropped rows had is kept on the one that stays (`readings`), so a choice of the
 *   velocity or of the pedalling that runs after it can still take it from a reading set aside.
 * - **Pedalling** takes the reading's presses over a stretch of the score, or over the whole piece,
 *   and drops another reading's presses there.
 *
 * ## Which decides
 *
 * The first choice to reach a note's velocity, its timing or a press settles it; a later one passes
 * over it. So the calls are ordered (`precedence`): those about a stretch or some notes before those
 * of the whole piece, so that the narrower decides, and of each, a choice of one aspect before one
 * of all three. Of the whole piece, the choice of the timing comes after those of the velocity and
 * the pedalling, since it takes what of the pedalling they left.
 */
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

  /** See "Which decides" on the class. */
  override precedence(): number {
    const aspect = aspectOf(this.options);
    if (isScoped(this.options)) return aspect ? 0 : 1;
    if (aspect === 'velocity' || aspect === 'pedalling') return 2;
    return aspect === 'timing' ? 3 : 4;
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
    const options = this.options;
    const takes = takesOf(options);

    // The rows of the notes the choice is about: of a stretch or of some notes, those a reading
    // has; of the whole piece, every row.
    const covered = (note: AlignedNote): boolean => {
      if ('from' in options) return !!note.source && note.date >= options.from && note.date <= options.to;
      if ('noteIDs' in options) return !!note.source && options.noteIDs.includes(note['xml:id']);
      return true;
    };

    // Where each reading has the stretch, before a choice of timing leaves one reading of it.
    const windows = isScoped(options) ? windowsOf(msm.allNotes.filter(covered)) : null;

    const notes = (): AlignedNote[] => msm.allNotes.filter(covered);
    if (takes.velocity) chooseVelocity(groupsOf(notes(), equivalence), takes.velocity);
    if (takes.timing) {
      msm.allNotes = chooseTiming(msm.allNotes, groupsOf(notes(), equivalence), takes.timing);
    }

    if (takes.pedalling) {
      const pedals = ('pedals' in options && options.pedals) || ['sustain', 'soft'];
      if (windows) choosePedalling(msm, windows, takes.pedalling, pedals);
      else chooseAllPedalling(msm, takes.pedalling, pedals);
    }

    this.chooseGraces(msm, takes);
  }

  /**
   * A grace note is chosen as a score note is, over the stretch the choice covers: a range by its
   * principal's date, a note list by its principal. Grouped by id rather than by date, duration
   * and pitch as score notes are, because a grace note has no date or duration of its own.
   */
  private chooseGraces(msm: Alignment, takes: Takes): void {
    const options = this.options;
    const covers = (grace: AlignedGrace): boolean => {
      if (!grace.source) return false;
      if ('from' in options) return grace.date >= options.from && grace.date <= options.to;
      if ('noteIDs' in options) return options.noteIDs.includes(grace.principal);
      return true;
    };
    const graces = (): AlignedGrace[] => msm.graces.filter(covers);
    const byId = (grace: AlignedGrace): string => grace['xml:id'];
    if (takes.velocity) chooseVelocity(groupsOf(graces(), byId), takes.velocity);
    if (takes.timing) msm.graces = chooseTiming(msm.graces, groupsOf(graces(), byId), takes.timing);
  }
}

/** A note or a grace note: what has a velocity and a reading to take it from. */
type Voiced = AlignedNote | AlignedGrace;

/**
 * Score notes that stand for one another: a date, a length and a pitch. Two parts sounding the
 * same pitch at the same moment are one key on the instrument, so a choice keeps one note of them.
 */
const equivalence = (note: AlignedNote): string =>
  `${String(note.date)}-${String(note.duration)}-${String(note['midi.pitch'])}`;

const groupsOf = <T extends Voiced>(rows: readonly T[], key: (row: T) => string): T[][] => [
  ...Map.groupBy(rows, key).values(),
];

/** The velocity a reading has a note at: on its row, or on what a choice of timing set aside. */
const velocityIn = (rows: readonly Voiced[], source: string): number | undefined =>
  rows.find((row) => row.source === source)?.velocity ??
  rows.map((row) => row.readings?.[source]?.velocity).find((velocity) => velocity !== undefined);

/**
 * The reading's velocity onto every row of each note, where no choice has taken one before. Rows
 * are kept: which of them is played is the choice of timing's to make.
 */
function chooseVelocity(groups: readonly Voiced[][], source: string): void {
  for (const rows of groups) {
    if (rows.some((row) => row.velocitySource !== undefined)) continue;
    const velocity = velocityIn(rows, source);
    if (velocity === undefined) continue;
    for (const row of rows) {
      row.velocity = velocity;
      row.velocitySource = source;
    }
  }
}

/**
 * The reading's row of each note, the others dropped, and what they had kept on it.
 *
 * The removals are collected and applied in one pass. Splicing each variant out individually is
 * an `indexOf` scan plus a shift of the tail per note — quadratic in the score, and every note of
 * every chosen group pays it. Group order is iteration order, so the kept notes land at the end in
 * the order their groups were visited.
 */
function chooseTiming<T extends Voiced>(all: T[], groups: readonly T[][], source: string): T[] {
  const discarded = new Set<T>();
  const kept: T[] = [];
  for (const rows of groups) {
    const prototype = rows.find((row) => row.source === source);
    if (!prototype) continue;
    rows.forEach((row) => discarded.add(row));
    const readings = setAside(rows, prototype);
    kept.push(readings ? { ...prototype, readings } : { ...prototype });
  }
  if (discarded.size === 0) return all;
  return all.filter((row) => !discarded.has(row)).concat(kept);
}

/** What the other rows had, and what was set aside before them; nothing where there were none. */
const setAside = (rows: readonly Voiced[], kept: Voiced): Record<string, SetAsideReading> | undefined => {
  const others = rows.filter((row) => row !== kept);
  if (others.length === 0) return kept.readings;
  const readings: Record<string, SetAsideReading> = {};
  for (const row of rows) Object.assign(readings, row.readings);
  for (const row of others) {
    if (row.source && row.source !== kept.source) {
      readings[row.source] = { velocity: row.velocity, 'milliseconds.date': row['milliseconds.date'] };
    }
  }
  return readings;
};

/** Where a reading has a stretch of the score: from its first onset in it to its last, in its milliseconds. */
type Windows = ReadonlyMap<string, readonly [number, number]>;

/**
 * Each reading's window over these rows, set-aside readings included, so that a choice of timing
 * made over the stretch before does not leave one reading alone with a place there.
 */
const windowsOf = (rows: readonly AlignedNote[]): Windows => {
  const windows = new Map<string, [number, number]>();
  const reach = (source: string, onset: number): void => {
    const window = windows.get(source);
    if (window) {
      window[0] = Math.min(window[0], onset);
      window[1] = Math.max(window[1], onset);
    } else windows.set(source, [onset, onset]);
  };
  for (const row of rows) {
    if (row.source) reach(row.source, row['milliseconds.date']);
    for (const [source, reading] of Object.entries(row.readings ?? {})) {
      reach(source, reading['milliseconds.date']);
    }
  }
  return windows;
};

const overlaps = (pedal: AlignedPedal, [from, to]: readonly [number, number]): boolean =>
  pedal['milliseconds.date'] <= to && pedal['milliseconds.date.end'] >= from;

/**
 * The pedalling of a stretch as one reading has it. A press is placed in milliseconds only, each
 * reading on its own clock, so the stretch is where each reading has the notes in it. Of the pedals
 * the choice is about, the preferred reading's presses sounding there are taken, and marked, so
 * that a later choice leaves them; another reading's are dropped where they sound there too, or
 * sound with a press taken: a press read alike by two readings but released apart is one press,
 * which the reading it is taken from decides. A press an earlier choice took is left as it is.
 */
function choosePedalling(
  msm: Alignment,
  windows: Windows,
  preferred: string,
  pedals: readonly AlignedPedal['type'][],
): void {
  const about = (pedal: AlignedPedal): boolean => pedals.includes(pedal.type) && !pedal.chosen;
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

/**
 * The pedalling of the whole piece as one reading has it, wherever no choice has taken it before:
 * of the pedals the choice is about, the reading's presses are kept and marked, and every other
 * press is dropped. Filtered rather than spliced: splicing out of the array being iterated skips
 * the element after each removal, so two adjacent pedals from the rejected source would leave the
 * second one in.
 */
function chooseAllPedalling(
  msm: Alignment,
  preferred: string,
  pedals: readonly AlignedPedal['type'][],
): void {
  msm.pedals = msm.pedals.flatMap((pedal) => {
    if (pedal.chosen || !pedals.includes(pedal.type)) return [pedal];
    return pedal.source === preferred ? [{ ...pedal, chosen: true as const }] : [];
  });
}
