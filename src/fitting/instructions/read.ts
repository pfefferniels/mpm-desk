/**
 * Reading instructions out of the document, and the sweep that asks what a transformer just did
 * to it.
 *
 * espressivo's record holds each map's entries as nodes; the question here is "every `<tempo>`
 * in scope S", answered as options a fitter can read. {@link getInstructions} is that adapter,
 * and `convert.ts` the only thing that knows one instruction type's fields from another's.
 */
import {
  globalEnvironmentOf,
  partEnvironmentsOf,
  type EnvironmentView,
  type InstructionRecord,
  type MapRecord,
} from 'espressivo';
import { dateOfNode, DEFAULT_PATTERN_LENGTH, fromRecord, keyOfNode, sameNode } from './convert';
import type { OrnamentDraft } from './ornamentDraft';
import { mapOf, type Mpm, performanceOf, scopesOf } from './scope';
import { getDefinition } from './styles';
import {
  type AnyInstruction,
  type Instruction,
  type InstructionType,
  instructionTypes,
  mapNames,
  type Scope,
} from './types';
import { PULSES_PER_WHOLE } from '../ppq';
import { timeSignatureAt, type DatedTimeSignature } from '../timeSignature';

/** One entry of a map, with the date it is ordered by. */
interface DatedNode {
  readonly node: InstructionRecord;
  readonly date: number;
}

/** A NaN date sorts before every other, as the renderer places one. */
const sortKey = (date: number): number => (Number.isNaN(date) ? -Infinity : date);

/**
 * The entries of a map in the order the renderer walks them: those with a `@date`, stably by
 * date. A map written here is in that order already, so this is a check and no sort.
 */
export const datedEntriesOf = (map: MapRecord): DatedNode[] => {
  const entries: DatedNode[] = [];
  let sorted = true;
  for (const node of map.entries) {
    const date = dateOfNode(node);
    if (date === null) continue;
    const previous = entries.at(-1);
    if (previous && sortKey(previous.date) > sortKey(date)) sorted = false;
    entries.push({ node, date });
  }
  return sorted ? entries : entries.sort((a, b) => sortKey(a.date) - sortKey(b.date) || 0);
};

/** The snapshot of a node, or null where it is not an instruction of that type. */
const instructionOf = <K extends InstructionType>(
  type: K,
  { node, date }: DatedNode,
  scope: Scope,
): Instruction<K> | null => {
  const options = fromRecord(type, node, date);
  // Every node has one or the other: a node read has a ref, and a node written an id.
  const key = keyOfNode(node);
  if (options === null || key === null) return null;
  return { ...options, type, key, scope } as Instruction<K>;
};

/** The environment of each scope, worked out once for a whole sweep. */
const environmentsOf = (mpm: Mpm): Map<Scope, EnvironmentView> => {
  const environments = new Map<Scope, EnvironmentView>();
  const performance = performanceOf(mpm.record);
  if (!performance) return environments;
  if (performance.global) environments.set('global', globalEnvironmentOf(performance));
  for (const environment of partEnvironmentsOf(performance)) {
    const number = environment.part?.number;
    if (typeof number !== 'number' || !Number.isInteger(number)) continue;
    // The first part of a number, as espressivo's places find one.
    if (!environments.has(number - 1)) environments.set(number - 1, environment);
  }
  return environments;
};

/** One instruction found, with the node it was read from. */
interface Found {
  readonly instruction: AnyInstruction;
  readonly node: InstructionRecord;
}

/** Every instruction of these types in these scopes, in that order, each map in date order. */
const sweep = (
  mpm: Mpm,
  types: readonly InstructionType[],
  scopes: readonly Scope[] | undefined,
): Found[] => {
  const environments = environmentsOf(mpm);
  const found: Found[] = [];
  for (const scope of scopes ?? scopesOf(mpm)) {
    const environment = environments.get(scope);
    if (!environment) continue;
    for (const type of types) {
      const map = environment.maps.get(mapNames[type]);
      if (!map) continue;
      for (const entry of datedEntriesOf(map)) {
        // The one uncorrelated step: `type` is a loop variable over the union, so nothing ties
        // it to the snapshot it just produced. The pairing is `mapNames`'.
        const instruction = instructionOf(type, entry, scope) as AnyInstruction | null;
        if (instruction) found.push({ instruction, node: entry.node });
      }
    }
  }
  return found;
};

/**
 * Every instruction of a type, as snapshots, in date order. `<style>` switches are excluded —
 * `getStyles` answers those.
 *
 * Naming a type gives back that type: the caller states its intent once, in the argument, and
 * does not have to repeat it as an assertion the compiler cannot check. Naming none gives every
 * type, which is what a caller wanting the whole document asks for.
 *
 * @param type the instruction type to read; all types if omitted
 * @param scope the part to read; every scope if omitted
 */
export function getInstructions<K extends InstructionType>(
  mpm: Mpm,
  type: K,
  scope?: Scope,
): Instruction<K>[];
export function getInstructions(mpm: Mpm, type?: undefined, scope?: Scope): AnyInstruction[];
export function getInstructions(mpm: Mpm, type?: InstructionType, scope?: Scope): AnyInstruction[] {
  return sweep(
    mpm,
    type ? [type] : instructionTypes,
    scope !== undefined ? [scope] : undefined,
  ).map(({ instruction }) => instruction);
}

/**
 * The instructions of a type that a scope performs: a part's own where it has a map of that type,
 * the global ones where it has none.
 *
 * MPM does not merge the two. The renderer resolves a part's map as its own map of the name, else
 * the global one, so a part with no map of the type, or no `<part>` at all, performs the global
 * map whole, and a part with a map performs that alone, even an empty one. {@link getInstructions}
 * reads the one map it is pointed at, which is what a writer wants and not what a reader looking
 * at one part wants: over a document whose maps are all global it answers nothing for every part.
 *
 * Each snapshot keeps the scope it is written in, so an inherited one says `'global'`.
 */
export const performedInstructions = <K extends InstructionType>(
  mpm: Mpm,
  type: K,
  scope: Scope,
): Instruction<K>[] =>
  getInstructions(
    mpm,
    type,
    scope !== 'global' && mapOf(mpm, type, scope) === null ? 'global' : scope,
  );

/**
 * The instruction with this `xml:id`, or null. It searches every map, so it cannot know which
 * type it will find — callers narrow on `.type`.
 */
export const findInstructionById = (mpm: Mpm, id: string): AnyInstruction | null =>
  sweep(mpm, instructionTypes, undefined).find(({ node }) => node.id === id)?.instruction ?? null;

/**
 * What an instruction is, as `AbstractTransformer.run` compares it before and after: its node,
 * and the ornament draft kept for it.
 */
interface InstructionFingerprint {
  readonly node: InstructionRecord;
  readonly draft: OrnamentDraft | undefined;
}

/**
 * Every instruction in the document that has an `xml:id`, by id, in document order.
 *
 * What `AbstractTransformer.run` diffs to find out what a transformer did. Comparing what the
 * instruction says rather than a set of ids catches an instruction that was *changed* as well as
 * one that was added.
 */
export const fingerprintInstructions = (mpm: Mpm): Map<string, InstructionFingerprint> => {
  const fingerprints = new Map<string, InstructionFingerprint>();
  for (const { instruction, node } of sweep(mpm, instructionTypes, undefined)) {
    if (node.id === null) continue;
    fingerprints.set(node.id, { node, draft: mpm.drafts.get(instruction.key) });
  }
  return fingerprints;
};

const sameDraft = (a: OrnamentDraft | undefined, b: OrnamentDraft | undefined): boolean =>
  sameNode(a ?? {}, b ?? {});

/** Whether an instruction says the same before and after: its fields, its children, its draft. */
export const sameFingerprint = (
  before: InstructionFingerprint | undefined,
  after: InstructionFingerprint,
): boolean =>
  before !== undefined && sameNode(before.node, after.node) && sameDraft(before.draft, after.draft);

/**
 * The instructions in force at a date: those exactly at it, plus the last one before it where
 * that instruction is still running.
 *
 * A **set**: no instruction is named twice. Otherwise one can be named three times, an
 * instruction exactly at the date being pushed by the filter and again as `ongoing`, and a
 * looping rubato covering the date qualifying on more than one count. Every caller takes `[0]`,
 * so nothing goes visibly wrong, but the name promises a set (issue #47).
 *
 * Deduplicated by `key` rather than by the snapshot: {@link getInstructions} builds a fresh
 * object per call, so two readings of one instruction are equal in every field and identical in
 * none. The key is what survives a snapshot.
 *
 * `articulation`, `ornament` and `asynchrony` have no branch. They are instantaneous, so being in
 * force at a date and being *at* it are the same thing and the filter has answered. A statement
 * about MPM rather than an omission.
 *
 * @param signatures the score's `<timeSignatureMap>`. An MPM document does not carry the metre —
 * the score does — so a caller that knows it has to say, and common time is the assumption rather
 * than the truth. The whole map because a pattern is counted in the beats in force where it
 * begins, which in a score with an anacrusis is not the first entry (issue #22). Spelling the
 * conversion `* 720 * 4 / 4` instead hides the denominator's place in the arithmetic as a
 * cancelling `4 / 4` (issue #42).
 */
export const instructionsEffectiveAtDate = <K extends InstructionType>(
  mpm: Mpm,
  date: number,
  type: K,
  scope?: Scope,
  signatures: readonly DatedTimeSignature[] = [],
): Instruction<K>[] => {
  const scopes: Scope[] = scope !== undefined ? [scope] : scopesOf(mpm);

  const seen = new Set<unknown>();
  const result: Instruction<K>[] = [];
  const take = (instruction: Instruction<K>) => {
    if (seen.has(instruction.key)) return;
    seen.add(instruction.key);
    result.push(instruction);
  };

  for (const one of scopes) {
    const instructions = getInstructions(mpm, type, one);
    for (const instruction of instructions) {
      if (instruction.date === date) take(instruction);
    }

    const ongoing = instructions
      .slice()
      .reverse()
      .find((i) => i.date <= date);
    if (!ongoing) continue;

    // `Instruction<K>` for a generic `K` is not a discriminated union, so `.type` does not
    // narrow it. Widening to the union first is what makes the three arms readable.
    const running = ongoing as AnyInstruction;

    if (running.type === 'tempo' || running.type === 'dynamics' || running.type === 'movement') {
      take(ongoing);
    } else if (running.type === 'rubato') {
      // `@frameLength` is optional on the instruction — absent, the `rubatoDef` it names
      // supplies one. Reading that would mean resolving the def here; treating absence as
      // a zero-length frame gives the same reading as the arithmetic on an absent one,
      // which is `NaN` and so falls through the same way.
      if (running.loop || date < running.date + (running.frameLength ?? 0)) take(ongoing);
    } else if (running.type === 'accentuationPattern') {
      const def = getDefinition(mpm, 'accentuationPatternDef', running.accentuationPatternDefName);
      // `@length` is in beats, and a beat is `4 * ppq / denominator` ticks under the signature
      // the pattern begins in — the same conversion the renderer makes when it renders the
      // pattern.
      const denominator = timeSignatureAt(signatures, running.date)?.denominator ?? 4;
      const length = def ? (def.length ?? DEFAULT_PATTERN_LENGTH) : undefined;
      if (length !== undefined && date < running.date + (length * PULSES_PER_WHOLE) / denominator) {
        take(ongoing);
      }
    }
  }
  return result;
};

