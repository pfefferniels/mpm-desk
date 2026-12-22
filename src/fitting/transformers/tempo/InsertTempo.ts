import {
  getInstructions,
  insertInstruction,
  type Fields,
  type Mpm,
  removeInstruction,
  type Scope,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import { generateId, transformer, type ScopedTransformationOptions } from '../Transformer';
import { elementAt } from 'espressivo';
import { type Range } from '../range';

export interface InsertTempoOptions extends ScopedTransformationOptions {
  /** Where the tempo is stated, in ticks. */
  from: number;
  /** Where it stops applying, in ticks, exclusive. */
  to: number;
  bpm: number;
  /** The tempo at `to`, if this is a transition rather than a step. */
  transitionTo?: number;
  meanTempoAt?: number;
  beatLength: number;
}

/**
 * A tempo somebody states, rather than one the fitter solves for.
 *
 * Owns `[from, to)`: removes every `<tempo>` inside it and, if nothing states a tempo at `to`,
 * writes back the one in force there, which it disowns: the call's doing but not its subject.
 * Rewrites `milliseconds.date` on every note and pedal ({@link Alignment.shiftToFirstOnset}).
 */
export const InsertTempo = transformer({
  name: 'InsertTempo',

  range: ({ from, to }: InsertTempoOptions): Range => ({ from, to }),

  run(options: InsertTempoOptions, msm: Alignment, mpm: Mpm): string[] {
    msm.shiftToFirstOnset();
    const { scope, from, to, bpm, transitionTo, meanTempoAt, beatLength } = options;

    const boundary = removeAffectedTempoInstructions(mpm, scope, from, to);

    const tempo: Fields<'tempo'> = {
      id: generateId('tempo', from, mpm),
      date: from,
      bpm,
      beatLength,
      ...(transitionTo !== undefined
        ? {
            transitionTo,
            meanTempoAt: meanTempoAt ?? 0.5,
          }
        : {}),
    };

    insertInstruction(mpm, 'tempo', scope, tempo);
    return boundary === undefined ? [] : [boundary];
  },
});

/**
 * Removes every `<tempo>` of `scope` in `[from, to)`. Where one of them is in force at `to` and
 * nothing is stated there, writes it back at `to` and returns the id it wrote it under.
 */
function removeAffectedTempoInstructions(
  mpm: Mpm,
  scope: Scope,
  from: number,
  to: number,
): string | undefined {
  const existing = getInstructions(mpm, 'tempo', scope)
    .slice()
    .sort((a, b) => a.date - b.date);
  if (existing.length === 0) return undefined;

  const isCovered = (date: number) => date >= from && date < to;

  const boundary = to;
  if (!existing.some((t) => t.date === boundary)) {
    const effectiveIndex = findEffectiveTempoIndex(existing, boundary);
    if (effectiveIndex !== -1) {
      const effectiveTempo = elementAt(existing, effectiveIndex, 'the sorted tempo instructions');
      if (isCovered(effectiveTempo.date)) {
        const restore: Fields<'tempo'> = {
          id: generateId('tempo', boundary, mpm),
          date: boundary,
          beatLength: effectiveTempo.beatLength,
          bpm: effectiveTempo.bpm,
        };
        for (const t of existing) {
          if (isCovered(t.date)) removeInstruction(mpm, t);
        }
        insertInstruction(mpm, 'tempo', scope, restore);
        return restore.id;
      }
    }
  }

  for (const t of existing) {
    if (isCovered(t.date)) removeInstruction(mpm, t);
  }
  return undefined;
}

/** The last tempo at or before `date`, or -1 if the list starts after it. */
function findEffectiveTempoIndex(tempos: readonly { date: number }[], date: number): number {
  let result = -1;
  for (const [i, tempo] of tempos.entries()) {
    if (tempo.date <= date) result = i;
    else break;
  }
  return result;
}
