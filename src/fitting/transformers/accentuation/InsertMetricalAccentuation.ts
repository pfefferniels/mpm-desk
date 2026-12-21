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
import {
  AbstractTransformer,
  generateId,
  idsOf,
  type ScopedTransformationOptions,
} from '../Transformer';
import { InsertDynamics } from '../dynamics/index';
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

export class InsertMetricalAccentuation extends AbstractTransformer<InsertMetricalAccentuationOptions> {
  readonly name = 'InsertMetricalAccentuation';
  requires = [InsertDynamics];

  constructor(options?: InsertMetricalAccentuationOptions) {
    super(
      options || {
        scope: 'global',
        name: 'my-accentuation',
        from: 0,
        to: 0,
        beatLength: 0.25,
        neutralEnd: false,
        scaleTolerance: 0,
      },
    );
  }

  /**
   * The dates a cell is sampled at: one per `beatLength`, from its start up to and including its
   * end. None for a cell of no beat or of no length, which is no cycle to count in.
   */
  private beatDates({ from: start, to: end, beatLength }: InsertMetricalAccentuationOptions): number[] {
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

  /** The chords on the beats the cell is sampled at, which are all the pattern is fitted to. */
  override evidence(msm: Alignment): string[] {
    const score = msm.in(this.options.scope);
    return idsOf(this.beatDates(this.options).flatMap((date) => score.notesAtDate(date)));
  }

  private extractVelocities(
    options: InsertMetricalAccentuationOptions,
    msm: Alignment,
    residual: Residual,
  ): Velocity[] {
    const velocities: Velocity[] = [];
    const dates = this.beatDates(options);
    if (dates.length === 0) return velocities;
    const { from: start, to: end } = options;

    // [knowledge] No signature means 4/4, as `Alignment.build()` publishes and espressivo renders.
    const signature = msm.timeSignatureAt(start);
    const beatTicks = PULSES_PER_WHOLE / (signature?.denominator || 4);
    const patternTicks = end - start;

    for (const date of dates) {
      const velocityChanges = filterMap(
        msm.in(this.options.scope).notesAtDate(date),
        (note) => residual.of(note)?.velocity ?? null,
      );
      if (velocityChanges.length === 0) continue;

      const avgVelocityChange =
        velocityChanges.reduce((acc, change) => acc + change, 0) / velocityChanges.length;

      // [knowledge] Number beats exactly as espressivo does, from the time signature's date, not
      // the cell's: `accentuationAt` matches beats with `===` (issue #42), and the phase is the
      // signature's (issue #47).
      velocities.push({
        beat: 1 + (((date - (signature?.date ?? 0)) % patternTicks) / beatTicks),
        avgVelocityChange,
      });
    }
    return velocities;
  }

  private calculateScale(velocities: Velocity[]) {
    return Math.max(...velocities.map((v) => Math.abs(v.avgVelocityChange)));
  }

  /**
   * The samples as one cycle of the pattern: an accentuation per beat, ascending by beat as
   * espressivo's `accentuationAt` requires, each ramping to the next. The last ramps to the
   * closing sample, taken at the cell's end, or to the cycle's first beat where the cell wraps.
   */
  private calculateAccentuations(
    velocities: Velocity[],
    neutralEnd?: boolean,
  ): FittedAccentuation[] {
    const scale = this.calculateScale(velocities);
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
        id: `accentuation_${this.options.name}_${String(index)}`,
        beat: sample.beat,
        value: scaled,
        transitionFrom: scaled,
        transitionTo: last && neutralEnd ? 0 : next.avgVelocityChange / scale,
      };
    });
  }

  /** An `accentuationPatternDef` carrying these accentuations. */
  private buildDef(
    name: string,
    length: number,
    accentuations: readonly FittedAccentuation[],
  ): DefOf<'accentuationPatternDef'> {
    return { name, length, accentuations };
  }

  range(): Range {
    return { from: this.options.from, to: this.options.to };
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    if (
      !getDefinitions(mpm, 'accentuationPatternDef', this.options.scope).find(
        (def) => def.name === 'neutral',
      )
    ) {
      insertDefinition(
        mpm,
        'accentuationPatternDef',
        this.buildDef('neutral', 0.25, [{ beat: 1, value: 0, transitionFrom: 0, transitionTo: 0 }]),
        this.options.scope,
      );
    }

    const cell = {
      start: this.options.from,
      end: this.options.to,
      name: this.options.name,
      neutralEnd: this.options.neutralEnd,
    };

    const nextCell = getInstructions(mpm, 'accentuationPattern', this.options.scope).find(
      (c) => c.date > this.options.from,
    );

    // What the dynamics curve leaves unexplained, accentuation held out since this fits it.
    const residual = deriveResidual(msm, mpm, { without: ['accentuationPattern'] });

    const velocities = this.extractVelocities(this.options, msm, residual);

    // [knowledge] Judge each repeat against the prototype's scale, not the running mean, which
    // drifts with the data.
    const prototypeScale = this.calculateScale(velocities);
    const accentuations = this.calculateAccentuations(velocities, this.options.neutralEnd);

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

      const currentVelocities = this.extractVelocities(
        {
          ...this.options,
          from: currentCell.start,
          to: currentCell.end,
          beatLength: this.options.beatLength,
        },
        msm,
        residual,
      );
      const currentScale = this.calculateScale(currentVelocities);
      if (currentScale === 0) break;

      const currentAccentuations = this.calculateAccentuations(
        currentVelocities,
        this.options.neutralEnd,
      );

      const hasSameBeatStructure = currentAccentuations.every((a) => {
        // A beat the prototype lacks does not stop the run.
        const corresp = accentuations.find((other) => other.beat === a.beat);
        if (!corresp) return true;

        return Math.round(a.value) === Math.round(corresp.value);
      });

      const scaleWithinRange =
        Math.abs(currentScale - prototypeScale) <= this.options.scaleTolerance;

      if (!hasSameBeatStructure || !scaleWithinRange) {
        break;
      }

      scale = (scale * cellsInMean + currentScale) / (cellsInMean + 1);
      cellsInMean++;
      acceptedThrough = currentCell.end;
    }

    const accentuationPatternDef = this.buildDef(
      this.options.name,
      ((cell.end - cell.start) / PULSES_PER_WHOLE) *
        (msm.timeSignatureAt(cell.start)?.denominator || 4),
      accentuations,
    );

    insertDefinition(mpm, 'accentuationPatternDef', accentuationPatternDef, this.options.scope);

    const loop = acceptedThrough > cell.end;
    insertInstruction(mpm, 'accentuationPattern', this.options.scope, {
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
      insertInstruction(mpm, 'accentuationPattern', this.options.scope, {
        accentuationPatternDefName: 'neutral',
        date: acceptedThrough,
        id: generateId('accentuationPattern', acceptedThrough, mpm),
        scale: 0,
        loop: undefined,
        stickToMeasures: false,
      });
    }

    ensureDefaultStyle(mpm, 'accentuationPattern', this.options.scope);
  }
}
