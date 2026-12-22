import { fitTransitionCurve, type TransitionShape } from 'espressivo';
import { hashSeed, seededRandom } from '../../random';
import type { TickVertex } from '../tempo/tickTimes';

/** A movement as fitted: where it starts, what it holds or moves towards, and how it bends. */
export interface FittedMovement {
  readonly date: number;
  readonly position: number;
  readonly transitionTo?: number;
  readonly curvature?: number;
  readonly protraction?: number;
}

/**
 * Where the search starts: a `<movement>`'s default bend (curvature 0.4, no protraction). The
 * search stops at the first shape within tolerance, so a line along a default ramp keeps it.
 */
const MOVEMENT_DEFAULT: TransitionShape = { curvature: 0.4, protraction: 0 };
const MAX_ITERATIONS = 5000;
/** What counts as explained: two hundredths of the stroke per vertex, summed over the traversal. */
const ERROR_PER_VERTEX = 0.02;
/** Slower than this, a full stroke in ten seconds, a stretch of the line is a hold. */
const HOLD_PER_MS = 0.1 / 1000;

const isTraversalStep = (from: TickVertex, to: TickVertex, direction: number): boolean =>
  Math.sign(to.position - from.position) === direction &&
  Math.abs(to.position - from.position) / (to.ms - from.ms) >= HOLD_PER_MS;

/** The last index of the traversal starting at `start`, or `start` where none does. */
const traversalEnd = (line: readonly TickVertex[], start: number): number => {
  const next = line[start + 1];
  if (!next) return start;
  const direction = Math.sign(next.position - line[start].position);
  if (!isTraversalStep(line[start], next, direction)) return start;
  const broken = line.findIndex((vertex, i) => i > start + 1 && !isTraversalStep(line[i - 1], vertex, direction));
  return broken === -1 ? line.length - 1 : broken - 1;
};

/** A point the pedal is to pass through: where in the score, and how far down. */
interface Guide {
  readonly date: number;
  readonly position: number;
}

/** The bend that passes closest through a traversal's points, its ends taken as they are. */
const bend = (traversal: readonly Guide[]): TransitionShape => {
  const first = traversal[0];
  const last = traversal[traversal.length - 1];
  const samples = traversal.map(({ date, position }) => ({ date, value: position }));
  const { curvature, protraction } = fitTransitionCurve(
    { startDate: first.date, endDate: last.date, from: first.position, to: last.position },
    samples,
    {
      initial: MOVEMENT_DEFAULT,
      // [knowledge] Seed from the samples, not a clock, so the same line always fits the same way.
      random: seededRandom(hashSeed(JSON.stringify(samples))),
      maxIterations: MAX_ITERATIONS,
      tolerance: ERROR_PER_VERTEX * samples.length,
    },
  );
  return { curvature, protraction };
};

/**
 * The movements a press's line comes to. Three or more vertices moving one way at a traversal's
 * pace become one bent transition, and a single step stays a step. A constant restating the held
 * position is left out, except right after a transition, which it ends.
 */
export const approximateMovements = (line: readonly TickVertex[]): FittedMovement[] => {
  const movements: FittedMovement[] = [];
  const restates = (vertex: TickVertex) => {
    const last = movements.at(-1);
    return last !== undefined && last.transitionTo === undefined && last.position === vertex.position;
  };

  let at = 0;
  while (at < line.length) {
    const end = traversalEnd(line, at);
    if (end - at >= 2) {
      const traversal = line.slice(at, end + 1);
      movements.push({
        date: line[at].date,
        position: line[at].position,
        transitionTo: line[end].position,
        ...bend(traversal),
      });
      at = end;
      continue;
    }
    if (!restates(line[at])) movements.push({ date: line[at].date, position: line[at].position });
    at += 1;
  }
  return movements;
};

/** The last index of the one-way run of guides from `start`, or `start` where none does. */
const runEnd = (guides: readonly Guide[], start: number): number => {
  const next = guides[start + 1];
  if (!next) return start;
  const direction = Math.sign(next.position - guides[start].position);
  if (direction === 0) return start;
  let end = start + 1;
  while (end + 1 < guides.length && Math.sign(guides[end + 1].position - guides[end].position) === direction) end++;
  return end;
};

/**
 * The movements a curve through guides comes to. Two guides at different positions are a
 * movement between them, bent only when guides between them keep moving the same way; two at
 * one position are a hold.
 */
export const guidedMovements = (guides: readonly Guide[]): FittedMovement[] => {
  const sorted = guides.toSorted((a, b) => a.date - b.date);
  const movements: FittedMovement[] = [];
  const restates = (guide: Guide) => {
    const last = movements.at(-1);
    return last !== undefined && last.transitionTo === undefined && last.position === guide.position;
  };

  let at = 0;
  while (at < sorted.length) {
    const end = runEnd(sorted, at);
    if (end > at) {
      const run = sorted.slice(at, end + 1);
      movements.push({
        date: sorted[at].date,
        position: sorted[at].position,
        transitionTo: sorted[end].position,
        ...(run.length > 2 && bend(run)),
      });
      at = end;
      continue;
    }
    if (!restates(sorted[at])) movements.push({ date: sorted[at].date, position: sorted[at].position });
    at += 1;
  }
  return movements;
};

/** What a movement does to the pedal, read against the position held before it. */
const roleOf = (before: number, movement: FittedMovement): string => {
  if (movement.transitionTo === undefined && movement.position === 0) return 'rest';
  const reached = movement.transitionTo ?? movement.position;
  return reached > before ? 'down' : reached < before ? 'up' : 'held';
};

/**
 * An id per movement, named for what it does: `_down`, `_held`, `_up`, `_rest`, with an ordinal
 * where a press does the same thing twice, as a retake does.
 */
export const movementIds = (pressId: string, movements: readonly FittedMovement[]): string[] => {
  const seen = new Map<string, number>();
  let before = 0;
  return movements.map((movement) => {
    const role = roleOf(before, movement);
    before = movement.transitionTo ?? movement.position;
    const nth = (seen.get(role) ?? 0) + 1;
    seen.set(role, nth);
    return nth === 1 ? `${pressId}_${role}` : `${pressId}_${role}_${String(nth)}`;
  });
};
