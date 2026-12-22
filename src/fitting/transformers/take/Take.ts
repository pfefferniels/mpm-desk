import type { Range } from '../range';
import { transformer } from '../Transformer';

/** The bars a take was hummed over: as the roll counts them, and their score range in ticks. */
export interface TakeSection {
  firstBar: number;
  lastBar: number;
  from: number;
  /** Exclusive: the end of the last bar. */
  to: number;
}

export interface TakeOptions {
  section: TakeSection;
  /** The roll's time, in seconds from its first note, at the voice's first sample. */
  start: number;
  /** The beats tapped, in seconds from the voice's first sample. */
  taps: number[];
  /** The pulse that was tapped, in ticks: 720 a quarter. */
  pulse: number;
  /** The voice, as the project keeps it: the name of a file under `takes/`. */
  sound: string;
  /** How long the effort was smoothed over before its turns were found, s. */
  smoothing: number;
  /** How far the effort had to move on both sides of a turn, dB. */
  prominence: number;
  /** How much the voice counted between the notes: 1 as read, 0 not at all. */
  between: number;
  /**
   * The tapper's lead, s, where an earlier take had to give it because this one has too few
   * taps on chords struck at once to tell; null where it told for itself.
   */
  tapLead: number | null;
  /** When the take was made, ISO 8601. */
  date: string | null;
  /** The ids of the calls the take was read as; rewritten whenever the take is read again. */
  calls: string[];
}

/**
 * A take: a few bars hummed and tapped along with the recording, and the calls the voice was read
 * as against it. Writes nothing; the calls it names do.
 */
export const Take = transformer({
  name: 'Take',

  range: ({ section: { from, to } }: TakeOptions): Range => ({ from, to }),

  run(): void {
    // Nothing to write.
  },
});
