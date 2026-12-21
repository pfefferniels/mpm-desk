import type { Normalized } from 'espressivo';
import { insertInstruction, type Mpm } from '../../instructions/index';
import { Alignment, type AlignedPedal } from '../../alignment';
import { AbstractTransformer, idsOf, type TransformationOptions } from '../Transformer';
import { TranslatePhysicalTimeToTicks } from '../tempo/index';
import { deriveResidual, type Residual } from '../../residual';
import { filterMap } from 'espressivo';
import type { TickVertex } from '../tempo/tickTimes';
import { approximateMovements, guidedMovements, movementIds, type FittedMovement } from './approximateMovement';
import { type Range, rangeOfPress } from '../range';

/**
 * A pedal depth as `@position` and `@transition.to` are typed: espressivo's `Normalized`.
 *
 * The brand is compile-time only — `units.ts` is required to emit no JavaScript, so there is no
 * `asNormalized(n)` to call and a plain number reaches the option through an assertion. This is
 * the one place it is made. Nothing is checked here that was not already the caller's to promise:
 * a position is documented `[0..1]` on the record and on the options.
 */
const normalized = (value: number) => value as Normalized;

/** The press whose line is written; every press the residual can place, when absent. */
export interface FitPedalOptions extends TransformationOptions {
  pedal?: string;
}

/**
 * The shortcut, kept for calls already written: a ramp of stated length hung on one end of the
 * press, at a depth typed rather than read off the record.
 */
export interface PedalRampOptions extends FitPedalOptions {
  /** Relative to the end the ramp hangs off, in ticks. */
  start: number;
  /** In ticks. */
  duration: number;
  direction: 'up' | 'down';
  /** [0..1], default 1 */
  depth?: number;
}

/**
 * The press's curve stated rather than read: the points it is to pass through, by score date in
 * ticks, at a position in [0..1]. The record's line is not read where a call states guides.
 *
 * A `Map`, as `InsertDynamics`'s guides are, which the work file carries across as one.
 */
export interface GuidedPedalOptions extends TransformationOptions {
  pedal: string;
  guides: Map<number, number>;
}

export type InsertPedalOptions = FitPedalOptions | PedalRampOptions | GuidedPedalOptions;

const isRamp = (options: InsertPedalOptions): options is PedalRampOptions => 'direction' in options;
const isGuided = (options: InsertPedalOptions): options is GuidedPedalOptions => 'guides' in options;

/** A press the residual could place on the score grid, line and all. */
interface PlacedPress {
  pedal: AlignedPedal;
  tickDate: number;
  tickDuration: number;
  tickTravel: readonly TickVertex[] | undefined;
}

const placedPresses = (
  msm: Alignment,
  residual: Residual,
  only: string | undefined,
): readonly PlacedPress[] =>
  filterMap(msm.pedals, (pedal) => {
    if (only && pedal['xml:id'] !== only) return null;
    const placed = residual.ofPedal(pedal);
    if (placed?.tickDate === undefined || placed.tickDuration === undefined) return null;
    return { pedal, tickDate: placed.tickDate, tickDuration: placed.tickDuration, tickTravel: placed.tickTravel };
  });

/**
 * Write a press's movements, as the fit made them of its line or its guides.
 *
 * A movement's `xml:id` names what it does to the pedal, so the markup reads `_down`, `_held`,
 * `_up`, `_rest` rather than a count.
 */
const writeMovements = (mpm: Mpm, pedal: AlignedPedal, fitted: readonly FittedMovement[]) => {
  const ids = movementIds(pedal['xml:id'], fitted);
  fitted.forEach((movement: FittedMovement, i) => {
    insertInstruction(mpm, 'movement', 'global', {
      id: ids[i],
      date: movement.date,
      position: normalized(movement.position),
      ...(movement.transitionTo !== undefined && { transitionTo: normalized(movement.transitionTo) }),
      ...(movement.curvature !== undefined && { curvature: movement.curvature }),
      ...(movement.protraction !== undefined && { protraction: movement.protraction }),
      controller: pedal.type,
    });
  });
};

/** The shortcut's two movements: the ramp and the position it arrives at. */
const writeRamp = (mpm: Mpm, press: PlacedPress, options: PedalRampOptions) => {
  // `??`, so a caller asking for a depth of `0` gets one. `||` reads it as "not given" and
  // substitutes a fully depressed pedal — the opposite of what was asked for (issue #46).
  const depth = normalized(options.depth ?? 1);
  const released = normalized(0);
  const id = press.pedal['xml:id'];
  const controller = press.pedal.type;

  if (options.direction === 'down') {
    insertInstruction(mpm, 'movement', 'global', {
      id: `${id}_start`,
      date: press.tickDate + options.start,
      position: released,
      transitionTo: depth,
      controller,
    });
    insertInstruction(mpm, 'movement', 'global', {
      id: `${id}_moveDown`,
      date: press.tickDate + options.start + options.duration,
      position: depth,
      controller,
    });
  } else {
    const endDate = press.tickDate + press.tickDuration;
    insertInstruction(mpm, 'movement', 'global', {
      id: `${id}_moveUp`,
      date: endDate + options.start,
      position: depth,
      transitionTo: released,
      controller,
    });
    insertInstruction(mpm, 'movement', 'global', {
      id: `${id}_end`,
      date: endDate + options.start + options.duration,
      position: released,
      controller,
    });
  }
};

/** A call's guides as the fit takes them: points of the curve, in the order of the score. */
const guidesOf = ({ guides }: GuidedPedalOptions) =>
  [...guides].map(([date, position]) => ({ date, position }));

/**
 * The pedalling, as `<movement>` elements fitted to each press.
 *
 * Fitted to what the press recorded, where the call names no more than the press: the line is the
 * record (`AlignedPedal.travel`, since `1dec582`), corrected where the roll got it wrong on the
 * corrections desk, and placed on the score grid by the residual. What is fitted is only the bend
 * of each traversal: where a press starts, how deep it goes, where it holds and where it lifts are
 * all read off the line. A press without a line is a switch, and is written as the two constants a
 * switch is.
 *
 * Fitted to its guides, where the call states them: the points on the score the curve is to pass
 * through, as `InsertDynamics` passes through its own (`guidedMovements`). That is how a press's
 * shape is said where the record has none to give, as a roll's switch has not: an editor's reading
 * of how the pedal moved, and so the pedal desk's, not a correction of the roll. Guides are dated
 * on the score, so they need no residual, and may lie before the recorded onset.
 *
 * A call stating `direction` is one written before the line existed, and keeps the ramp it asked
 * for.
 */
export class InsertPedal extends AbstractTransformer<InsertPedalOptions> {
  readonly name = 'InsertPedal';
  requires = [TranslatePhysicalTimeToTicks];

  constructor(options?: InsertPedalOptions) {
    super(options ?? {});
  }

  /**
   * From its first guide to its last; otherwise the press it writes, or every press the residual
   * can place when it names none.
   */
  range(msm: Alignment, residual?: Residual): Range | undefined {
    const options = this.options;
    if (isGuided(options)) {
      const dates = [...options.guides.keys()];
      return dates.length === 0 ? undefined : { from: Math.min(...dates), to: Math.max(...dates) };
    }
    return rangeOfPress(options.pedal, msm, residual, isRamp(options) ? options : undefined);
  }

  /** The recorded press it writes, or every press where it names none. */
  override evidence(msm: Alignment): string[] {
    const { pedal } = this.options;
    return idsOf(msm.pedals.filter((p) => pedal === undefined || p['xml:id'] === pedal));
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    const options = this.options;

    if (isGuided(options)) {
      // The press is what the movements are named after and which pedal they move; where the
      // guides fall is the call's own.
      const pedal = msm.pedals.find((p) => p['xml:id'] === options.pedal);
      if (!pedal) {
        console.error(`InsertPedal: no press ${options.pedal} to guide`);
        return;
      }
      writeMovements(mpm, pedal, guidedMovements(guidesOf(options)));
      return;
    }

    // Where each pedal fell on the score grid, under the MPM as it stands. `movement` is held
    // out for the same reason every other fitter holds its own dimension out, though it changes
    // nothing here: a movementMap moves controllers, not the pedal marks this reads. The tick
    // figures for pedals carry no rubato compensation — the warp is taken off notes only, which
    // `removeRubatoDistortion` records as a standing @todo.
    const residual = deriveResidual(msm, mpm, { without: ['movement'] });

    for (const press of placedPresses(msm, residual, options.pedal)) {
      if (isRamp(options)) writeRamp(mpm, press, options);
      else if (press.tickTravel) writeMovements(mpm, press.pedal, approximateMovements(press.tickTravel));
    }
  }
}
