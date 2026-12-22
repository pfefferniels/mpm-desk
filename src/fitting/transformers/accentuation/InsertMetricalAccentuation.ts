import {
  type DefOf,
  ensureDefaultStyle,
  getDefinitions,
  getInstructions,
  insertDefinition,
  insertInstruction,
  type Mpm,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import { deriveResidual, type Residual } from '../../residual';
import { generateId, idsOf, transformer, type ScopedTransformationOptions } from '../Transformer';
import { PULSES_PER_WHOLE } from '../../ppq';
import { filterMap } from 'espressivo';
import { type Range } from '../range';

export interface InsertMetricalAccentuationOptions extends ScopedTransformationOptions {
  name: string;
  from: number;
  to: number;
  beatLength: number;
  neutralEnd?: boolean;
  scaleTolerance: number;
}

interface Velocity {
  beat: number;
  avgVelocityChange: number;
}

/** One fitted accentuation, before it is an `<accentuation>` child of anything. */
interface FittedAccentuation {
  id?: string;
  beat: number;
  value: number;
  transitionFrom: number;
  transitionTo: number;
}

/**
 * Fits an accentuation pattern to the cell from `from` to `to`, sampled every `beatLength`, and
 * loops it over the cells after it while they keep its beat structure and their scale stays within
 * `scaleTolerance` of the cell's. Fits what the dynamics leave unexplained.
 */
export const InsertMetricalAccentuation = transformer({
  name: 'InsertMetricalAccentuation',
  requires: ['InsertDynamics'],

  range: ({ from, to }: InsertMetricalAccentuationOptions): Range => ({ from, to }),

  /** The chords on the beats the cell is sampled at, which are all the pattern is fitted to. */
  evidence: (options: InsertMetricalAccentuationOptions, msm: Alignment): string[] => {
    const score = msm.in(options.scope);
    return idsOf(beatDates(options).flatMap((date) => score.notesAtDate(date)));
  },

  run(options: InsertMetricalAccentuationOptions, msm: Alignment, mpm: Mpm): void {
    const { scope } = options;
    if (
      !getDefinitions(mpm, 'accentuationPatternDef', scope).find((def) => def.name === 'neutral')
    ) {
      insertDefinition(
        mpm,
        'accentuationPatternDef',
        buildDef('neutral', 0.25, [{ beat: 1, value: 0, transitionFrom: 0, transitionTo: 0 }]),
        scope,
      );
    }

    const cell = {
      start: options.from,
      end: options.to,
      name: options.name,
      neutralEnd: options.neutralEnd,
    };

    const nextCell = getInstructions(mpm, 'accentuationPattern', scope).find(
      (c) => c.date > options.from,
    );

    // What the dynamics curve leaves unexplained, accentuation held out since this fits it.
    const residual = deriveResidual(msm, mpm, { without: ['accentuationPattern'] });

    const velocities = extractVelocities(options, msm, residual);

    // [knowledge] Judge each repeat against the prototype's scale, not the running mean, which
    // drifts with the data.
    const prototypeScale = calculateScale(velocities);
    const accentuations = calculateAccentuations(options.name, velocities, options.neutralEnd);

    if (accentuations.length === 0 || prototypeScale === 0) return;

    // The reported @scale: the mean over every cell covered, the prototype included.
    let scale = prototypeScale;
    let cellsInMean = 1;

    // [knowledge] Track where the accepted run ends here: `currentCell` differs between the two
    // loop exits, and reading it put the neutral over an accepted repeat (issue #43).
    let acceptedThrough = cell.end;

    // Repeat the cell until the data no longer fits it or the next cell begins.
    const currentCell = { ...cell };
    while (currentCell.end < (nextCell?.date || msm.end)) {
      const cellLength = currentCell.end - currentCell.start;
      currentCell.start += cellLength;
      currentCell.end += cellLength;

      const currentVelocities = extractVelocities(
        { ...options, from: currentCell.start, to: currentCell.end },
        msm,
        residual,
      );
      const currentScale = calculateScale(currentVelocities);
      if (currentScale === 0) break;

      const currentAccentuations = calculateAccentuations(
        options.name,
        currentVelocities,
        options.neutralEnd,
      );

      const hasSameBeatStructure = currentAccentuations.every((a) => {
        // A beat the prototype lacks does not stop the run.
        const corresp = accentuations.find((other) => other.beat === a.beat);
        if (!corresp) return true;

        return Math.round(a.value) === Math.round(corresp.value);
      });

      const scaleWithinRange = Math.abs(currentScale - prototypeScale) <= options.scaleTolerance;

      if (!hasSameBeatStructure || !scaleWithinRange) {
        break;
      }

      scale = (scale * cellsInMean + currentScale) / (cellsInMean + 1);
      cellsInMean++;
      acceptedThrough = currentCell.end;
    }

    const accentuationPatternDef = buildDef(
      options.name,
      ((cell.end - cell.start) / PULSES_PER_WHOLE) *
        (msm.timeSignatureAt(cell.start)?.denominator || 4),
      accentuations,
    );

    insertDefinition(mpm, 'accentuationPatternDef', accentuationPatternDef, scope);

    const loop = acceptedThrough > cell.end;
    insertInstruction(mpm, 'accentuationPattern', scope, {
      accentuationPatternDefName: accentuationPatternDef.name,
      id: generateId('accentuationPattern', cell.start, mpm),
      date: cell.start,
      scale,
      loop: loop || undefined,
      // [knowledge] Always state it: MPM defaults to true, which re-aligns the pattern at every
      // barline, while a fitted cell cycles on `@length` (issue #47).
      stickToMeasures: false,
    });

    if (loop) {
      insertInstruction(mpm, 'accentuationPattern', scope, {
        accentuationPatternDefName: 'neutral',
        date: acceptedThrough,
        id: generateId('accentuationPattern', acceptedThrough, mpm),
        scale: 0,
        loop: undefined,
        stickToMeasures: false,
      });
    }

    ensureDefaultStyle(mpm, 'accentuationPattern', scope);
  },
});

/**
 * The dates a cell is sampled at: one per `beatLength`, from its start up to and including its
 * end. None for a cell of no beat or of no length, which is no cycle to count in.
 */
function beatDates({
  from: start,
  to: end,
  beatLength,
}: InsertMetricalAccentuationOptions): number[] {
  const dates: number[] = [];
  if (beatLength <= 0 || end - start <= 0) return dates;
  // [knowledge] Count beats as integers, each rounded to a tick: an accumulated triplet position
  // drifts, and `notesAtDate` compares dates with `===`.
  for (let index = 0; ; index++) {
    const date = start + Math.round(index * beatLength * PULSES_PER_WHOLE);
    if (date > end) break;
    dates.push(date);
  }
  return dates;
}

/** The mean residual velocity of the chord on each sampled beat that has one, by beat number. */
function extractVelocities(
  options: InsertMetricalAccentuationOptions,
  msm: Alignment,
  residual: Residual,
): Velocity[] {
  const velocities: Velocity[] = [];
  const dates = beatDates(options);
  if (dates.length === 0) return velocities;
  const { from: start, to: end } = options;

  // [knowledge] No signature means 4/4, as `Alignment.build()` publishes and espressivo renders.
  const signature = msm.timeSignatureAt(start);
  const beatTicks = PULSES_PER_WHOLE / (signature?.denominator || 4);
  const patternTicks = end - start;

  for (const date of dates) {
    const velocityChanges = filterMap(
      msm.in(options.scope).notesAtDate(date),
      (note) => residual.of(note)?.velocity ?? null,
    );
    if (velocityChanges.length === 0) continue;

    const avgVelocityChange =
      velocityChanges.reduce((acc, change) => acc + change, 0) / velocityChanges.length;

    // [knowledge] Number beats exactly as espressivo does, from the time signature's date, not
    // the cell's: `accentuationAt` matches beats with `===` (issue #42), and the phase is the
    // signature's (issue #47).
    velocities.push({
      beat: 1 + ((date - (signature?.date ?? 0)) % patternTicks) / beatTicks,
      avgVelocityChange,
    });
  }
  return velocities;
}

const calculateScale = (velocities: Velocity[]): number =>
  Math.max(...velocities.map((v) => Math.abs(v.avgVelocityChange)));

/**
 * The samples as one cycle of the pattern named `name`: an accentuation per beat, ascending by
 * beat as espressivo's `accentuationAt` requires, each ramping to the next. The last ramps to the
 * closing sample, taken at the cell's end, or to the cycle's first beat where the cell wraps.
 */
function calculateAccentuations(
  name: string,
  velocities: Velocity[],
  neutralEnd?: boolean,
): FittedAccentuation[] {
  const scale = calculateScale(velocities);
  if (scale === 0) return [];

  const cycle = velocities.slice(0, -1).sort((a, b) => a.beat - b.beat);
  const closing = velocities[velocities.length - 1];
  const first = cycle[0];
  if (first === undefined || closing === undefined) return [];

  const wrap = closing.beat === first.beat ? closing : first;

  return cycle.map((sample, index) => {
    const last = index === cycle.length - 1;
    const next = cycle[index + 1] ?? wrap;
    const scaled = sample.avgVelocityChange / scale;
    return {
      // [knowledge] Deterministic, not a uuid, so a chain writes the same document (issue #48).
      id: `accentuation_${name}_${String(index)}`,
      beat: sample.beat,
      value: scaled,
      transitionFrom: scaled,
      transitionTo: last && neutralEnd ? 0 : next.avgVelocityChange / scale,
    };
  });
}

/** An `accentuationPatternDef` carrying these accentuations. */
const buildDef = (
  name: string,
  length: number,
  accentuations: readonly FittedAccentuation[],
): DefOf<'accentuationPatternDef'> => ({ name, length, accentuations });
