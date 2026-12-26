import type { Scope } from './instructions/index';
import {
  msmEntry,
  writeMsm,
  type MsmDatedRecord,
  type MsmEntryRecord,
  type MsmMapRecord,
  type MsmPartRecord,
} from 'espressivo';
import { isDefined } from './utils';
import { PULSES_PER_QUARTER } from './ppq';
import { elementAt } from 'espressivo';
import { timeSignatureAt, type DatedTimeSignature } from './timeSignature';
import { returnToRest, switchTravel, travelFrom, type Travel } from '../performance/pedalTravel';

/** When the recording sounds an event: ms from the start of the piece, and ms to its release. */
export interface PerformedAttributes {
  'milliseconds.date': number;
  'milliseconds.date.end': number;
}

/**
 * What a fitted note carries beyond what MSM states: `source`, the reading it came from, and
 * `symbol`, the IRI of the roll symbol that sounded it there. Neither is written into an MSM.
 */
type TemporaryAttributes = Partial<{
  source: string;
  symbol: string;
}>;

/** How one reading had a note that a choice of timing set aside. */
export interface SetAsideReading {
  velocity: number;
  'milliseconds.date': number;
}

/**
 * What a choice between readings (`MakeChoice`) has settled about a note, and what it set aside
 * that a later choice may still want. Neither is written into an MSM.
 */
type ChosenAttributes = Partial<{
  /**
   * The reading whose velocity the note carries, written onto every row of the note once a choice
   * has taken one. Absent, the note sounds at the velocity of the reading its timing came from.
   */
  velocitySource: string;
  /**
   * The readings a choice of timing set aside, by `@source`, on the one row it kept. Replaced,
   * never written into.
   */
  readings: Readonly<Record<string, SetAsideReading>>;
}>;

export type AlignedPedal = {
  'xml:id': string;
  type: 'sustain' | 'soft';
  /** Decided by a choice of the pedalling, which later choices leave as it is. Not in an MSM. */
  chosen?: true;
  /**
   * The line the pedal drew over the press, in vertices since `milliseconds.date`; absent, the
   * press is a switch. Replaced, never written into: `deepClone` shares the array.
   */
  travel?: Travel;
} & PerformedAttributes &
  TemporaryAttributes;

/** The line a press drew, or the switch its two times describe. */
export const travelOf = (pedal: AlignedPedal): Travel =>
  pedal.travel ?? switchTravel(pedal['milliseconds.date.end'] - pedal['milliseconds.date']);

/** Give a press a new line. The release follows it, so the two cannot disagree. */
export const redrawPress = (pedal: AlignedPedal, travel: Travel): void => {
  pedal.travel = travel;
  pedal['milliseconds.date.end'] = pedal['milliseconds.date'] + returnToRest(travel);
};

/** One note of the score, together with what the recording did with it. */
export type AlignedNote = {
  readonly 'xml:id': string;
  readonly part: number;
  /** The `<staff>` the note is written on: `staff@n` verbatim, as `<part @number>` carries it. */
  readonly staff: string;
  /**
   * The `<layer>` it is written in: `layer@def` if it has one, else `layer@n`, else `''`
   * (unlayered), as `Mei.getLayerId` has it.
   */
  readonly layer: string;
  readonly date: number;
  duration: number;
  readonly pitchname: string;
  readonly accidentals: number;
  readonly octave: number;
} & PerformedAttributes & {
    'midi.pitch': number;
    velocity: number;
    /** How far, in ms, an arpeggio fit moved this onset (recorded less collapsed), if one did. */
    spread?: number;
  } & TemporaryAttributes &
  ChosenAttributes;

/** What the score says of a note, which is all {@link Alignment.serializeScore} writes of one. */
export type ScoreNote = Pick<
  AlignedNote,
  | 'xml:id'
  | 'part'
  | 'staff'
  | 'layer'
  | 'date'
  | 'duration'
  | 'pitchname'
  | 'accidentals'
  | 'octave'
  | 'midi.pitch'
>;

/**
 * One recorded grace note: a note the score writes but the MSM has no place for, because it takes
 * no time of its own. One row per grace note and `<recording>` that timed it.
 */
// [knowledge] Keep grace notes out of `allNotes`: every fitter reads a row's `date` as the tick
// the note sounds on, and a grace note has none.
export type AlignedGrace = {
  /** The MEI grace note's `xml:id`, which the `<when>` names. */
  readonly 'xml:id': string;
  /** The `graceGrp` (or grace chord) it belongs to: one ornament per group. */
  readonly group: string;
  /** The MSM note the group decorates, the ornament's `@noteid`. */
  readonly principal: string;
  /** Whether this is the grace note tied into the principal, struck as this note and held. */
  readonly tied: boolean;
  /** The principal's part and date. */
  readonly part: number;
  readonly date: number;
  /** The position of the note's event in its group, from 0. */
  readonly slot: number;
  readonly 'midi.pitch': number;
  /** The spelling as the score writes it: its letter, and its alteration in semitones. */
  readonly pitchname: string;
  readonly accidentals: number;
} & PerformedAttributes & {
    velocity: number;
  } & TemporaryAttributes &
  ChosenAttributes;

/**
 * What identifies one row of the alignment: the note or pedal, and the take it came from.
 * Unlike `xml:id`, which repeats once per take until a `MakeChoice` collapses the readings.
 */
export const rowId = (event: Pick<AlignedNote, 'xml:id' | 'source'>): string =>
  `${event['xml:id']}/${event.source ?? ''}`;

/** A homophonized version of the score: its notes by date. */
export type ChordMap = Map<number, AlignedNote[]>;

/**
 * The score as one scope sees it: every query that filters on {@link AlignedNote.part}, with the
 * part named once instead of at each call.
 *
 * A window rather than a copy: each query reads the score as it now is.
 */
// [knowledge] Keep every part-sensitive query here, so a desk draws the scope it writes.
export class ScopedScore {
  constructor(
    private readonly score: Alignment,
    readonly scope: Scope,
  ) {}

  /** Whether this scope answers for a note. The one place a part number is compared. */
  private covers(note: Pick<AlignedNote, 'part'>): boolean {
    return this.scope === 'global' || note.part - 1 === this.scope;
  }

  /** The notes of this scope, in a fresh array. */
  public notes(): AlignedNote[] {
    return this.score.allNotes.filter((note) => this.covers(note));
  }

  /** A homophonized version of this scope, by date. Leaves the score's order as it is. */
  public chords(): ChordMap {
    return this.notes()
      .sort((a, b) => a.date - b.date)
      .reduce<ChordMap>((prev, curr) => {
        const chord = prev.get(curr.date);
        if (chord) chord.push(curr);
        else prev.set(curr.date, [curr]);
        return prev;
      }, new Map());
  }

  /** The notes of this scope sounding at one score date. */
  public notesAtDate(date: number): AlignedNote[] {
    return this.score.allNotes.filter((note) => this.covers(note) && note.date === date);
  }

  /**
   * The principals at `date` the recording strikes only as their tied grace note: notes the
   * rendered score holds and {@link ScopedScore.notesAtDate} does not.
   */
  public tiedPrincipalsAt(date: number): ScoreNote[] {
    return this.score.tiedPrincipals.filter((note) => this.covers(note) && note.date === date);
  }

  /**
   * The notes meico takes into a roll at `date` that are not at that date at all: the next note
   * of each part with nothing at `date`, as its `GenericMap.getAllElementsAt` collects them.
   * espressivo takes none, so a roll that names its notes plays alike in both. Empty for every
   * scope but `global`.
   */
  public straysAt(date: number): ScoreNote[] {
    if (this.scope !== 'global') return [];

    const rendered: ScoreNote[] = [...this.score.allNotes, ...this.score.tiedPrincipals];
    const byPart = Map.groupBy(rendered, (note) => note.part);
    const strays: ScoreNote[] = [];
    for (const notes of byPart.values()) {
      if (notes.some((note) => note.date === date)) continue;
      const next = notes.reduce<ScoreNote | undefined>(
        (first, note) =>
          note.date > date && (first === undefined || note.date < first.date) ? note : first,
        undefined,
      );
      if (next) strays.push(next);
    }
    return strays;
  }

  /** The notes of this scope between two score dates, both ends included. */
  public notesInRange(from: number, to: number): AlignedNote[] {
    return this.score.allNotes.filter(
      (note) => this.covers(note) && note.date >= from && note.date <= to,
    );
  }
}

/** What to call each part, by the `@number` it carries: 1-based, i.e. {@link AlignedNote.part}. */
type PartNames = ReadonlyMap<number, string>;

/**
 * A score and a recording of it, note by note: each note carries its symbolic date and duration
 * in ticks and the milliseconds and velocity the performance sounded it at.
 */
export class Alignment {
  allNotes: AlignedNote[];
  pedals: AlignedPedal[];
  /** The grace notes the recording timed; see {@link AlignedGrace}. */
  graces: AlignedGrace[];
  /**
   * The principals grace notes are tied into, where the recording times them only through that
   * grace note: score notes the alignment has no row for and the rendered score has to hold.
   */
  tiedPrincipals: ScoreNote[];
  /** The score's time signatures, ascending by date: the whole map, not its first entry. */
  timeSignatures: DatedTimeSignature[];

  /** The views {@link Alignment.in} has handed out, one per scope asked for. */
  private readonly views = new Map<Scope, ScopedScore>();

  /** Builds an alignment from `notes` and the metre, each sorted by date into a new array. */
  constructor(notes?: AlignedNote[], timeSignatures?: readonly DatedTimeSignature[]) {
    this.pedals = [];
    this.graces = [];
    this.tiedPrincipals = [];
    this.allNotes = notes ? [...notes].sort((a, b) => a['date'] - b['date']) : [];
    this.timeSignatures = timeSignatures
      ? [...timeSignatures].sort((a, b) => a.date - b.date)
      : [];
  }

  /** The signature governing `date`; see {@link timeSignatureAt}. */
  public timeSignatureAt(date: number): DatedTimeSignature | undefined {
    return timeSignatureAt(this.timeSignatures, date);
  }

  /** An independent copy of this score. */
  public deepClone(): Alignment {
    const clone = new Alignment();
    clone.allNotes = this.allNotes.map((note) => ({ ...note }));
    clone.pedals = this.pedals.map((pedal) => ({ ...pedal }));
    clone.graces = this.graces.map((grace) => ({ ...grace }));
    clone.tiedPrincipals = this.tiedPrincipals.map((note) => ({ ...note }));
    clone.timeSignatures = this.timeSignatures.map((signature) => ({ ...signature }));
    return clone;
  }

  /** Deletes the silence before the first note. */
  public shiftToFirstOnset(): void {
    const notesWithOnset = this.allNotes.filter((n) => isDefined(n['milliseconds.date']));
    if (notesWithOnset.length === 0) return;
    const min = notesWithOnset.reduce((acc, n) => Math.min(acc, n['milliseconds.date']), Infinity);
    if (!min) return;
    this.shiftBy(min);
  }

  /** How far {@link shiftToFirstOnset} has moved the recording's zero, all told, in ms. */
  public shifted = 0;

  /** Every recorded event `min` milliseconds earlier, as {@link shiftToFirstOnset} moves them. */
  public shiftBy(min: number): void {
    if (!min) return;
    this.shifted += min;

    // A pedal already down before the first note starts at zero and keeps its release; its line
    // loses what lay before zero.
    this.pedals.forEach((p) => {
      const onset = p['milliseconds.date'] - min;
      p['milliseconds.date.end'] -= min;
      p['milliseconds.date'] = Math.max(0, onset);
      if (onset < 0 && p.travel) p.travel = travelFrom(p.travel, -onset);
    });

    this.allNotes
      .filter((n) => isDefined(n['milliseconds.date']))
      .forEach((n) => {
        n['milliseconds.date'] -= min;
        n['milliseconds.date.end'] -= min;
      });

    // [knowledge] Do not clamp grace notes at zero: only their distance from the principal is read.
    this.graces.forEach((g) => {
      g['milliseconds.date'] -= min;
      g['milliseconds.date.end'] -= min;
    });
  }

  /**
   * The alignment as an MSM document, the score and the recording without its pedals, or
   * `undefined` where there are no notes.
   */
  public serialize(names?: PartNames): string | undefined {
    return this.build(true, names);
  }

  /**
   * The alignment as a score, with nothing the performance put there but with the
   * {@link Alignment.tiedPrincipals}, or `undefined` where there are no notes.
   */
  public serializeScore(names?: PartNames): string | undefined {
    return this.build(false, names);
  }

  /**
   * Builds the document as espressivo's MSM record and writes it through espressivo.
   *
   * @param names what to call each part, by `note.part`. A part nothing names keeps `part<index>`.
   */
  private build(performed: boolean, names?: PartNames) {
    if (this.allNotes.length === 0) return;

    // The whole map, so a rendering counts bars as the score does. None stated is common time.
    const signatures =
      this.timeSignatures.length > 0
        ? this.timeSignatures
        : [{ date: 0, numerator: 4, denominator: 4 }];
    const globalMaps: MsmMapRecord[] = [
      mapOf(
        'timeSignatureMap',
        signatures.map(({ date, numerator, denominator }) =>
          msmEntry('timeSignature', { date, numerator, denominator }),
        ),
      ),
      // TODO: derive from FormalAlterations
      mapOf('sectionMap', [
        msmEntry('section', {
          date: 0,
          dateEnd: elementAt(this.allNotes, this.allNotes.length - 1, 'the aligned notes').date,
        }),
      ]),
    ];

    // One `<part>` per part the notes use, ascending: `@number` is the index plus one and
    // `@midi.channel` the index.
    // [knowledge] An MSM cannot hold one `xml:id` twice, and until a `MakeChoice` collapses the
    // readings this alignment does. First wins: downstream readers key by id.
    const written = new Set<string>();

    // A tied principal's part as well, which a voice layout could leave holding nothing else.
    const scopes = new Set([...this.parts(), ...this.tiedPrincipals.map((note) => note.part - 1)]);

    const parts = [...scopes]
      .sort((a, b) => a - b)
      .map((part): MsmPartRecord => {
        const notes: MsmEntryRecord[] = [];
        for (const note of this.allNotes.filter((n) => n.part === part + 1)) {
          if (written.has(note['xml:id'])) continue;
          written.add(note['xml:id']);
          notes.push(
            msmEntry('note', {
              ...scoreFieldsOf(note),
              ...(performed && {
                velocity: note.velocity,
                millisecondsDate: note['milliseconds.date'],
                millisecondsDateEnd: note['milliseconds.date.end'],
              }),
            }),
          );
        }

        // The score half alone, performed or not: what the recording did with a tied principal
        // is on its grace note's row, and the figure written on it is what plays it.
        for (const note of this.tiedPrincipals.filter((n) => n.part === part + 1)) {
          if (written.has(note['xml:id'])) continue;
          written.add(note['xml:id']);
          notes.push(msmEntry('note', scoreFieldsOf(note)));
        }

        // An MSM keeps a map ascending by `@date`, a note after every one at its date or before.
        notes.sort((a, b) => (a.date as number) - (b.date as number));

        return {
          kind: 'part',
          ref: null,
          name: names?.get(part + 1) ?? `part${String(part)}`,
          number: part + 1,
          midiChannel: part,
          midiPort: 0,
          dated: datedOf([
            mapOf('score', notes),
            // [knowledge] Keep this map: without it espressivo derives a program from `@name` by
            // fuzzy match ("melody" renders as GM 53, Voice Oohs).
            mapOf('programChangeMap', [msmEntry('programChange', { date: 0, value: 0 })]),
          ]),
        };
      });

    return writeMsm({
      kind: 'msm',
      ref: null,
      localName: 'msm',
      title: 'aligned performance',
      // A fixed root id, because the chain is compared run against run.
      xmlId: 'aligned',
      pulsesPerQuarter: PULSES_PER_QUARTER,
      global: { kind: 'global', ref: null, dated: datedOf(globalMaps) },
      parts,
    });
  }

  /** The score as one scope sees it, cached: reference-stable for as long as the alignment is. */
  public in(scope: Scope): ScopedScore {
    const known = this.views.get(scope);
    if (known) return known;

    const view = new ScopedScore(this, scope);
    this.views.set(scope, view);
    return view;
  }

  /** The note with this `xml:id`, or `undefined`. */
  public getByID(id: string): AlignedNote | undefined {
    return this.allNotes.find((note) => {
      return note['xml:id'] === id;
    });
  }

  /** The latest score date of any note, in ticks, or 0 for an empty score. */
  public lastDate(): number {
    if (this.allNotes.length === 0) return 0;

    // [knowledge] Folded rather than spread: `Math.max(...dates)` throws a `RangeError` past
    // roughly 100k notes.
    let last = -Infinity;
    for (const note of this.allNotes) {
      if (note.date > last) last = note.date;
    }
    return last;
  }

  public get end(): number {
    if (this.allNotes.length === 0) return 0;
    let end = -Infinity;
    for (const note of this.allNotes) {
      const noteEnd = note.date + note.duration;
      if (noteEnd > end) end = noteEnd;
    }
    return end;
  }

  /** A note at the last date, or `undefined` for an empty score. */
  public lastNote(): AlignedNote | undefined {
    const lastDate = this.lastDate();
    return this.allNotes.find((n) => n.date === lastDate);
  }

  public parts(): Set<number> {
    return new Set(this.allNotes.map((note) => note.part - 1));
  }

  /**
   * The readings in hand, by the `@source` their notes, pedals and grace notes were recorded under.
   * An event outside any `<recording>` names none.
   *
   * Meaningful on the alignment as loaded: `MakeChoice` discards the readings it did not prefer.
   */
  public sources(): Set<string> {
    return new Set(
      [...this.allNotes, ...this.pedals, ...this.graces].flatMap((event) =>
        event.source ? [event.source] : [],
      ),
    );
  }

  /**
   * How many score notes are here on more than one reading; see {@link rowId}. Zero once a
   * `MakeChoice` has settled the readings, or where there was only ever one take.
   *
   * `deriveResidual` refuses an alignment where this is not zero.
   */
  public unchosenNotes(): number {
    const rows = new Map<string, number>();
    for (const note of this.allNotes) {
      rows.set(note['xml:id'], (rows.get(note['xml:id']) ?? 0) + 1);
    }
    return [...rows.values()].filter((count) => count > 1).length;
  }
}

/** A new map of MSM entries. */
const mapOf = (localName: string, entries: readonly MsmEntryRecord[]): MsmMapRecord => ({
  kind: 'map',
  ref: null,
  localName,
  entries,
});

/** A new `<dated>` holding these maps. */
const datedOf = (maps: readonly MsmMapRecord[]): MsmDatedRecord => ({
  kind: 'dated',
  ref: null,
  maps,
});

/** What an MSM `<note>` says of a score note. */
const scoreFieldsOf = (note: ScoreNote) => ({
  xmlId: note['xml:id'],
  date: note.date,
  duration: note.duration,
  midiPitch: note['midi.pitch'],
  pitchname: note.pitchname,
  // Text in MSM, which spells a number as JavaScript does.
  accidentals: String(note.accidentals),
  octave: String(note.octave),
});
