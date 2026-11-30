import type { Range } from '../range';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';

/** The bars a take was hummed over: as the roll counts them, and their score range in ticks. */
export interface TakeSection {
  firstBar: number;
  lastBar: number;
  from: number;
  /** Exclusive: the end of the last bar. */
  to: number;
}

export interface TakeOptions extends TransformationOptions {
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
  /**
   * The ids of the calls in the document the take was read as. Derived: written again whenever
   * the take is read again.
   */
  calls: string[];
}

const NOTHING: TakeOptions = {
  section: { firstBar: 1, lastBar: 1, from: 0, to: 0 },
  start: 0,
  taps: [],
  pulse: 720,
  sound: '',
  smoothing: 0.6,
  prominence: 2,
  between: 1,
  tapLead: null,
  date: null,
  calls: [],
};

/**
 * A take: a few bars hummed and tapped along with the recording, and the calls the voice was read
 * as against it.
 *
 * It writes nothing: the calls it names do, which are plain calls of the tempo, dynamics, rubato,
 * accentuation and arpeggiation desks. It is a step of the chain so that the list of calls stays
 * flat and still says which of them came from which take, and when. The take is read by the take
 * desk (`src/fitting/take`), never by the chain: reading it means inverting the voice with
 * VocalTractLab, which takes the voice itself, and the chain does not hold it.
 */
export class Take extends AbstractTransformer<TakeOptions> {
  readonly name = 'Take';
  requires = [];

  constructor(options?: TakeOptions) {
    super(options ?? NOTHING);
  }

  range(): Range {
    const { from, to } = this.options.section;
    return { from, to };
  }

  protected transform(): void {
    // Nothing to write.
  }
}
