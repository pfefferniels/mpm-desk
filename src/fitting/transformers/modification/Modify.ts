import {
  Alignment,
  redrawPress,
  type AlignedNote,
  type AlignedPedal,
  type PerformedAttributes,
} from '../../alignment';
import { releaseShifted } from '../../../performance/pedalTravel';
import { AbstractTransformer, idsOf, type ScopedTransformationOptions } from '../Transformer';
import { type Range, rangeOfNotes } from '../range';
import { expansion, type ExpansionPoint } from '../../expansion';

/**
 * What a correction is about (the selector, not the aspect): notes by id or by a stretch of the
 * tick grid, or recorded pedals by id only, since a pedal has no symbolic date.
 */
export type ModifySelector =
  | { noteIDs: string[] }
  | { pedalIDs: string[] }
  | { from: number; to: number };

/**
 * What a call reaches: what one of the three selectors names, or, without one, every event of its
 * scope.
 */
type ModifyReach =
  | ModifySelector
  | { noteIDs?: undefined; pedalIDs?: undefined; from?: undefined; to?: undefined };

/** What every correction states, however far it moves its events. */
type ModifyBase = ScopedTransformationOptions &
  ModifyReach & {
    /** Velocity steps, or milliseconds of onset or of duration. */
    aspect: 'velocity' | 'onset' | 'duration';
  };

/** A shift: a correction by a constant, every event moving by the same amount. */
export type ShiftOptions = ModifyBase & {
  /** How much to add, in the aspect's own unit. */
  change: number;
  points?: undefined;
};

/**
 * An expansion: a correction along a scale, where how far an event moves depends on the value it
 * was recorded at.
 */
export type ExpansionOptions = ModifyBase & {
  /**
   * Where the recorded values go, as pairs of recorded value and new value: at least two, the
   * recorded values rising. Between two points a value is mapped linearly, and beyond the
   * outermost the outermost line carries on, so the points need not span the recording.
   */
  points: ExpansionPoint[];
  change?: undefined;
};

export type ModifyOptions = ShiftOptions | ExpansionOptions;

/** Whether the call maps its events along a scale rather than shifting them by a constant. */
export const isExpansion = (options: ModifyOptions): options is ExpansionOptions =>
  options.points !== undefined;

/**
 * Moves an event without changing how long it sounds. A start that would land before 0 is clamped
 * there, the length kept.
 */
export const displace = (event: PerformedAttributes, change: number): void => {
  const applied = Math.max(change, -event['milliseconds.date']);
  event['milliseconds.date'] += applied;
  event['milliseconds.date.end'] += applied;
};

/** Moves an event's release, which cannot be dragged back past its own onset. */
export const restretch = (event: PerformedAttributes, change: number): void => {
  event['milliseconds.date.end'] = Math.max(
    event['milliseconds.date'],
    event['milliseconds.date.end'] + change,
  );
};

/** Moves a press's release; where the press carries its line, the line comes down there. */
export const restretchPress = (pedal: AlignedPedal, change: number): void => {
  if (pedal.travel) redrawPress(pedal, releaseShifted(pedal.travel, change));
  else restretch(pedal, change);
};

/**
 * A correction to the recording, in its own domain of milliseconds: velocities, onsets or
 * durations moved by a constant `change` (a shift) or mapped along `points` (an expansion).
 *
 * An onset expansion measures from the first note's onset; a duration correction moves the
 * release. Without a selector a call reaches every note of its scope, and for the timing aspects
 * of a global call every pedal too. Moving the earliest onset moves the recording's zero, since
 * `InsertTempo` later subtracts it.
 */
export class Modify extends AbstractTransformer<ModifyOptions> {
  readonly name = 'Modify';
  requires = [];

  constructor(options?: ModifyOptions) {
    super(
      options || {
        scope: 'global',
        aspect: 'velocity',
        change: 0,
        from: 0,
        to: 0,
      },
    );
  }

  /** Expansions before shifts, so a correction by hand applies on the opened scale. */
  override precedence(): number {
    return isExpansion(this.options) ? 0 : 1;
  }

  /**
   * A press has no symbolic date, so a correction made by `pedalIDs` is about no place in the
   * score, and neither is one without a selector.
   */
  range(msm: Alignment): Range | undefined {
    const options = this.options;
    if ('from' in options && options.from !== undefined && options.to !== undefined)
      return { from: options.from, to: options.to };
    if ('noteIDs' in options && options.noteIDs) return rangeOfNotes(options.noteIDs, msm);
    return undefined;
  }

  /** What it corrects: the presses or the notes it names, every reading of each. */
  override evidence(msm: Alignment): string[] {
    const { notes, pedals } = this.events(msm);
    return idsOf([...notes, ...pedals]);
  }

  /** The notes and the pedals the call is about. */
  private events(msm: Alignment): { notes: AlignedNote[]; pedals: AlignedPedal[] } {
    const options = this.options;

    if ('noteIDs' in options && options.noteIDs) {
      // [knowledge] Every note under the id, not `getByID`'s first: until a choice, each source
      // has one.
      const ids = new Set(options.noteIDs);
      return { notes: msm.allNotes.filter((note) => ids.has(note['xml:id'])), pedals: [] };
    }
    if ('pedalIDs' in options && options.pedalIDs) {
      const ids = new Set(options.pedalIDs);
      return { notes: [], pedals: msm.pedals.filter((pedal) => ids.has(pedal['xml:id'])) };
    }
    if ('from' in options && options.from !== undefined && options.to !== undefined) {
      return { notes: msm.in(options.scope).notesInRange(options.from, options.to), pedals: [] };
    }
    return {
      notes: msm.in(options.scope).notes(),
      // A pedal has no velocity, and belongs to no part.
      pedals: options.aspect !== 'velocity' && options.scope === 'global' ? msm.pedals : [],
    };
  }

  protected transform(msm: Alignment): void {
    const options = this.options;
    const { aspect } = options;

    let map: ((value: number) => number) | undefined;
    if (isExpansion(options)) {
      const drawn = expansion(options.points);
      if (!drawn) {
        console.error(
          `Modify: ${JSON.stringify(options.points)} draws no map. It needs two points or more, ` +
            'of finite numbers, with the recorded values rising.',
        );
        return;
      }
      map = drawn;
    }
    const change = isExpansion(options) ? 0 : options.change;

    if (aspect === 'velocity' && 'pedalIDs' in options && options.pedalIDs) {
      console.error('Modify: velocity is a property of a note, not of a pedal');
      return;
    }

    const { notes, pedals } = this.events(msm);

    switch (aspect) {
      case 'velocity':
        for (const note of notes)
          note.velocity = Math.max(0, map ? map(note.velocity) : note.velocity + change);
        return;

      case 'onset': {
        // An expansion measures from the first note's onset, as `shiftToFirstOnset` will take it.
        const zero = msm.allNotes.reduce(
          (first, note) =>
            Number.isFinite(note['milliseconds.date']) ? Math.min(first, note['milliseconds.date']) : first,
          Infinity,
        );
        if (map && !Number.isFinite(zero)) return;
        for (const event of [...notes, ...pedals]) {
          const onset = event['milliseconds.date'];
          // [knowledge] Skip unplayed notes: `displace` would write NaN over the non-finite onset.
          if (!Number.isFinite(onset)) continue;
          displace(event, map ? zero + map(onset - zero) - onset : change);
        }
        return;
      }

      case 'duration':
        for (const note of notes) {
          const length = note['milliseconds.date.end'] - note['milliseconds.date'];
          if (!Number.isFinite(length)) continue;
          restretch(note, map ? map(length) - length : change);
        }
        for (const pedal of pedals) {
          const length = pedal['milliseconds.date.end'] - pedal['milliseconds.date'];
          if (!Number.isFinite(length)) continue;
          restretchPress(pedal, map ? map(length) - length : change);
        }
        return;

      default:
        console.error(`Unknown aspect: ${String(aspect)}`);
    }
  }
}
