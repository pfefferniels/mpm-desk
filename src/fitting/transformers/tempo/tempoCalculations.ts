/** Tick ⇄ millisecond conversion under a `<tempo>` instruction, at {@link PULSES_PER_QUARTER}. */
// [knowledge] Delegate to espressivo's timing functions, never hand-copy them: a copy drifts from
// the renderer on edge values of `meanTempoAt`.
import { tempoAt, type Tempo as ResolvedTempo } from 'espressivo';
import {
  computeElapsedMs as computeElapsedMsAt,
  computeMillisecondsAt as computeMillisecondsAtPpq,
  dateAtMilliseconds as dateAtMillisecondsAtPpq,
  getTempoAt,
  millisecondsAt as millisecondsAtPpq,
  resolveSpan,
  ticksForConstantTempo as ticksForConstantTempoAtPpq,
  type WithEndDate,
} from 'espressivo';
import type { Fields } from '../../instructions/index';
import { beatLengthInTicks, PULSES_PER_QUARTER } from '../../ppq';

// Re-exported as they stand: neither depends on the resolution.
export { getTempoAt, resolveSpan };
export type { WithEndDate };

/** A `<tempo>`, `@xml:id` included, plus the date the next one takes over. */
export type TempoWithEndDate = Fields<'tempo'> & WithEndDate;

/** Elapsed milliseconds from the start of an already-resolved span to `date`, at 720 ppq. */
export const millisecondsAt = (date: number, tempo: ResolvedTempo): number =>
  millisecondsAtPpq(date, tempo, PULSES_PER_QUARTER);

/** Elapsed milliseconds from the start of `tempo`'s span to `date`, at 720 ppq. */
export const computeMillisecondsAt = (date: number, tempo: TempoWithEndDate): number =>
  computeMillisecondsAtPpq(date, tempo, PULSES_PER_QUARTER);

/** The tick span a millisecond span covers at a constant tempo, at 720 ppq. */
export const ticksForConstantTempo = (
  milliseconds: number,
  tempo: Pick<Fields<'tempo'>, 'bpm' | 'beatLength'>,
): number => ticksForConstantTempoAtPpq(milliseconds, tempo, PULSES_PER_QUARTER);

/** The exact inverse of {@link millisecondsAt}, at 720 ppq. */
export const dateAtMilliseconds = (targetMilliseconds: number, tempo: ResolvedTempo): number =>
  dateAtMillisecondsAtPpq(targetMilliseconds, tempo, PULSES_PER_QUARTER);

/**
 * Fits the `meanTempoAt` parameter (0–1) for a power-function tempo curve by minimising the
 * squared error against a sampled trail of (seconds, bpm) points drawn by the user.
 *
 * The curve is the one the renderer draws ({@link tempoAt}), with `x` a fraction of elapsed
 * seconds rather than of ticks.
 */
export function fitMeanTempoAt(
  from: { seconds: number; bpm: number },
  to: { seconds: number; bpm: number },
  trail: { seconds: number; bpm: number }[],
): number {
  const duration = to.seconds - from.seconds;
  const bpmRange = to.bpm - from.bpm;

  if (Math.abs(duration) < 1e-9 || Math.abs(bpmRange) < 1e-9 || trail.length < 2) return 0.5;

  const normalized = trail
    .map((pt) => ({
      x: (pt.seconds - from.seconds) / duration,
      bpm: pt.bpm,
    }))
    .filter((pt) => pt.x > 0.01 && pt.x < 0.99);

  if (normalized.length === 0) return 0.5;

  let bestIm = 0.5;
  let bestError = Infinity;

  for (let i = 2; i <= 98; i++) {
    const im = i / 100;
    const curve = resolveSpan({
      date: 0,
      endDate: 1,
      beatLength: 0.25,
      bpm: from.bpm,
      transitionTo: to.bpm,
      meanTempoAt: im,
    });
    let error = 0;
    for (const pt of normalized) {
      const predicted = tempoAt(curve, pt.x);
      error += (predicted - pt.bpm) ** 2;
    }
    if (error < bestError) {
      bestError = error;
      bestIm = im;
    }
  }

  return bestIm;
}

/**
 * Computes elapsed milliseconds for a tempo segment of `segLengthBeats` beats, transitioning from
 * `startBpm` to `endBpm` with the given `meanTempoAt` curve shape.
 */
export function computeElapsedMs(
  startBpm: number,
  endBpm: number,
  meanTempoAt: number,
  segLengthBeats: number,
): number {
  // [knowledge] Keep the renderer's quadrature: `optimizeForElapsedTime` bisects against this to
  // 0.1 ms, far finer than a local approximation's error.
  return computeElapsedMsAt(startBpm, endBpm, meanTempoAt, segLengthBeats, PULSES_PER_QUARTER);
}

/**
 * Adjusts `startBpm`, `endBpm`, and `meanTempoAt` so the segment spanning `[startTick, endTick)`
 * matches `targetMs` milliseconds, scaling the BPMs (`bpmScaled`) only when the curve shape
 * alone cannot reach the target.
 */
export function optimizeForElapsedTime(
  startBpm: number,
  endBpm: number,
  meanTempoAt: number,
  beatLength: number,
  startTick: number,
  endTick: number,
  targetMs: number,
): { startBpm: number; endBpm: number; meanTempoAt: number; bpmScaled: boolean } {
  const segLengthBeats = Math.abs(endTick - startTick) / beatLengthInTicks(beatLength);
  if (segLengthBeats <= 0 || targetMs <= 0) {
    return { startBpm, endBpm, meanTempoAt, bpmScaled: false };
  }

  if (Math.abs(startBpm - endBpm) < 0.5) {
    const neededBpm = (segLengthBeats * 60000) / targetMs;
    const avgBpm = (startBpm + endBpm) / 2;
    const scaled = Math.abs(neededBpm - avgBpm) > 0.5;
    return { startBpm: neededBpm, endBpm: neededBpm, meanTempoAt: 0.5, bpmScaled: scaled };
  }

  const msAt02 = computeElapsedMs(startBpm, endBpm, 0.02, segLengthBeats);
  const msAt98 = computeElapsedMs(startBpm, endBpm, 0.98, segLengthBeats);
  const msMin = Math.min(msAt02, msAt98);
  const msMax = Math.max(msAt02, msAt98);

  if (targetMs >= msMin && targetMs <= msMax) {
    const increasing = msAt98 > msAt02;
    let lo = 0.02,
      hi = 0.98;

    for (let iter = 0; iter < 50; iter++) {
      const mid = (lo + hi) / 2;
      const msMid = computeElapsedMs(startBpm, endBpm, mid, segLengthBeats);
      if (Math.abs(msMid - targetMs) < 0.1) {
        return { startBpm, endBpm, meanTempoAt: mid, bpmScaled: false };
      }
      if (msMid < targetMs === increasing) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    return { startBpm, endBpm, meanTempoAt: (lo + hi) / 2, bpmScaled: false };
  }

  const currentMs = computeElapsedMs(startBpm, endBpm, meanTempoAt, segLengthBeats);
  const scale = currentMs / targetMs;
  return {
    startBpm: startBpm * scale,
    endBpm: endBpm * scale,
    meanTempoAt,
    bpmScaled: true,
  };
}
