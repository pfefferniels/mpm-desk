import type { Fields } from '../../instructions/index';
import { fitTransitionCurve, innerControlPointsXPositions, transitionValueAt } from 'espressivo';
import type { TransitionShape } from 'espressivo';
import type { Normalized } from 'espressivo';
import { v4 } from 'uuid';
import type { DynamicsWithEndDate } from './InsertDynamics';
import { hashSeed, seededRandom } from '../../random';
import { head, isNonEmpty, last } from 'espressivo';

export interface DynamicsPoints {
  date: number;
  velocity: number;
}

export interface InnerControlPoints {
  x1: number;
  x2: number;
}

/**
 * The two inner control points of the cubic Bézier a `<dynamics>` or `<movement>` transition is
 * shaped by, derived from `@curvature` and `@protraction`.
 *
 * Requires absent attributes already defaulted: `<dynamics>` and `<movement>` default curvature
 * differently (0.0 and 0.4).
 */
export const computeInnerControlPointsXPositions = (
  curvature: number,
  protraction: number,
): InnerControlPoints => {
  const [x1, x2] = innerControlPointsXPositions(curvature, protraction);
  return { x1, x2 };
};

/** The value a transition holds at `date`, for the shape `<dynamics>` and `<movement>` share. */
const transitionValueOf = (
  span: { date: number; endDate: number } & InnerControlPoints,
  from: number,
  to: number,
  date: number,
): number =>
  transitionValueAt(span.x1, span.x2, span.date, span.endDate, from, to, date);

/** The volume the fitted `<dynamics>` sounds at `date`. */
export const volumeAtDate = (
  instruction: DynamicsWithEndDate & InnerControlPoints,
  date: number,
): number =>
  transitionValueOf(
    instruction,
    +instruction.volume,
    // [knowledge] `??`, not truthiness: a target of 0 is a real target (issue #46).
    +(instruction.transitionTo ?? instruction.volume),
    date,
  );

/**
 * Where the fitted `<movement>` puts its controller at `date`. Takes the resolved `position`,
 * since a `<movement>` without one inherits where the previous one ended.
 */
export const positionAtDate = (
  instruction: Fields<'movement'> & { position: Normalized; endDate: number } & InnerControlPoints,
  date: number,
): number =>
  transitionValueOf(
    instruction,
    instruction.position,
    instruction.transitionTo ?? instruction.position,
    date,
  );

// Five velocity steps over the whole run: how precisely a piano roll reports a velocity.
const MAX_ERROR = 5;
const MAX_ITERATIONS = 5000;

/** The shape the search departs from: a straight ramp, which assumes nothing about the bend. */
const STRAIGHT: TransitionShape = { curvature: 0.5, protraction: 0 };

/**
 * The `<dynamics>` that best explains a run of measured velocities, or `undefined` for no points.
 *
 * The first and last velocity become `@volume` and `@transition.to`. One point gives a constant;
 * two points, or equal end velocities, give a straight ramp. The same points always give the
 * same fit.
 */
export const approximateDynamics = (points: DynamicsPoints[]): DynamicsWithEndDate | undefined => {
  if (!isNonEmpty(points)) {
    console.error('approximateDynamics requires at least one point');
    return;
  }

  const first = head(points);
  const final = last(points);

  if (points.length === 1) {
    return {
      id: `dynamics_${v4()}`,
      date: first.date,
      endDate: first.date,
      volume: first.velocity,
    };
  }

  const equal = first.velocity === final.velocity;
  if (points.length === 2 || equal) {
    return {
      id: `dynamics_${v4()}`,
      date: first.date,
      endDate: final.date,
      volume: first.velocity,
      transitionTo: equal ? undefined : final.velocity,
      ...STRAIGHT,
    };
  }

  const span = {
    startDate: first.date,
    endDate: final.date,
    from: first.velocity,
    to: final.velocity,
  };

  const { curvature, protraction } = fitTransitionCurve(
    span,
    points.map((point) => ({ date: point.date, value: point.velocity })),
    {
      initial: STRAIGHT,
      // [knowledge] Seed from the points, not a clock: a re-run chain must write the same document.
      random: seededRandom(hashSeed(JSON.stringify(points))),
      maxIterations: MAX_ITERATIONS,
      tolerance: MAX_ERROR,
    },
  );

  return {
    id: `dynamics_${v4()}`,
    date: first.date,
    endDate: final.date,
    volume: first.velocity,
    transitionTo: final.velocity,
    curvature,
    protraction,
  };
};
