import {
  getInstructions,
  insertInstruction,
  type Instruction,
  type Mpm,
  removeInstruction,
  updateInstruction,
} from '../../instructions/index';
import {
  AbstractTransformer,
  generateId,
  type ScopedTransformationOptions,
} from '../Transformer';
import { InsertRubato } from './InsertRubato';
import { Alignment } from '../../alignment';

export interface CombineAdjacentRubatoOptions extends ScopedTransformationOptions {
  /** How far two adjacent rubatos' `@intensity` may differ and still merge. */
  intensityTolerance: number;

  /** How far their `@lateStart` and `@earlyEnd` may differ and still merge. */
  compressionTolerance: number;
}

/**
 * Merges each run of adjacent rubatos with similar intensity and compression into one looping
 * `<rubato>` with their mean @intensity, @lateStart and @earlyEnd, closed by a neutral `<rubato>`
 * where the run stops.
 */
export class CombineAdjacentRubatos extends AbstractTransformer<CombineAdjacentRubatoOptions> {
  readonly name = 'CombineAdjacentRubatos';
  requires = [InsertRubato];

  constructor(options?: CombineAdjacentRubatoOptions) {
    super(
      options || {
        intensityTolerance: 0.2,
        compressionTolerance: 0.1,
        scope: 'global',
      },
    );
  }

  range(): undefined {
    return undefined;
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    const rubatos = getInstructions(mpm, 'rubato', this.options.scope);
    if (rubatos.length <= 1) return;

    const lastDate = msm.lastDate();

    let next: Instruction<'rubato'> | undefined = rubatos[0];
    while (next) {
      let ref: Instruction<'rubato'> = next;

      // [knowledge] May be absent (inherited from a `rubatoDef`); the NaN that follows makes the
      // frame merge with nothing.
      const frameLength = ref.frameLength as number;

      // [knowledge] Always advance the walk past where the run stopped (`undefined`: the end of the
      // piece), or a frame starting at or after the last note spins forever.
      let stoppedAt: number | undefined = undefined;

      for (let date = ref.date + frameLength; date < lastDate; date += frameLength) {
        const current = rubatos.find((r) => r.date === date);

        // An absent @intensity is the renderer's default 1.0, the identity, which merges with
        // nothing.
        const refIntensity = ref.intensity ?? 1;
        const currentIntensity = current?.intensity ?? 1;

        if (
          current &&
          ((refIntensity < 1 && currentIntensity < 1) ||
            (refIntensity > 1 && currentIntensity > 1)) &&
          Math.abs(currentIntensity - refIntensity) < this.options.intensityTolerance &&
          Math.abs((current.lateStart || 0) - (ref.lateStart || 0)) <
            this.options.compressionTolerance &&
          Math.abs((current.earlyEnd || 1) - (ref.earlyEnd || 1)) <
            this.options.compressionTolerance
        ) {
          const count = (date - ref.date) / frameLength;

          // [knowledge] Keep the updated instruction: the next fold averages what the document
          // now holds.
          ref = updateInstruction(mpm, ref, {
            loop: true,
            intensity: (refIntensity * count + currentIntensity) / (count + 1),
            lateStart: ((ref.lateStart || 0) * count + (current.lateStart || 0)) / (count + 1),
            earlyEnd: ((ref.earlyEnd || 1) * count + (current.earlyEnd || 1)) / (count + 1),
          });

          removeInstruction(mpm, current);
          rubatos.splice(rubatos.indexOf(current), 1);
        } else {
          stoppedAt = date;
          break;
        }
      }

      if (stoppedAt === undefined) {
        break;
      }

      // [knowledge] Ask the document, not `rubatos`, whether a `<rubato>` already stands at
      // `stoppedAt`: `insertInstruction` appends, and an earlier pass may have written a closer.
      const alreadyStopped = getInstructions(mpm, 'rubato', this.options.scope).some(
        ({ date }) => date === stoppedAt,
      );

      if (ref.loop && !alreadyStopped) {
        insertInstruction(mpm, 'rubato', this.options.scope, {
          date: stoppedAt,
          frameLength,
          id: generateId('rubato', stoppedAt, mpm),
        });
      }

      next = rubatos.find((r) => r.date > stoppedAt);
    }
  }
}
