import { performMsmToData } from 'espressivo';
import type { PerformanceData, PerformedNote } from 'espressivo';
import { Alignment } from '../../../src/fitting/alignment';
import { createMpm, exportMPM, Mpm } from '../../../src/fitting/instructions/index';
import type { Transformer } from '../../../src/fitting/transformers/Transformer';
import { compareTransformers } from '../../../src/fitting/transformers/index';
import {
  InsertTempo,
  TranslatePhysicalTimeToTicks,
} from '../../../src/fitting/transformers/tempo/index';
import { InsertDynamics } from '../../../src/fitting/transformers/dynamics/index';
import { InsertRubato } from '../../../src/fitting/transformers/rubato/InsertRubato';
import {
  InsertTemporalSpread,
  InsertDynamicsGradient,
  StylizeOrnamentation,
} from '../../../src/fitting/transformers/ornamentation/index';

import {
  InsertArticulation,
  type ArticulationProperty,
} from '../../../src/fitting/transformers/articulation/InsertArticulation';
import {
  InsertMetricalAccentuation,
  MergeMetricalAccentuations,
} from '../../../src/fitting/transformers/accentuation/index';
import { at } from '../../support/at';
import { buildScore, COMMON_TIME, PPQ, type ScoreSpec } from './score';
import { type Truth, truthMpm } from './truth';

/**
 * The round trip, compared in performance space because many MPMs render the same performance:
 *
 *     score + truth MPM  --espressivo-->  performance P
 *     score + P          --chain------->  fitted MPM
 *     score + fitted MPM --espressivo-->  performance P'
 *     assert P' ~ P
 *
 * `expectedParameters` on a case adds an MPM-space check for cases built to be identifiable.
 */

export interface AspectError {
  mean: number;
  median: number;
  max: number;
}

export interface Errors {
  /** Note onset, in milliseconds. */
  onset: AspectError;
  /** Sounding duration, in milliseconds. */
  duration: AspectError;
  /** MIDI velocity, 0-127. */
  velocity: AspectError;
  /** How many notes were compared, and how many the refit failed to produce. */
  matched: number;
  missing: number;
}

export interface Bound {
  mean?: number;
  max?: number;
}

export interface Bounds {
  onset?: Bound;
  duration?: Bound;
  velocity?: Bound;
}

export interface Case {
  name: string;
  score: ScoreSpec;
  truth: Truth;
  /** The bound each aspect's error must stay under; `note` says what keeps a loose one loose. */
  bounds: Bounds;
  /**
   * Structural checks this case currently violates, by check name, asserted as an exact set. Only
   * with a `note` naming the issue.
   */
  knownViolations?: string[];
  note?: string;
}

/** An MPM that says nothing, for the baseline render below. */
export const EMPTY_MPM =
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0">' +
  '<performance name="empty" pulsesPerQuarter="720">' +
  '<global><header/><dated/></global></performance></mpm>';

export interface RoundTripResult {
  score: Alignment;
  scoreXml: string;
  truthXml: string;
  truthPerformance: PerformanceData;
  /** The MSM the chain was given: the score, carrying the truth's performance. */
  performed: Alignment;
  fitted: Mpm;
  fittedXml: string;
  refitPerformance: PerformanceData;
  errors: Errors;
  transformers: Transformer[];
  /** How far the truth performance departs from the score rendered under an empty MPM. */
  exercised: Errors;
}

export const roundTrip = (spec: Case): RoundTripResult => {
  const needsTicks = !!(spec.truth.articulation || spec.truth.rubato?.length);
  if (needsTicks && !spec.truth.tempo?.length) {
    // `TranslatePhysicalTimeToTicks` needs the fitted tempo map to convert milliseconds
    throw new Error(`case "${spec.name}": articulation and rubato need a tempo in the truth`);
  }

  const score = buildScore(spec.score);
  const scoreXml = score.serialize()!;
  const scoreNotes = score.allNotes.map((note) => ({ id: note['xml:id'], date: note.date }));

  const truthXml = truthMpm(spec.truth, scoreNotes);
  const truthPerformance = performMsmToData({ msm: scoreXml, mpm: truthXml });

  const performed = withPerformance(buildScore(spec.score), truthPerformance);

  const fitted = createMpm();
  const transformers = chainFor(spec, performed);
  for (const transformer of transformers) transformer.run(performed, fitted);

  const fittedXml = exportMPM(fitted);
  const refitPerformance = performMsmToData({ msm: scoreXml, mpm: fittedXml });
  const baseline = performMsmToData({ msm: scoreXml, mpm: EMPTY_MPM });

  return {
    score,
    scoreXml,
    truthXml,
    truthPerformance,
    performed,
    fitted,
    fittedXml,
    refitPerformance,
    errors: compare(truthPerformance, refitPerformance),
    exercised: compare(truthPerformance, baseline),
    transformers,
  };
};

/** Attach a rendered performance to a clean score, the way `asMSM` attaches an aligned one. */
const withPerformance = (score: Alignment, performance: PerformanceData): Alignment => {
  const byId = new Map<string, PerformedNote>();
  for (const part of performance.parts) {
    for (const note of part.notes) if (note.id) byId.set(note.id, note);
  }

  for (const note of score.allNotes) {
    const performed = byId.get(note['xml:id']);
    if (!performed) throw new Error(`no rendered note for ${note['xml:id']}`);
    note['milliseconds.date'] = performed.milliseconds.date;
    note['milliseconds.date.end'] = performed.milliseconds.end;
    note.velocity = performed.velocity;
  }

  return score;
};

/** The transformer chain a case runs, derived mechanically from its truth, never hand-picked. */
const chainFor = (spec: Case, msm: Alignment): Transformer[] => {
  const transformers: Transformer[] = [];
  const end = msm.lastDate();

  // Tempo is stated, not fitted: the truth's map is the substrate the other aspects are
  // measured over, and `TranslatePhysicalTimeToTicks` needs one.
  const tempo = spec.truth.tempo;
  if (tempo?.length) {
    tempo.forEach((span, index) =>
      transformers.push(
        new InsertTempo({
          scope: 'global',
          from: span.date,
          to: tempo[index + 1]?.date ?? end,
          bpm: span.bpm,
          ...(span['transition.to'] !== undefined && { transitionTo: span['transition.to'] }),
          ...(span.meanTempoAt !== undefined && { meanTempoAt: span.meanTempoAt }),
          beatLength: span.beatLength ?? 0.25,
        }),
      ),
    );
  }

  if (spec.truth.tempo?.length || spec.truth.rubato?.length || spec.truth.articulation) {
    transformers.push(new TranslatePhysicalTimeToTicks({ translatePhysicalModifiers: true }));
  }

  for (const frame of spec.truth.rubato ?? []) {
    // `InsertRubato` fits one frame per call, so a looping frame gets one call per repetition
    const repetitions = frame.loop
      ? Math.max(1, Math.ceil((end - frame.date) / frame.frameLength))
      : 1;
    for (let repetition = 0; repetition < repetitions; repetition++) {
      transformers.push(
        new InsertRubato({
          scope: 'global',
          date: frame.date + repetition * frame.frameLength,
          length: frame.frameLength,
        }),
      );
    }

    // One `<rubato>` per repetition renders the same performance as one looping frame
  }

  if (spec.truth.ornamentation) {
    transformers.push(...ornamentationCalls(spec));
  }

  if (spec.truth.dynamics?.length) {
    const windows = fittingWindows(
      spec.truth.dynamics.map((span) => span.date),
      end,
    );
    for (const window of windows) {
      transformers.push(
        new InsertDynamics({
          scope: 'global',
          from: window.from,
          to: window.to,
          guides: new Map(),
        }),
      );
    }
  }

  if (spec.truth.accentuation) {
    transformers.push(...accentuationCalls(spec, end));
  }

  if (spec.truth.articulation) {
    transformers.push(...articulationCalls(spec, msm));
  }

  return transformers.sort(compareTransformers);
};

/**
 * The ornamentation chain: the families the truth uses, then `StylizeOrnamentation`, which writes
 * the `<ornamentDef>` their references resolve to.
 */
const ornamentationCalls = (spec: Case): Transformer[] => {
  const ornamentation = spec.truth.ornamentation!;
  const calls: Transformer[] = [];

  if (ornamentation.defs.some((def) => def.dynamicsGradient)) {
    calls.push(
      new InsertDynamicsGradient({
        scope: 'global',
        crescendo: { from: -1, to: 0 },
        decrescendo: { from: 0, to: -1 },
        sortVelocities: false,
      }),
    );
  }

  if (ornamentation.defs.some((def) => def.temporalSpread)) {
    calls.push(
      new InsertTemporalSpread({
        scope: 'global',
        placement: 'estimate',
        durationThreshold: 35,
        noteOffShiftTolerance: 500,
      }),
    );
  }

  calls.push(
    new StylizeOrnamentation({
      tickTolerance: 10,
      gradientTolerance: 0.1,
      intensityTolerance: 0.3,
    }),
  );

  return calls;
};

/**
 * One `InsertMetricalAccentuation` per bar, each cell closing on the next bar's downbeat, then the
 * merge.
 */
const accentuationCalls = (spec: Case, end: number): Transformer[] => {
  const accentuation = spec.truth.accentuation!;
  const signature = spec.score.timeSignature ?? COMMON_TIME;
  const beatTicks = (4 * PPQ) / signature.denominator;
  const measureTicks = signature.numerator * beatTicks;

  const names: string[] = [];
  const calls: Transformer[] = [];
  for (let from = accentuation.date; from + measureTicks <= end; from += measureTicks) {
    const name = `fitted_accentuation_${from}`;
    names.push(name);
    calls.push(
      new InsertMetricalAccentuation({
        scope: 'global',
        name,
        from,
        to: from + measureTicks,
        beatLength: 1 / signature.denominator,
        scaleTolerance: 0.1,
      }),
    );
  }

  if (names.length > 1) {
    calls.push(
      new MergeMetricalAccentuations({
        scope: 'global',
        names,
        into: 'fitted_accentuation',
      }),
    );
  }

  return calls;
};

/**
 * One `InsertArticulation` per group of notes that shares an articulation, since one call
 * averages its notes into one `<articulationDef>`.
 */
const articulationCalls = (spec: Case, msm: Alignment): Transformer[] => {
  const articulation = spec.truth.articulation!;
  const aspects = new Set<ArticulationProperty>();
  for (const def of articulation.defs) {
    if (def.relativeDuration !== undefined) aspects.add('relativeDuration');
    if (def.relativeVelocity !== undefined) aspects.add('relativeVelocity');
  }

  const noteIds = msm.allNotes.map((note) => note['xml:id']);
  const pattern = articulation.pattern;

  if (!pattern?.length) {
    return [
      new InsertArticulation({
        scope: 'global',
        noteIDs: noteIds,
        aspects,
        name: 'fitted_articulation',
      }),
    ];
  }

  const groups = new Map<string, string[]>();
  noteIds.forEach((id, index) => {
    const name = at(pattern, index % pattern.length, 'articulation pattern entry');
    const group = groups.get(name) ?? [];
    group.push(id);
    groups.set(name, group);
  });

  return Array.from(groups.entries()).map(
    ([name, ids]) =>
      new InsertArticulation({
        scope: 'global',
        noteIDs: ids,
        aspects,
        name: `fitted_${name}`,
      }),
  );
};

/** Consecutive `[date, nextDate)` windows, dropping any the score does not reach. */
const fittingWindows = (dates: number[], end: number) => {
  const sorted = [...new Set(dates)].sort((a, b) => a - b);
  return sorted
    .map((from, index) => ({ from, to: sorted[index + 1] ?? end }))
    .filter((window) => window.from < window.to);
};

export const statistics = (values: number[]): AspectError => {
  if (values.length === 0) return { mean: 0, median: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  return {
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    median: at(sorted, Math.floor(sorted.length / 2), 'median'),
    max: at(sorted, sorted.length - 1, 'max'),
  };
};

const compare = (truth: PerformanceData, refit: PerformanceData): Errors => {
  const byId = new Map<string, PerformedNote>();
  for (const part of refit.parts) {
    for (const note of part.notes) if (note.id) byId.set(note.id, note);
  }

  const onsets: number[] = [];
  const durations: number[] = [];
  const velocities: number[] = [];
  let missing = 0;

  for (const part of truth.parts) {
    for (const note of part.notes) {
      const other = note.id ? byId.get(note.id) : undefined;
      if (!other) {
        missing++;
        continue;
      }
      onsets.push(Math.abs(other.milliseconds.date - note.milliseconds.date));
      durations.push(
        Math.abs(
          other.milliseconds.end -
            other.milliseconds.date -
            (note.milliseconds.end - note.milliseconds.date),
        ),
      );
      velocities.push(Math.abs(other.velocity - note.velocity));
    }
  }

  return {
    onset: statistics(onsets),
    duration: statistics(durations),
    velocity: statistics(velocities),
    matched: onsets.length,
    missing,
  };
};

export const notesOf = (performance: PerformanceData) =>
  performance.parts.flatMap((part) => part.notes);

/** A one-line error summary, so a failing case says what it measured rather than just failing. */
export const describe = (errors: Errors) =>
  `onset ${errors.onset.mean.toFixed(2)}/${errors.onset.max.toFixed(2)} ms · ` +
  `duration ${errors.duration.mean.toFixed(2)}/${errors.duration.max.toFixed(2)} ms · ` +
  `velocity ${errors.velocity.mean.toFixed(2)}/${errors.velocity.max.toFixed(2)} ` +
  `(mean/max over ${errors.matched} notes)`;
