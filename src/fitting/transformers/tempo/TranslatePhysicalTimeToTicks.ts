import {
  FrameDomain,
  getInstructions,
  type Instruction,
  type Mpm,
  ornamentFitOf,
  type Scope,
  scopesOf,
  setOrnamentFit,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';
import { type RubatoWarp, rubatoWarpOf } from '../rubato/rubatoMath';
import { dateAtMilliseconds, millisecondsAt } from './tempoCalculations';
import {
  dateAtRenderedMs,
  placeTempos,
  type PlacedTempo,
  renderedMsAt,
  segmentTiming,
} from './placedTempos';

export interface TranslatePhysicalTimeToTicksOptions extends TransformationOptions {
  /**
   * Whether physical modifiers already in the MPM (e.g. from an earlier ornamentation or
   * asynchrony fit) are translated into symbolic ones too.
   */
  translatePhysicalModifiers: boolean;

  /**
   * Whether the alignment's pedal instructions are translated to tick time as well.
   * @todo not yet implemented
   */
  translatePedalling?: boolean;
}

/** A frame in ticks, from the ornament's date. */
interface TickFrame {
  start: number;
  length: number;
}

/**
 * Whether the renderer plays this ornament by writing notes of its own (a pool of `<note>`s, a
 * `@repetitions`, or grouping in `@note.order`), rather than by moving the score's notes.
 * Mirrors espressivo's unexported `generatesNotes`.
 */
const generatesNotes = ({ notes, repetitions, noteOrder }: Instruction<'ornament'>): boolean =>
  notes !== undefined ||
  repetitions !== undefined ||
  (typeof noteOrder === 'string' && /[[\]|]/.test(noteOrder));

/**
 * The part a figure's principal is in, as a scope, or nothing where the score has no such note,
 * struck or tied into a grace note.
 */
const partOf = (msm: Alignment, noteid: string | undefined): Scope | undefined => {
  if (noteid === undefined) return undefined;
  const id = noteid.replace(/^#/, '');
  const principal =
    msm.allNotes.find((note) => note['xml:id'] === id) ??
    msm.tiedPrincipals.find((note) => note['xml:id'] === id);
  return principal === undefined ? undefined : principal.part - 1;
};

/**
 * The frame of an ornament over notes the score already has (an arpeggio), in ticks, or nothing
 * where it cannot be played in ticks.
 *
 * The whole frame is measured under the one `<tempo>` that times the chord's date
 * ({@link segmentTiming}), counted from where the rubato puts the date, as the renderer plays it.
 * A frame reaching before the start of a transition the chord lies inside stays in milliseconds:
 * the renderer cannot evaluate the transition there.
 */
const chordFrame = (
  segments: PlacedTempo[],
  warp: RubatoWarp,
  date: number,
  frameStart: number,
  frameLength: number,
): TickFrame | undefined => {
  const segment = segmentTiming(segments, date);
  if (!segment) return undefined;

  const sounding = warp.performed(date);
  const at = millisecondsAt(sounding, segment.resolved);
  const start = dateAtMilliseconds(at + frameStart, segment.resolved);
  const end = dateAtMilliseconds(at + frameStart + frameLength, segment.resolved);
  // [knowledge] `dateAtMilliseconds` can answer NaN; never write a NaN frame (issue #26).
  if (!Number.isFinite(start) || !Number.isFinite(end)) return undefined;

  if (
    segment.resolved.kind !== 'constant' &&
    date > segment.tempo.date &&
    start < segment.tempo.date
  ) {
    return undefined;
  }

  return { start: start - sounding, length: end - start };
};

/**
 * The frame of an ornament that writes its own notes (a grace figure), in ticks, measured along
 * the tempo map as a whole from where the rubato puts the figure's date.
 *
 * In the global map the renderer writes the notes before the rubato runs, so each is warped on
 * its own and the frame names the dates the warp takes to the ticks wanted
 * ({@link RubatoWarp.written}). In a part's map they move with the principal, so the frame counts
 * from where it sounds. Both ends are exact; inner notes may fall slightly off their spacing.
 *
 * @param singly whether each note is warped on its own, which is the global map's case
 */
const figureFrame = (
  segments: PlacedTempo[],
  warp: RubatoWarp,
  singly: boolean,
  date: number,
  frameStart: number,
  frameLength: number,
): TickFrame | undefined => {
  const sounding = warp.performed(date);
  const at = renderedMsAt(segments, sounding);
  if (at === undefined) return undefined;

  const start = dateAtRenderedMs(segments, at + frameStart);
  const end = dateAtRenderedMs(segments, at + frameStart + frameLength);
  if (start === undefined || end === undefined) return undefined;

  if (!singly) return { start: start - sounding, length: end - start };

  const first = warp.written(start);
  const last = warp.written(end);
  if (!Number.isFinite(first) || !Number.isFinite(last)) return undefined;
  return { start: first - date, length: last - first };
};

/**
 * Converts the `<ornament>` frames fitted in milliseconds into ticks, as the renderer will play
 * them: measured on the tempo map's own timeline (`PlacedTempo.renderedStartMs`), not the one
 * anchored on the recording, and allowing for the rubato. Writes nothing onto the notes.
 */
export class TranslatePhysicalTimeToTicks extends AbstractTransformer<TranslatePhysicalTimeToTicksOptions> {
  // [knowledge] Keep the name, though wider than the work: saved work files and `requires` name it.
  readonly name = 'TranslatePhysicalTimeToTicks';
  requires = [];

  constructor(options?: TranslatePhysicalTimeToTicksOptions) {
    super(
      options || {
        translatePhysicalModifiers: true,
      },
    );
  }

  range(): undefined {
    return undefined;
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    if (this.options.translatePhysicalModifiers) this.translatePhysicalMPMModifiers(mpm, msm);
  }

  /**
   * Translates the physical attributes in the MPM into tick values.
   * @todo Currently, only ornaments are taken into account.
   */
  translatePhysicalMPMModifiers(mpm: Mpm, msm: Alignment): void {
    for (const scope of scopesOf(mpm)) {
      // [knowledge] Settle what to translate before placing tempos: this runs in every chain, and
      // placing the tempo map is the expensive half.
      const pending = getInstructions(mpm, 'ornament', scope).flatMap((ornament) => {
        // The frame lives on the ornament's provisional def, not on the `<ornament>`.
        const fit = ornamentFitOf(mpm, ornament);

        if (fit.frameDomain === FrameDomain.Ticks) return [];

        // [knowledge] Skip an ornament with no frame (a gradient only): translating the absence
        // writes a NaN frame.
        if (fit.frameStart === undefined || fit.frameLength === undefined) return [];

        return [{ ornament, frameStart: fit.frameStart, frameLength: fit.frameLength }];
      });

      if (pending.length === 0) continue;

      const segments = placeTempos(msm, mpm, scope);
      const begins = segments[0]?.tempo.date;

      for (const { ornament, frameStart, frameLength } of pending) {
        // Before the tempo map begins the renderer uses MPM's default tempo, so the frame stays
        // in milliseconds.
        if (begins === undefined || ornament.date < begins) continue;

        // A figure's notes are warped by its principal's part's rubato; a chord's by the scope's.
        const frame = generatesNotes(ornament)
          ? figureFrame(
              segments,
              rubatoWarpOf(mpm, partOf(msm, ornament.noteid) ?? scope),
              scope === 'global',
              ornament.date,
              frameStart,
              frameLength,
            )
          : chordFrame(segments, rubatoWarpOf(mpm, scope), ornament.date, frameStart, frameLength);

        // Leave the ornament in milliseconds, which still performs, rather than write a bad frame.
        if (frame === undefined) continue;

        setOrnamentFit(mpm, ornament, {
          frameStart: frame.start,
          frameLength: frame.length,
          frameDomain: FrameDomain.Ticks,
        });
      }
    }
  }
}
