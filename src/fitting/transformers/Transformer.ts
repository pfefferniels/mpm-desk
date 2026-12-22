import {
  AuthoringError,
  changedIds,
  getInstructions,
  type InstructionType,
  type Mpm,
  type Scope,
} from '../instructions/index';
import type { Alignment, AlignedNote, AlignedPedal } from '../alignment';
import type { Residual } from '../residual';
import type { Range } from './range';

/** Options naming the part a transformer applies to. */
export interface ScopedTransformationOptions {
  scope: Scope;
}

/**
 * A kind of call: what a call naming it writes, where it acts and what it was fitted to, each a
 * function of the call's options. Holds no state.
 */
export interface Transformer<O = never, N extends string = string> {
  /** The name a call is saved under. */
  readonly name: N;
  /**
   * Writes the call into `mpm`; a correction also edits `msm`. Returns the `xml:id`s it wrote
   * but is not answerable for, such as an instruction it restored after displacing it.
   */
  run(options: O, msm: Alignment, mpm: Mpm): readonly string[] | void;
  /**
   * The span of score the call acts on, or `undefined` for a call about no place in it.
   * `residual` places the recorded presses; only a call about one needs it.
   */
  range(options: O, msm: Alignment, residual?: Residual): Range | undefined;
  /**
   * The `xml:id`s of the aligned notes or recorded presses the call was fitted to or corrects.
   * Absent: the notes of its scope over its {@link range}.
   */
  evidence?(options: O, msm: Alignment, residual?: Residual): string[];
  /**
   * Ranks the call among those naming the same transformer: the lower runs first. Calls that do
   * not commute must differ here. Absent: 0.
   */
  precedence?(options: O): number;
  /** The transformers, by name, a call of this one needs earlier in the chain. */
  readonly requires?: readonly string[];
}

/** `spec`, with its name kept as a literal type. */
export const transformer = <const N extends string, O>(spec: Transformer<O, N>) => spec;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any transformer, whatever its options
export type AnyTransformer = Transformer<any>;

/** The ids of these notes or presses, once each: a note has a row per reading until a choice. */
export const idsOf = (events: readonly (AlignedNote | AlignedPedal)[]): string[] => [
  ...new Set(events.map((event) => event['xml:id'])),
];

/** {@link Transformer.evidence}, or its default. */
export const evidenceOf = <O>(
  spec: Transformer<O>,
  options: O,
  msm: Alignment,
  residual?: Residual,
): string[] => {
  if (spec.evidence) return spec.evidence(options, msm, residual);
  const range = spec.range(options, msm, residual);
  if (!range) return [];
  const scope = (options as Partial<ScopedTransformationOptions>).scope ?? 'global';
  return idsOf(msm.in(scope).notesInRange(range.from, range.to ?? range.from));
};

/**
 * Runs `call` and returns the `xml:id`s it is answerable for: those it added or changed, less
 * those its transformer disowns.
 *
 * @throws {AuthoringError} naming the transformer, when it writes an invalid instruction.
 */
export const runCall = <O>(spec: Transformer<O>, call: { readonly options: O }, msm: Alignment, mpm: Mpm): string[] => {
  const before = mpm.record;
  let disowned: readonly string[] | void;
  try {
    disowned = spec.run(call.options, msm, mpm);
  } catch (error) {
    if (error instanceof AuthoringError) {
      throw new AuthoringError(error.fault, `${spec.name} wrote ${error.message}`);
    }
    throw error;
  }
  const excluded = new Set(disowned ?? []);
  return changedIds(before, mpm.record).filter((id) => !excluded.has(id));
};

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
