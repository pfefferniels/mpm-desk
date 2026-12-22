/** The rubato warp, and how to take it back off a recorded position. */
import {
  dateBeforeRubato,
  resolveRubato,
  rubatoAt,
  type Rubato as ResolvedRubato,
} from 'espressivo';
import {
  instructionsEffectiveAtDate,
  mapOf,
  type Mpm,
  type Fields,
  type Scope,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import type { TickTimes } from '../tempo/tickTimes';

/**
 * What this module needs a `<rubato>` to say: where its first frame begins, and the five
 * parameters the warp is built from.
 */
export type RubatoFrame = Pick<
  Fields<'rubato'>,
  'date' | 'frameLength' | 'intensity' | 'lateStart' | 'earlyEnd' | 'loop'
>;

/**
 * `@frameLength` as the arithmetic below needs it. An absent one stays `undefined`, so every
 * figure derived from it is NaN; {@link resolve} is where absence is answered.
 */
const frameLengthOf = (rubato: RubatoFrame) => rubato.frameLength as number;

/**
 * One `<rubato>` record with its parameters defaulted and clamped the way the renderer does it,
 * or `null` where `@frameLength` is absent.
 */
const resolve = (rubato: RubatoFrame): ResolvedRubato | null => {
  if (rubato.frameLength === undefined) return null;

  // [knowledge] Leave defaulting and clamping to `resolveRubato`: a hand-written version drifts
  // from meico on ordinary documents.
  return resolveRubato(
    { startDate: rubato.date, endDate: rubato.date + rubato.frameLength },
    {
      frameLength: rubato.frameLength,
      intensity: rubato.intensity,
      lateStart: rubato.lateStart,
      earlyEnd: rubato.earlyEnd,
      loop: rubato.loop,
    },
    // No `<rubatoDef>` is modelled: every parameter is on the instruction.
    null,
  );
};

/**
 * Where a symbolic date lands once the rubato has warped its frame. An unresolvable rubato leaves
 * the date where it was.
 */
export const calculateRubatoOnDate = (date: number, rubato: RubatoFrame): number => {
  const rd = resolve(rubato);
  if (rd === null) return date;
  return rubatoAt(rd, date);
};

/**
 * The frame-local position that the rubato warped to `local`, taking the warp back off it. A
 * position outside the warped window `[lateStart, earlyEnd)` clamps to the end it fell past; a
 * NaN position stays NaN.
 */
const unwarpLocal = (rd: ResolvedRubato, local: number): number => {
  const unwarped = dateBeforeRubato(rd, rd.startDate + local);
  if (!Number.isNaN(unwarped)) return unwarped - rd.startDate;
  if (Number.isNaN(local)) return NaN;
  return local < rd.lateStart * rd.frameLength ? 0 : rd.frameLength;
};

/** The rubato of a document as one scope performs it: a warp of the tick grid, read both ways. */
export interface RubatoWarp {
  /** Where the rubato puts a note written on `date`. A date no rubato covers stays put. */
  performed(date: number): number;

  /**
   * The date a note has to be written on for the rubato to put it at `performed`. A position in a
   * frame's empty edge (`lateStart`, `earlyEnd`) answers the end of the frame it fell past.
   */
  written(performed: number): number;
}

/**
 * The warp {@link scope} performs: a part's own `<rubatoMap>` where it has one, else the global
 * one, as the renderer does.
 */
export const rubatoWarpOf = (mpm: Mpm, scope: Scope): RubatoWarp => {
  const performing = scope !== 'global' && mapOf(mpm, 'rubato', scope) === null ? 'global' : scope;
  const covering = (date: number) =>
    instructionsEffectiveAtDate(mpm, date, 'rubato', performing)[0];

  return {
    performed: (date) => {
      const rubato = covering(date);
      return rubato ? calculateRubatoOnDate(date, rubato) : date;
    },
    written: (performed) => {
      const rubato = covering(performed);
      const resolved = rubato && resolve(rubato);
      if (!resolved) return performed;
      const local = (performed - resolved.startDate) % resolved.frameLength;
      return performed - local + unwarpLocal(resolved, local);
    },
  };
};

/**
 * Takes the rubato warp back off the derived tick date and duration of every note it covers.
 *
 * @todo remove the distortion from pedals as well.
 */
export const removeRubatoDistortion = (
  msm: Alignment,
  mpm: Mpm,
  scope: Scope,
  times: TickTimes,
): void => {
  const affectedNotes =
    scope === 'global' ? msm.allNotes : msm.allNotes.filter((n) => n.part - 1 === scope);

  for (const note of affectedNotes) {
    const time = times.notes.get(note['xml:id']);
    if (!time?.tickDuration) continue;

    const onsetRubato = instructionsEffectiveAtDate(mpm, note.date, 'rubato', scope)[0];
    if (!onsetRubato) continue;

    const onsetInTicks = calculateRubatoOnDate(note.date, onsetRubato);

    const onsetDiff = onsetInTicks - note.date;
    if (time.tickDate) {
      time.tickDate -= onsetDiff;
    }
    time.tickDuration -= onsetDiff;

    // [knowledge] Symbolic terms only (`duration`, not `tickDuration`): the rubato frames are
    // addressed on the score grid (issue #40).
    const offset = note.date + note.duration;

    const rubatos = instructionsEffectiveAtDate(mpm, offset, 'rubato', scope);
    const effectiveRubato = rubatos[0];
    if (!effectiveRubato) continue;

    const rubatoStart = offset - ((offset - effectiveRubato.date) % frameLengthOf(effectiveRubato));
    const remainder = offset - rubatoStart;
    time.tickDuration -= remainder;

    const resolved = resolve(effectiveRubato);
    if (resolved === null) continue;
    time.tickDuration += unwarpLocal(resolved, remainder);
  }
};
