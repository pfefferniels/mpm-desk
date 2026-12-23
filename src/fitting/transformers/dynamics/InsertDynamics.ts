import {
  type Fields,
  getInstructions,
  insertInstruction,
  type Mpm,
  fillInAt,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import { generateId, transformer, type ScopedTransformationOptions } from '../Transformer';
import { approximateDynamics, type DynamicsPoints } from './Approximation';
import type { WithEndDate } from '../tempo/tempoCalculations';
import { type Range } from '../range';

/**
 * A fitted `<dynamics>` plus the window it was fitted over. `endDate` is not an MPM attribute
 * and must not reach the document.
 */
export type DynamicsWithEndDate = Fields<'dynamics'> & WithEndDate;

interface InsertDynamicsOptions extends ScopedTransformationOptions {
  from: number;
  to: number;
  guides: Map<number, number>;
}

/** Fits a `<dynamics>` curve to the chords and guides from `from` to `to`, inclusive. */
export const InsertDynamics = transformer({
  name: 'InsertDynamics',

  range: ({ from, to }: InsertDynamicsOptions): Range => ({ from, to }),

  run(options: InsertDynamicsOptions, msm: Alignment, mpm: Mpm): void {
    const { scope, from, to } = options;
    const points = pointsOf(options, msm);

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
    fillInAt(mpm, 'dynamics', scope, instruction);
    closeTransition(options, mpm, instruction, fittingWindow);
  },
});

/**
 * Closes the fitted transition at `endDate` unless an instruction is already there; the
 * renderer drops a transition that has no successor.
 */
function closeTransition(
  { scope }: InsertDynamicsOptions,
  mpm: Mpm,
  instruction: Fields<'dynamics'>,
  endDate: number,
): void {
  const target = instruction.transitionTo;
  if (target === undefined || endDate <= instruction.date) return;

  const existing = getInstructions(mpm, 'dynamics', scope);
  if (existing.some((dynamics) => dynamics.date === endDate)) return;

  insertInstruction(mpm, 'dynamics', scope, {
    id: generateId('dynamics', endDate, mpm),
    date: endDate,
    volume: target,
  });
}

/** A point per chord or guide of the scope: the guide where there is one, else the chord mean. */
function pointsOf({ scope, guides }: InsertDynamicsOptions, msm: Alignment): DynamicsPoints[] {
  const chords = msm.in(scope).chords();

  // A guide need not fall on a chord, so guide dates are merged with chord dates.
  const dates = [...new Set([...chords.keys(), ...guides.keys()])].sort((a, b) => a - b);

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
