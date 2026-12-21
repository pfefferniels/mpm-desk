import {
  type Fields,
  type Mpm,
  fillInAt,
  setOrnamentFit,
} from '../../instructions/index';
import { Alignment, type AlignedNote, type ScoreNote } from '../../alignment';
import { isDefined } from '../../utils';
import {
  AbstractTransformer,
  generateId,
  type ScopedTransformationOptions,
} from '../Transformer';
import { head, isNonEmpty, last, numberAt } from 'espressivo';
import { noteOrderOf } from './noteOrder';
import { type Range, rangeAt } from '../range';

/**
 * The velocity ramp across an arpeggio, as a `<dynamicsGradient>`'s `transition.from` and
 * `transition.to`: relative, within [-1, 1]. The `<ornament>`'s `@scale` makes them velocities.
 */
export interface GradientRange {
  from: number;
  to: number;
}

interface SingleGradient {
  date: number;
  gradient: GradientRange;
}

interface DefaultGradients {
  crescendo: GradientRange;
  decrescendo: GradientRange;
}

const isSingleGradient = (
  gradient: SingleGradient | DefaultGradients,
): gradient is SingleGradient => 'date' in gradient && 'gradient' in gradient;

export type InsertDynamicsGradientOptions = ScopedTransformationOptions &
  (SingleGradient | DefaultGradients) & {
    /**
     * Whether to redeal the chord's velocities so that they rise or fall monotonically along
     * the roll before the ramp is fitted. The recording is rewritten to say so.
     */
    sortVelocities: boolean;
  };

export type ArpeggioDirection = 'crescendo' | 'decrescendo';

/** The chord's sounded notes in the order they were struck. A copy: the chord is the map's. */
const struckOrder = (chord: readonly AlignedNote[]): AlignedNote[] =>
  chord
    .filter((note) => isDefined(note['milliseconds.date']))
    .sort((a, b) => a['milliseconds.date'] - b['milliseconds.date']);

/**
 * Whether a chord's velocities lean up or down across the roll: up if its loudest note comes
 * after its quietest, the first of several equally loud ones standing for them.
 */
const directionOf = (struck: readonly AlignedNote[]): ArpeggioDirection => {
  const velocities = struck.map((note) => note.velocity);
  const loudestAt = velocities.indexOf(Math.max(...velocities));
  const quietestAt = velocities.indexOf(Math.min(...velocities));
  return loudestAt > quietestAt ? 'crescendo' : 'decrescendo';
};

/**
 * Which way a chord's velocities lean across its roll, or `undefined` where none of its notes
 * sounded: the direction a call over every chord picks its gradient by.
 */
export const leanOf = (chord: readonly AlignedNote[]): ArpeggioDirection | undefined => {
  const struck = struckOrder(chord);
  return struck.length > 0 ? directionOf(struck) : undefined;
};

/**
 * The velocities the ramp is fitted along: those of the chord's sounded notes in the order they
 * were struck, or, with `sortVelocities`, the same velocities redealt to rise or fall
 * monotonically in the chord's own direction. The first and last entry are the ramp's ends.
 */
export const rampVelocities = (
  chord: readonly AlignedNote[],
  sortVelocities: boolean,
): number[] => {
  const struck = struckOrder(chord);
  const velocities = struck.map((note) => note.velocity);
  if (!sortVelocities) return velocities;
  const direction = directionOf(struck);
  return velocities.sort((a, b) => (direction === 'crescendo' ? a - b : b - a));
};

/** Where a velocity lies between two others, 0 at the first and 1 at the second, held within. */
const positionBetween = (velocity: number, first: number, second: number): number =>
  first === second ? 0 : Math.min(1, Math.max(0, (velocity - first) / (second - first)));

/**
 * The unit-width gradient that puts `standard` at its position on a ramp between the first and
 * last of `ramp`, clamped to the ends: `{ from: 0, to: 1 }` keeps the first note's velocity,
 * `{ from: -1, to: 0 }` the last's.
 */
export const gradientThrough = (standard: number, ramp: readonly number[]): GradientRange => {
  const position = isNonEmpty(ramp) ? positionBetween(standard, head(ramp), last(ramp)) : 0;
  return { from: 0 - position, to: 1 - position };
};

/** Throws unless the gradient lies within [-1, 1] and its ends differ. */
const requireWithinSpec = ({ from, to }: GradientRange): void => {
  const within = (end: number) => end >= -1 && end <= 1;
  if (!within(from) || !within(to))
    throw new Error(
      'InsertDynamicsGradient: a <dynamicsGradient> runs between -1 and 1, and this one goes ' +
        `from ${String(from)} to ${String(to)}`,
    );
  if (from === to)
    throw new Error(
      `InsertDynamicsGradient: a <dynamicsGradient> with both ends at ${String(from)} has no ` +
        "slope to carry the chord's velocities",
    );
};

/**
 * Fits the velocity ramp across each arpeggiated chord as an `<ornament>`'s dynamics gradient,
 * leaving the chord's notes at the standard velocity that remains.
 */
export class InsertDynamicsGradient extends AbstractTransformer<InsertDynamicsGradientOptions> {
  readonly name = 'InsertDynamicsGradient';
  requires = [];

  constructor(options?: InsertDynamicsGradientOptions) {
    super(
      options || {
        scope: 'global',
        crescendo: { from: -1, to: 0 },
        decrescendo: { from: 0, to: -1 },
        sortVelocities: false,
      },
    );
  }

  /**
   * Fits one chord: writes the `<ornament>` whose gradient, chosen by `gradientFor` from the
   * chord's direction, explains the velocity difference between the first and last note struck,
   * and leaves every note of the chord at the remaining standard velocity.
   */
  private readonly applyGradient = (
    mpm: Mpm,
    date: number,
    chord: AlignedNote[],
    unseen: readonly ScoreNote[],
    gradientFor: (direction: ArpeggioDirection) => GradientRange,
  ) => {
    const struck = struckOrder(chord);
    if (struck.length === 0) return;

    // [knowledge] Read the direction before the sort below, which makes every chord a crescendo.
    const gradient = gradientFor(directionOf(struck));
    requireWithinSpec(gradient);

    const ramp = rampVelocities(struck, this.options.sortVelocities);
    if (this.options.sortVelocities) {
      struck.forEach((note, i) => {
        note.velocity = numberAt(ramp, i, 'the sorted velocities');
      });
    }

    const firstVel = numberAt(ramp, 0, 'the ramp');
    const lastVel = numberAt(ramp, ramp.length - 1, 'the ramp');
    const diffVel = lastVel - firstVel;
    if (diffVel === 0) return;

    const scale = diffVel / (gradient.to - gradient.from);
    const standard = firstVel - gradient.from * scale;

    // [knowledge] `fillInAt`, not `insertInstruction`: `InsertTemporalSpread` writes the other
    // half of this `<ornament>`.
    const id = generateId('ornament', date, mpm);
    const options: Fields<'ornament'> = {
      id,
      date,
      // The name of its provisional def.
      nameRef: id,
      scale,
      // [knowledge] Written here too: a spread is not always fitted over the same chord.
      noteOrder: noteOrderOf(struck, unseen),
    };
    const ornament = fillInAt(mpm, 'ornament', this.options.scope, options);

    // The ramp's ends wait on the provisional def until `StylizeOrnamentation` assigns defs.
    setOrnamentFit(mpm, ornament, {
      transitionFrom: gradient.from,
      transitionTo: gradient.to,
    });

    struck.forEach((note) => {
      note.velocity = standard;
    });
  };

  range(): Range | undefined {
    return isSingleGradient(this.options) ? rangeAt(this.options.date) : undefined;
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    const score = msm.in(this.options.scope);
    const chords = score.chords();
    const options = this.options;

    if (isSingleGradient(options)) {
      const chord = chords.get(options.date);
      if (!chord) return;
      this.applyGradient(
        mpm,
        options.date,
        chord,
        [...score.tiedPrincipalsAt(options.date), ...score.straysAt(options.date)],
        () => options.gradient,
      );
    } else {
      for (const [date, chord] of chords) {
        if (chord.length === 1) continue;
        this.applyGradient(
          mpm,
          date,
          chord,
          [...score.tiedPrincipalsAt(date), ...score.straysAt(date)],
          (direction) => options[direction],
        );
      }
    }
  }
}
