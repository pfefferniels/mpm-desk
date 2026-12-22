/**
 * Where a recorded onset falls on the score grid: `tickDate` and `tickDuration` for each note and
 * pedal, under the `<tempo>` instructions already in the MPM, computed on demand.
 */
// [knowledge] At each tempo boundary the millisecond cursor re-anchors on the recorded onset, so
// the tick domain depends on the recording and cannot be recovered from a rendered performance.
import { getInstructions, Mpm, scopesOf } from '../../instructions/index';
import { Alignment, travelOf, type AlignedPedal } from '../../alignment';
import { dateAtMilliseconds } from './tempoCalculations';
import { coversDate, placeTempos, type PlacedTempo, segmentAtMs } from './placedTempos';
import { removeRubatoDistortion } from '../rubato/rubatoMath';

/** One vertex of a press's line on the score grid, keeping the recording's own time beside it. */
export interface TickVertex {
  readonly date: number;
  readonly ms: number;
  readonly position: number;
}

/** Where one note or pedal fell on the score grid. Absent fields mean "no tempo covered it". */
export interface TickTime {
  tickDate?: number;
  tickDuration?: number;
  /** A press's line, vertex by vertex, where every vertex fell under a tempo. */
  tickTravel?: readonly TickVertex[];
}

/**
 * The derived positions, notes and pedals kept apart because their ids are only unique within
 * their own map.
 */
export interface TickTimes {
  readonly notes: Map<string, TickTime>;
  readonly pedals: Map<string, TickTime>;
}

export const emptyTickTimes = (): TickTimes => ({ notes: new Map(), pedals: new Map() });

/** The entry for an id, created on first ask, returned for writing in place. */
const at = (table: Map<string, TickTime>, id: string): TickTime => {
  const existing = table.get(id);
  if (existing) return existing;
  const fresh: TickTime = {};
  table.set(id, fresh);
  return fresh;
};

/**
 * Where a recorded time falls on the tick grid, under whichever segment governs it, or
 * `undefined` when no segment governs it or the time is unknown.
 */
const tickAtMs = (segments: PlacedTempo[], ms: number): number | undefined => {
  const segment = segmentAtMs(segments, ms);
  if (!segment) return undefined;
  const ticks = dateAtMilliseconds(ms - segment.startMs, segment.resolved);
  return Number.isFinite(ticks) ? ticks : undefined;
};

/** A press's line on the tick grid, or nothing where any of its vertices falls under no tempo. */
const tickTravelOf = (segments: PlacedTempo[], pedal: AlignedPedal): TickVertex[] | undefined => {
  const placed = travelOf(pedal).map(({ ms, position }) => {
    const date = tickAtMs(segments, pedal['milliseconds.date'] + ms);
    return date === undefined ? undefined : { date, ms, position };
  });
  return placed.every((vertex): vertex is TickVertex => vertex !== undefined) ? placed : undefined;
};

/**
 * Writes `tickDate` for every note and pedal a segment covers. A note is placed by the segment
 * covering its score date; a pedal, which has no score date, by the segment its recorded onset
 * falls in. The first scope to place a pedal keeps it (`scopesOf` puts `global` first).
 */
const addTickOnsets = (msm: Alignment, mpm: Mpm, times: TickTimes) => {
  for (const scope of scopesOf(mpm)) {
    const segments = placeTempos(msm, mpm, scope);
    if (segments.length === 0) continue;

    for (const note of msm.in(scope).notes()) {
      const segment = segments.find((s) => coversDate(s, note.date));
      if (!segment) continue;
      const tickDate = dateAtMilliseconds(
        note['milliseconds.date'] - segment.startMs,
        segment.resolved,
      );
      if (!Number.isFinite(tickDate)) continue;
      at(times.notes, note['xml:id']).tickDate = tickDate;
    }

    for (const pedal of msm.pedals) {
      if (times.pedals.get(pedal['xml:id'])?.tickDate !== undefined) continue;
      const tickDate = tickAtMs(segments, pedal['milliseconds.date']);
      if (tickDate === undefined) continue;
      at(times.pedals, pedal['xml:id']).tickDate = tickDate;
    }
  }
};

/**
 * Writes `tickDuration` from the onsets {@link addTickOnsets} placed, so it must run after it.
 * A release is placed by the segment governing the release; an unplaced onset leaves the
 * duration unknown.
 */
const addTickDurations = (msm: Alignment, mpm: Mpm, times: TickTimes) => {
  for (const scope of scopesOf(mpm)) {
    const segments = placeTempos(msm, mpm, scope);
    if (segments.length === 0) continue;

    for (const note of msm.in(scope).notes()) {
      const time = times.notes.get(note['xml:id']);
      if (time?.tickDate === undefined) continue;
      const release = tickAtMs(segments, note['milliseconds.date.end']);
      if (release === undefined) continue;
      time.tickDuration = release - time.tickDate;
    }

    // First scope wins, as for the onsets. The line goes with the release.
    for (const pedal of msm.pedals) {
      const time = times.pedals.get(pedal['xml:id']);
      if (time?.tickDate === undefined || time.tickDuration !== undefined) continue;
      const release = tickAtMs(segments, pedal['milliseconds.date.end']);
      if (release === undefined) continue;
      time.tickDuration = release - time.tickDate;
      time.tickTravel = tickTravelOf(segments, pedal);
    }
  }
};

/**
 * Where every note and pedal fell on the score grid, under the MPM as it stands, with the warp of
 * the document's `<rubato>`s taken back off.
 */
export const computeTickTimes = (msm: Alignment, mpm: Mpm): TickTimes => {
  const times = emptyTickTimes();

  // [knowledge] Keep this order: durations are measured from the onsets, and the rubato warp comes
  // off positions already placed.
  addTickOnsets(msm, mpm, times);
  addTickDurations(msm, mpm, times);

  // [knowledge] Removal would compound if a global and a part rubato covered one note; rubatos
  // are written in one scope.
  for (const scope of scopesOf(mpm)) {
    if (getInstructions(mpm, 'rubato', scope).length === 0) continue;
    removeRubatoDistortion(msm, mpm, scope, times);
  }

  return times;
};
