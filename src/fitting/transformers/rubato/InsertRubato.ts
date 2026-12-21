import { insertInstruction, type Mpm, type Fields } from '../../instructions/index';
import { Alignment, type AlignedNote } from '../../alignment';
import {
  AbstractTransformer,
  generateId,
  idsOf,
  type ScopedTransformationOptions,
} from '../Transformer';
import { clamp } from '../../utils';
import { PULSES_PER_QUARTER } from '../../ppq';
import { determineIntensity } from '../ornamentation/index';
import { deriveResidual, type Residual } from '../../residual';
import { head, isNonEmpty, numberAt } from 'espressivo';
import { type Range, rangeAt } from '../range';

export { calculateRubatoOnDate } from './rubatoMath';

/**
 * Where a chord fell under the tempo, averaged over its notes, or `undefined` when the residual
 * cannot place one of them.
 */
const avarageTickDate = (notes: AlignedNote[], residual: Residual) => {
  let sum = 0;
  for (const note of notes) {
    const time = residual.of(note);
    if (time?.tickDate === undefined || time.tickDuration === undefined) return undefined;
    sum += time.tickDate;
  }
  return sum / notes.length;
};

export interface InsertRubatoOptions extends ScopedTransformationOptions {
  date: number;
  length: number;
}

/** Interpolates <rubato> elements. */
export class InsertRubato extends AbstractTransformer<InsertRubatoOptions> {
  readonly name = 'InsertRubato';

  // [knowledge] Must not require `TranslatePhysicalTimeToTicks`, which runs after this.
  requires = [];

  constructor(options?: InsertRubatoOptions) {
    super(
      options || {
        scope: 'global',
        date: 0,
        length: PULSES_PER_QUARTER,
      },
    );
  }

  range(): Range {
    return rangeAt(this.options.date, this.options.length);
  }

  /** The chords the frame is fitted to: from its date up to its end, and not the one at it. */
  override evidence(msm: Alignment): string[] {
    const { scope, date, length } = this.options;
    return idsOf(
      msm.in(scope).notes().filter((note) => note.date >= date && note.date < date + length),
    );
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    // [knowledge] Hold rubato out, so a second call over a looping frame reads the raw positions
    // rather than ones the first call compensated.
    const residual = deriveResidual(msm, mpm, { without: ['rubato'] });

    const frame = { date: this.options.date, length: this.options.length };
    const chords = [...msm.in(this.options.scope).chords().entries()].filter(
      ([date]) => date >= frame.date && date < frame.date + frame.length,
    );

    if (!isNonEmpty(chords)) return;

    const meanTickDates: number[] = [];
    for (const [, notes] of chords) {
      const mean = avarageTickDate(notes, residual);
      if (mean === undefined) {
        console.error(
          'InsertRubato: some note has no tick date or duration. Run a tempo interpolation first.',
        );
        return;
      }
      meanTickDates.push(mean);
    }

    // A chord on the frame's first date gives a late start; otherwise there is none.
    const [firstChordDate] = head(chords);
    const startDate =
      firstChordDate === this.options.date
        ? numberAt(meanTickDates, 0, 'the chord mean tick dates')
        : this.options.date;
    // 0 is the renderer's default @lateStart, so it is omitted.
    let lateStart: number | undefined = clamp((startDate - frame.date) / frame.length, 0, 0.9);
    if (lateStart === 0) lateStart = undefined;

    const endDate = this.options.date + this.options.length;

    const scaledDates = meanTickDates.map(
      (realDate) => (realDate - startDate) / (endDate - startDate),
    );

    if (!scaledDates.includes(0)) {
      scaledDates.unshift(0);
    }
    if (!scaledDates.includes(1)) {
      scaledDates.push(1);
    }

    const intensity = determineIntensity(scaledDates);

    const rubato: Fields<'rubato'> = {
      id: generateId('rubato', frame.date, mpm),
      date: frame.date,
      frameLength: frame.length,
      intensity,
      loop: false,
      lateStart,
    };

    insertInstruction(mpm, 'rubato', this.options.scope, rubato);
  }
}
