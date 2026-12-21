import {
  AuthoringError,
  changedIds,
  getInstructions,
  type InstructionType,
  type Mpm,
  type Scope,
} from '../instructions/index';
import { Alignment, type AlignedNote, type AlignedPedal } from '../alignment';
import type { Residual } from '../residual';
import type { Range } from './range';
import { v4 } from 'uuid';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface TransformationOptions {}

/** Options naming the part a transformer applies to. */
export interface ScopedTransformationOptions extends TransformationOptions {
  scope: Scope;
}

/** The class of a transformer. */
export type TransformerConstructor = new (...args: never[]) => Transformer;

export interface Transformer {
  id: string;
  readonly name: string;
  options: TransformationOptions;
  /** The `xml:id`s of the MPM elements this call is answerable for, as of its last run. */
  created: string[];
  run(msm: Alignment, mpm: Mpm): void;
  /**
   * The span of score this call acts on, or `undefined` for a call about no place in it.
   *
   * @param residual where the recording falls on the score grid; needed only by a call about a
   * recorded press.
   */
  range(msm: Alignment, residual?: Residual): Range | undefined;
  /**
   * The `xml:id`s of the aligned notes or recorded presses this call was fitted to or corrects;
   * empty for a call about no place.
   *
   * @param residual as for {@link range}.
   */
  evidence(msm: Alignment, residual?: Residual): string[];
  /**
   * Ranks this call among the calls of its own transformer: the lower runs first, and ties keep
   * the order `compareTransformers` otherwise gives. Calls that do not commute must differ here.
   */
  precedence(): number;
  readonly requires: TransformerConstructor[];
}

/** The ids of these notes or presses, once each: a note has a row per reading until a choice. */
export const idsOf = (events: readonly (AlignedNote | AlignedPedal)[]): string[] => [
  ...new Set(events.map((event) => event['xml:id'])),
];

/** The shared base of the transformers. */
export abstract class AbstractTransformer<
  OptionsType extends TransformationOptions,
> implements Transformer {
  id: string = v4();
  abstract readonly name: string;
  options: OptionsType;
  created: string[] = [];

  abstract readonly requires: TransformerConstructor[];

  protected constructor(options: OptionsType) {
    this.options = options;
  }

  /**
   * Runs the transformer and sets `created` to the MPM elements it added or changed, less those
   * it {@link disowned}.
   *
   * Throws an `AuthoringError` naming this transformer when it writes an invalid instruction.
   * Override `transform`, not this.
   */
  public run(msm: Alignment, mpm: Mpm): void {
    const before = mpm.record;
    try {
      this.transform(msm, mpm);
    } catch (error) {
      if (error instanceof AuthoringError) {
        throw new AuthoringError(error.fault, `${this.name} wrote ${error.message}`);
      }
      throw error;
    }

    const disowned = new Set(this.disowned());
    this.created = changedIds(before, mpm.record).filter((id) => !disowned.has(id));
  }

  /** Returns 0: by default a transformer's calls commute. */
  precedence(): number {
    return 0;
  }

  /**
   * The `xml:id`s the last `transform` wrote but this call is not answerable for, such as an
   * instruction it restored after displacing it. They are left out of `created`.
   */
  protected disowned(): readonly string[] {
    return [];
  }

  /** Required of every transformer, so that a call about no place says so. */
  abstract range(msm: Alignment, residual?: Residual): Range | undefined;

  /**
   * By default, the notes of the call's scope from `range.from` to `range.to` inclusive, or at
   * `range.from` alone when the range has no end.
   */
  evidence(msm: Alignment, residual?: Residual): string[] {
    const range = this.range(msm, residual);
    if (!range) return [];
    const scope = (this.options as Partial<ScopedTransformationOptions>).scope ?? 'global';
    return idsOf(msm.in(scope).notesInRange(range.from, range.to ?? range.from));
  }

  protected abstract transform(msm: Alignment, mpm: Mpm): void;
}

/** An `xml:id` for a new instruction of `type` at `date` that nothing in `mpm` already uses. */
export const generateId = (type: InstructionType, date: number, mpm: Mpm): string => {
  const taken = new Set(getInstructions(mpm, type).map((instruction) => instruction.id));
  // [knowledge] Take the first free suffix, not the count at `date`: after a removal the count can
  // name a taken id (issue #30), and `created` is derived by comparing ids.
  let candidate = `${type}_${date}`;
  for (let n = 1; taken.has(candidate); n++) {
    candidate = `${type}_${date}_${n}`;
  }
  return candidate;
};
