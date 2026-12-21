/**
 * The piece cut into tempo segments, with the millisecond timeline anchored on the recording: at
 * every tempo boundary the cursor re-anchors on the recorded onset of the note sitting on it.
 *
 * Two timelines result: the recording's ({@link PlacedTempo.startMs}), on which recorded onsets
 * are placed, and the tempo map's own ({@link PlacedTempo.renderedStartMs}), on which a renderer
 * plays every tick and on which a distance stated in ticks must be measured.
 */
// [knowledge] Walk the tempo list only through `placeTempos`: a hand-copy diverges, e.g. anchoring
// on another part's notes under part-scoped tempo maps.
import { getInstructions, Mpm, type Scope } from '../../instructions/index';
import { Alignment, type AlignedNote } from '../../alignment';
import {
  dateAtMilliseconds,
  millisecondsAt,
  resolveSpan,
  type TempoWithEndDate,
} from './tempoCalculations';
import type { Tempo as ResolvedTempo } from 'espressivo';
import { elementAt, withNext } from 'espressivo';

export interface PlacedTempo {
  /** The instruction, carrying the date the next one starts (or the end of the score). */
  readonly tempo: TempoWithEndDate;

  /** The instruction as the renderer resolves it; resolved once, since resolving parses `@bpm`. */
  readonly resolved: ResolvedTempo;

  /**
   * The date the next instruction starts, or `undefined` for the last segment (whose
   * `tempo.endDate` is the end of the score).
   */
  readonly nextDate: number | undefined;

  /** Where the segment begins on the recorded millisecond timeline. */
  readonly startMs: number;

  /**
   * Where the segment begins on the timeline the tempo map makes by itself: the sum of what every
   * earlier `<tempo>` says it lasts, from zero at the first.
   */
  readonly renderedStartMs: number;

  /** What the `<tempo>` says the segment lasts, in milliseconds. */
  readonly modelledMs: number;

  /** The note whose recorded onset sits exactly on the segment's end, if there is one. */
  readonly anchor: AlignedNote | undefined;

  /**
   * What the recording says the segment lasts: the anchor's onset less {@link startMs}, or
   * {@link modelledMs} where no note lands on the boundary. `startMs + measuredMs` is always the
   * next segment's `startMs`, so this, not `modelledMs`, bounds a segment as a recording window.
   */
  readonly measuredMs: number;
}

/**
 * The tempo segments of one scope, in order, with the millisecond cursor already anchored; empty
 * when the scope has no `<tempo>`.
 */
export const placeTempos = (msm: Alignment, mpm: Mpm, scope: Scope): PlacedTempo[] => {
  const tempos = getInstructions(mpm, 'tempo', scope);

  // [knowledge] Anchor on this scope's notes, not `allNotes`: the boundary must be dated by a note
  // this tempo governs. Indexed once by date (first note wins) to keep placement linear.
  const anchorByDate = new Map<number, AlignedNote>();
  for (const note of msm.in(scope).notes()) {
    if (!anchorByDate.has(note.date)) anchorByDate.set(note.date, note);
  }

  const segments: PlacedTempo[] = [];
  let startMs = 0;
  let renderedStartMs = 0;

  for (const [current, next] of withNext(tempos)) {
    const nextDate = next?.date;
    const endDate = nextDate ?? msm.end;

    const tempo: TempoWithEndDate = { ...current, endDate };
    const resolved = resolveSpan(tempo);
    const modelledMs = millisecondsAt(endDate, resolved);

    const anchor = anchorByDate.get(endDate);
    const measuredMs = anchor ? anchor['milliseconds.date'] - startMs : modelledMs;

    segments.push({
      tempo,
      resolved,
      nextDate,
      startMs,
      renderedStartMs,
      modelledMs,
      anchor,
      measuredMs,
    });

    startMs += measuredMs;
    renderedStartMs += modelledMs;
  }

  return segments;
};

/**
 * Whether `date` falls in the stretch of score this segment governs. The windows tile
 * `[tempos[0].date, ∞)`, so a date before the first `<tempo>` has no segment.
 */
export const coversDate = (segment: PlacedTempo, date: number): boolean =>
  date >= segment.tempo.date && (segment.nextDate === undefined || date < segment.nextDate);

/**
 * The segment governing a millisecond time on the recording's timeline. The windows
 * `[startMs, startMs + measuredMs)` are contiguous, the first open to −∞ and the last to +∞, so
 * every finite time has exactly one segment; where the cursor runs backwards, the later wins.
 */
export const segmentAtMs = (segments: PlacedTempo[], ms: number): PlacedTempo | undefined => {
  // [knowledge] Keep both ends open: an onset can precede the first modelled moment and a release
  // follow the score's end; closing them lost the last note's `tickDuration` (issue #27).
  for (let i = segments.length - 1; i > 0; i--) {
    const segment = elementAt(segments, i, 'the placed tempo segments');
    if (ms >= segment.startMs) return segment;
  }
  return segments[0];
};

/**
 * The segment a renderer times a note on `date` under: as {@link coversDate}, except that a note
 * on a `<tempo>`'s own date stays with the one before it, as `TempoMap.renderTempoToMap` does. A
 * date at or before the first `<tempo>` answers with the first, not the renderer's 100 bpm default.
 */
export const segmentTiming = (segments: PlacedTempo[], date: number): PlacedTempo | undefined =>
  segments.find((segment) => segment.nextDate === undefined || date <= segment.nextDate);

/**
 * Where the tempo map by itself puts a tick, in milliseconds from its first `<tempo>`: continuous
 * across boundaries and extended past both ends; `undefined` where the scope has no `<tempo>`.
 */
export const renderedMsAt = (segments: PlacedTempo[], date: number): number | undefined => {
  const segment = segmentTiming(segments, date);
  if (!segment) return undefined;
  const ms = segment.renderedStartMs + millisecondsAt(date, segment.resolved);
  return Number.isFinite(ms) ? ms : undefined;
};

/**
 * The tick the tempo map by itself puts at a millisecond time: the inverse of
 * {@link renderedMsAt}. The first segment takes every time before the map begins.
 */
export const dateAtRenderedMs = (segments: PlacedTempo[], ms: number): number | undefined => {
  let segment = segments[0];
  for (let i = segments.length - 1; i > 0; i--) {
    const candidate = elementAt(segments, i, 'the placed tempo segments');
    if (ms >= candidate.renderedStartMs) {
      segment = candidate;
      break;
    }
  }
  if (!segment) return undefined;
  const date = dateAtMilliseconds(ms - segment.renderedStartMs, segment.resolved);
  return Number.isFinite(date) ? date : undefined;
};
