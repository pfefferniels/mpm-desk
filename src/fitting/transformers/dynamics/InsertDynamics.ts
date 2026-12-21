import {
  type Fields,
  getInstructions,
  insertInstruction,
  type Mpm,
  type Scope,
  fillInAt,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import {
  AbstractTransformer,
  generateId,
  type ScopedTransformationOptions,
} from '../Transformer';
import { approximateDynamics, type DynamicsPoints } from './Approximation';
import type { WithEndDate } from '../tempo/tempoCalculations';
import { type Range } from '../range';

/**
 * A fitted `<dynamics>` plus the window it was fitted over. `endDate` is not an MPM attribute
 * and must not reach the document.
 */
export type DynamicsWithEndDate = Fields<'dynamics'> & WithEndDate;

export interface InsertDynamicsOptions extends ScopedTransformationOptions {
  from: number;
  to: number;
  guides: Map<number, number>;
}

export class InsertDynamics extends AbstractTransformer<InsertDynamicsOptions> {
  readonly name = 'InsertDynamics';
  requires = [];

  constructor(options?: InsertDynamicsOptions) {
    super(
      options || {
        scope: 'global',
        from: 0,
        to: 0,
        guides: new Map(),
      },
    );
  }

  range(): Range {
    return { from: this.options.from, to: this.options.to };
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    const points = this.asPoints(msm, this.options.scope);
    const { from, to } = this.options;

    const relevantPoints = points.filter((p) => p.date >= from && p.date <= to);
    const fitted = approximateDynamics(relevantPoints);
    if (!fitted) return;

    const { endDate: fittingWindow, ...fit } = fitted;
    const instruction: Fields<'dynamics'> = {
      ...fit,
      id: generateId('dynamics', fit.date, mpm),
    };

    // [knowledge] `fillInAt`, not `insertInstruction`: the previous segment's closing <dynamics>
    // may sit at this date, and one element must carry both or the closer shadows this curve.
    fillInAt(mpm, 'dynamics', this.options.scope, instruction);
    this.closeTransition(mpm, instruction, fittingWindow);
  }

  /**
   * Closes the fitted transition at `endDate` unless an instruction is already there; the
   * renderer drops a transition that has no successor.
   */
  private closeTransition(mpm: Mpm, instruction: Fields<'dynamics'>, endDate: number) {
    const target = instruction.transitionTo;
    if (target === undefined || endDate <= instruction.date) return;

    const existing = getInstructions(mpm, 'dynamics', this.options.scope);
    if (existing.some((dynamics) => dynamics.date === endDate)) return;

    insertInstruction(mpm, 'dynamics', this.options.scope, {
      id: generateId('dynamics', endDate, mpm),
      date: endDate,
      volume: target,
    });
  }

  private asPoints(msm: Alignment, part: Scope): DynamicsPoints[] {
    const chords = msm.in(part).chords();
    const { guides } = this.options;

    // A guide need not fall on a chord, so guide dates are merged with chord dates.
    const dates = [...new Set([...chords.keys(), ...guides.keys()])].sort(
      (a, b) => a - b,
    );

    return dates.flatMap((date) => {
      // [knowledge] Keep this filter: the aligner may omit `velocity` despite its type (NaN mean).
      const notesWithVolume = (chords.get(date) ?? []).filter((n) => n.velocity !== undefined);

      // [knowledge] `??`, not `||`: a guide of 0 still replaces the chord mean (issue #46).
      const guide = guides.get(date);
      if (guide === undefined && notesWithVolume.length === 0) return [];

      const velocity =
        guide ??
        notesWithVolume.reduce((sum, curr) => sum + curr.velocity, 0) / notesWithVolume.length;

      return [{ date, velocity }];
    });
  }
}
