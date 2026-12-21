import {
  type DefOf,
  ensureDefaultStyle,
  insertDefinition,
  insertInstruction,
  type Mpm,
} from '../../instructions/index';
import { Alignment, type AlignedNote } from '../../alignment';
import {
  AbstractTransformer,
  generateId,
  idsOf,
  type ScopedTransformationOptions,
} from '../Transformer';
import { v4 } from 'uuid';
import { TranslatePhysicalTimeToTicks } from '../tempo/index';
import { deriveResidual, type NoteResidual } from '../../residual';
import { type Range, rangeOfNotes } from '../range';

export type ArticulationProperty =
  'relativeDuration' | 'relativeVelocity' | 'absoluteDuration' | 'absoluteDurationChange';

/** The subset of an `<articulationDef>` this transformer ever states: the four it measures. */
export type ArticulationModifiers = Partial<Record<ArticulationProperty, number>>;

const ARTICULATION_PROPERTIES: ReadonlySet<string> = new Set<ArticulationProperty>([
  'relativeDuration',
  'relativeVelocity',
  'absoluteDuration',
  'absoluteDurationChange',
]);

const isArticulationProperty = (key: string): key is ArticulationProperty =>
  ARTICULATION_PROPERTIES.has(key);

/**
 * A fresh `<articulationDef>` of this name, stating exactly the modifiers it is given. A modifier
 * left out, or given as `undefined`, stays unstated rather than written at its neutral value.
 */
export const makeArticulationDef = (
  name: string,
  modifiers: ArticulationModifiers,
): DefOf<'articulationDef'> => {
  const stated: Partial<Record<ArticulationProperty, number>> = {};
  for (const modifier of Object.keys(modifiers)) {
    if (!isArticulationProperty(modifier)) continue;
    const value = modifiers[modifier];
    if (value !== undefined) stated[modifier] = value;
  }
  return { name, ...stated };
};

export interface ArticulationUnit {
  noteIDs: string[];
  name: string;
  aspects: Set<ArticulationProperty>;
}

export type InsertArticulationOptions = ScopedTransformationOptions & ArticulationUnit;

/** What one note's articulation measured out as, before any of it is written. */
type MeasuredArticulation = ArticulationModifiers & {
  date: number;
  noteid: string;
};

/**
 * Writes an `<articulationDef>` averaging the measured aspects of the given notes, and an
 * `<articulation>` per note referring to it. Requires the dynamics and tempo to be fitted first.
 */
export class InsertArticulation extends AbstractTransformer<InsertArticulationOptions> {
  readonly name = 'InsertArticulation';
  requires = [TranslatePhysicalTimeToTicks];

  constructor(options?: InsertArticulationOptions) {
    super(
      options || {
        noteIDs: [],
        aspects: new Set(),
        name: v4(),
        scope: 'global',
      },
    );
  }

  /**
   * The articulation one note calls for, measured against what the rest of the MPM already
   * renders it as. `relativeVelocity` divides by the velocity the dynamics prescribe, since the
   * renderer multiplies the two (issue #23).
   */
  private noteToArticulation(
    aspects: Set<ArticulationProperty>,
    note: AlignedNote,
    residual: NoteResidual | undefined,
  ): MeasuredArticulation {
    const tickDuration = residual?.tickDuration;
    const relativeDuration = tickDuration ? tickDuration / note.duration : undefined;

    // No multiplier scales a prescribed volume of 0 or below, so the ratio is left unstated.
    const prescribed = residual?.renderedVelocity;
    const relativeVelocity =
      prescribed !== undefined && prescribed > 0 ? note.velocity / prescribed : undefined;

    // [knowledge] Unstated where the recording did not place the note, never NaN (issue #27).
    const absoluteDuration = tickDuration;
    const absoluteDurationChange =
      tickDuration === undefined ? undefined : tickDuration - note.duration;

    return {
      date: note.date,
      noteid: `#${note['xml:id']}`,
      relativeDuration: aspects.has('relativeDuration') ? relativeDuration : undefined,
      relativeVelocity: aspects.has('relativeVelocity') ? relativeVelocity : undefined,
      absoluteDuration: aspects.has('absoluteDuration') ? absoluteDuration : undefined,
      absoluteDurationChange: aspects.has('absoluteDurationChange')
        ? absoluteDurationChange
        : undefined,
    };
  }

  range(msm: Alignment): Range | undefined {
    return rangeOfNotes(this.options.noteIDs, msm);
  }

  /** The notes of the unit, and none of the others its range happens to span. */
  override evidence(msm: Alignment): string[] {
    const ids = new Set(this.options.noteIDs);
    return idsOf(msm.allNotes.filter((note) => ids.has(note['xml:id'])));
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    const { noteIDs, aspects, name } = this.options;
    const affectedNotes = noteIDs.map((id) => msm.getByID(id)).filter((n) => !!n);

    // What the MPM explains without any articulation is what articulation has to account for.
    const residual = deriveResidual(msm, mpm, { without: ['articulation'] });

    const articulations: MeasuredArticulation[] = affectedNotes.map((note) =>
      this.noteToArticulation(aspects, note, residual.of(note)),
    );

    const avgs: ArticulationModifiers = {};
    Array.from(aspects)
      .map((aspect) => {
        return [aspect, articulations.map((a) => a[aspect]).filter((a) => a !== undefined)] as [
          ArticulationProperty,
          number[],
        ];
      })
      .forEach(([aspect, values]) => {
        if (values.length === 0) return;
        avgs[aspect] = values.reduce((acc, v) => acc + v, 0) / values.length;
      });

    insertDefinition(mpm, 'articulationDef', makeArticulationDef(name, avgs), this.options.scope);

    // [knowledge] Without a <style> switch the @name.ref resolves to nothing. Do not leave this to
    // the stylizing transformers: a chain may run neither.
    ensureDefaultStyle(mpm, 'articulation', this.options.scope);

    // [knowledge] One `<articulation>` per note: `@noteid` is one reference, not a list, so a
    // folded instruction articulates nothing (issue #53). Mint each id just before its insertion,
    // since `generateId` must see the previous one land.
    for (const { date, noteid } of articulations) {
      insertInstruction(mpm, 'articulation', this.options.scope, {
        date,
        noteid,
        nameRef: name,
        id: generateId('articulation', date, mpm),
      });
    }
  }
}
