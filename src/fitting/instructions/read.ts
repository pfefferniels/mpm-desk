/**
 * Reading instructions out of the document, and the comparison that says what a transformer just
 * did to it.
 */
import {
  globalEnvironmentOf,
  ORNAMENTATION_STYLE,
  partEnvironmentsOf,
  type EnvironmentView,
  type InstructionRecord,
  type MapRecord,
  type MpmRecord,
  type OrnamentDefRecord,
} from 'espressivo';
import { dateOfNode, keyOfNode, plain, sameNode } from './record';
import { mapOf, type Mpm, performanceOf, scopesOf } from './scope';
import { DEFAULT_PATTERN_LENGTH, getDefinition } from './styles';
import {
  type AnyInstruction,
  type Instruction,
  type InstructionType,
  instructionTypes,
  mapNames,
  requiredFields,
  type Scope,
} from './types';
import { PULSES_PER_WHOLE } from '../ppq';
import { timeSignatureAt, type DatedTimeSignature } from '../timeSignature';

interface DatedNode {
  readonly node: InstructionRecord;
  readonly date: number;
}

const sortKey = (date: number): number => (Number.isNaN(date) ? -Infinity : date);

/** A map's dated entries in date order, entries of one date in document order. */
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

/** The instruction a dated node of a map reads as, or null if it is no usable one of the kind. */
export const instructionOf = (
  kind: InstructionType,
  { node, date }: DatedNode,
  scope: Scope,
): AnyInstruction | null => {
  const key = keyOfNode(node);
  if (node.kind !== kind || key === null) return null;
  const view = plain(node) as Record<string, unknown>;
  if (requiredFields[kind].some((field: string) => view[field] === undefined)) return null;
  return { ...view, date, kind, key, scope } as AnyInstruction;
};

const environmentsOf = (record: MpmRecord): Map<Scope, EnvironmentView> => {
  const environments = new Map<Scope, EnvironmentView>();
  const performance = performanceOf(record);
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

interface Found {
  readonly instruction: AnyInstruction;
  readonly node: InstructionRecord;
  readonly environment: EnvironmentView;
}

const sweep = (
  record: MpmRecord,
  kinds: readonly InstructionType[],
  scopes: readonly Scope[] | undefined,
): Found[] => {
  const environments = environmentsOf(record);
  const found: Found[] = [];
  for (const [scope, environment] of environments) {
    if (scopes && !scopes.includes(scope)) continue;
    for (const kind of kinds) {
      const map = environment.maps.get(mapNames[kind]);
      if (!map) continue;
      for (const entry of datedEntriesOf(map)) {
        const instruction = instructionOf(kind, entry, scope);
        if (instruction) found.push({ instruction, node: entry.node, environment });
      }
    }
  }
  return found;
};

/**
 * Every instruction of a kind, in date order, except `<style>` switches (see `getStyles`) and
 * nodes without the {@link requiredFields} of their kind.
 *
 * @param kind the instruction kind to read; all kinds if omitted
 * @param scope the part to read; every scope if omitted
 */
export function getInstructions<K extends InstructionType>(
  mpm: Mpm,
  kind: K,
  scope?: Scope,
): Instruction<K>[];
export function getInstructions(mpm: Mpm, kind?: undefined, scope?: Scope): AnyInstruction[];
export function getInstructions(mpm: Mpm, kind?: InstructionType, scope?: Scope): AnyInstruction[] {
  return sweep(
    mpm.record,
    kind ? [kind] : instructionTypes,
    scope !== undefined ? [scope] : undefined,
  ).map(({ instruction }) => instruction);
}

/**
 * The instructions of a kind that a scope performs: a part's own where it has a map of that kind,
 * the global ones where it has none. An inherited instruction keeps the scope `'global'`.
 */
export const performedInstructions = <K extends InstructionType>(
  mpm: Mpm,
  kind: K,
  scope: Scope,
): Instruction<K>[] =>
  getInstructions(
    mpm,
    kind,
    scope !== 'global' && mapOf(mpm, kind, scope) === null ? 'global' : scope,
  );

/** The `<ornamentDef>`s of an environment's ornamentation styles, by name. */
const ornamentDefsOf = (environment: EnvironmentView): Map<string, OrnamentDefRecord> => {
  const defs = new Map<string, OrnamentDefRecord>();
  for (const styleDef of environment.styleCollections.get(ORNAMENTATION_STYLE)?.styleDefs ?? []) {
    for (const def of styleDef.defs) {
      if (def.kind === 'ornamentDef' && typeof def.name === 'string') defs.set(def.name, def);
    }
  }
  return defs;
};

/**
 * What each instruction with an `xml:id` says: its node, and for an ornament with a provisional
 * def (one named after the ornament) that def as well, which the fit that wrote it answers for.
 */
const saying = (record: MpmRecord): Map<string, unknown> => {
  const said = new Map<string, unknown>();
  const defs = new Map<EnvironmentView, Map<string, OrnamentDefRecord>>();
  for (const { node, environment } of sweep(record, instructionTypes, undefined)) {
    if (node.id === null) continue;
    if (node.kind !== 'ornament') {
      said.set(node.id, node);
      continue;
    }
    if (!defs.has(environment)) defs.set(environment, ornamentDefsOf(environment));
    said.set(node.id, [node, defs.get(environment)?.get(node.id)]);
  }
  return said;
};

/**
 * The `xml:id`s of the instructions `after` holds that `before` does not, or that say something
 * else there.
 */
export const changedIds = (before: MpmRecord, after: MpmRecord): string[] => {
  if (before === after) return [];
  const was = saying(before);
  return [...saying(after)].filter(([id, now]) => !sameNode(was.get(id), now)).map(([id]) => id);
};

/**
 * The instructions of a kind in force at a date: those at it, and the one before it whose span
 * reaches it. No instruction is named twice.
 *
 * @param signatures the score's `<timeSignatureMap>`, which an MPM does not carry; common time
 * where it is empty.
 */
export const instructionsEffectiveAtDate = <K extends InstructionType>(
  mpm: Mpm,
  date: number,
  kind: K,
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
    const instructions = getInstructions(mpm, kind, one);
    for (const instruction of instructions) {
      if (instruction.date === date) take(instruction);
    }

    const ongoing = instructions
      .slice()
      .reverse()
      .find((i) => i.date <= date);
    if (!ongoing) continue;

    // `.kind` does not narrow `Instruction<K>` for a generic `K`: it is no discriminated union.
    const running = ongoing as AnyInstruction;

    if (running.kind === 'tempo' || running.kind === 'dynamics' || running.kind === 'movement') {
      take(ongoing);
    } else if (running.kind === 'rubato') {
      // An absent `@frameLength` (the `rubatoDef` supplies one) reads as a zero-length frame here.
      if (running.loop || date < running.date + (running.frameLength ?? 0)) take(ongoing);
    } else if (running.kind === 'accentuationPattern') {
      const def = getDefinition(mpm, 'accentuationPatternDef', running.accentuationPatternDefName);
      // `@length` is in beats of `4 * ppq / denominator` ticks, under the signature it begins in.
      const denominator = timeSignatureAt(signatures, running.date)?.denominator ?? 4;
      const length = def ? (def.length ?? DEFAULT_PATTERN_LENGTH) : undefined;
      if (length !== undefined && date < running.date + (length * PULSES_PER_WHOLE) / denominator) {
        take(ongoing);
      }
    }
  }
  return result;
};
