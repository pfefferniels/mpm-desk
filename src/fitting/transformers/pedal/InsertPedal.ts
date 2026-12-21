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

/** Brands a pedal depth in [0..1] as espressivo's `Normalized`, unchecked. */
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

/** Writes a press's movements, as the fit made them of its line or its guides. */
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
  // [knowledge] `??`, not `||`: a depth of 0 is a real depth (issue #46).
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
 * Without guides, fits the bend of each traversal of the press's recorded line, placed on the
 * score grid by the residual; a press without a line becomes two constants. With guides, the
 * curve passes through them and needs no residual. A call stating `direction` writes its ramp.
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
      const pedal = msm.pedals.find((p) => p['xml:id'] === options.pedal);
      if (!pedal) {
        console.error(`InsertPedal: no press ${options.pedal} to guide`);
        return;
      }
      writeMovements(mpm, pedal, guidedMovements(guidesOf(options)));
      return;
    }

    // Pedal tick positions carry no rubato compensation; see the @todo on `removeRubatoDistortion`.
    const residual = deriveResidual(msm, mpm, { without: ['movement'] });

    for (const press of placedPresses(msm, residual, options.pedal)) {
      if (isRamp(options)) writeRamp(mpm, press, options);
      else if (press.tickTravel) writeMovements(mpm, press.pedal, approximateMovements(press.tickTravel));
    }
  }
}
