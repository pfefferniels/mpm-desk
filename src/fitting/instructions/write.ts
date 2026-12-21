/**
 * Writing instructions: each write replaces the cell's document with a new one.
 *
 * espressivo's authoring refuses what a document must not say — an instruction with no
 * `@xml:id`, a number that is NaN or infinite — at the write, so a transformer that computes one
 * stops right there, with the element and the attribute named, rather than several steps later
 * in a renderer. The two refusals are explained here in the words a transformer's author needs.
 */
import {
  findInstruction,
  insertInstruction as insertInstructionOf,
  removeInstruction as removeInstructionOf,
  replaceInstruction,
  type AuthoringFault,
  type InstructionKey,
  type InstructionRecord,
  type Result,
} from 'espressivo';
import { dateOfNode, fromRecord, keyOfNode, patchRecord, toRecord } from './convert';
import { datedEntriesOf } from './read';
import {
  AuthoringError,
  describeFault,
  ensurePerformance,
  mapOf,
  type Mpm,
  placeOf,
} from './scope';
import {
  type Instruction,
  type InstructionOptions,
  type InstructionType,
  mapNames,
  type Scope,
} from './types';

/** The first number in a node, at any depth, that is NaN or infinite, as it would be spelled. */
const nonFiniteIn = (node: unknown): string | undefined => {
  if (typeof node === 'number') return Number.isFinite(node) ? undefined : String(node);
  if (typeof node !== 'object' || node === null) return undefined;
  for (const value of Object.values(node)) {
    const found = nonFiniteIn(value);
    if (found !== undefined) return found;
  }
  return undefined;
};

/** The node a write was refused over, described for the transformer that wrote it. */
const explain = (fault: AuthoringFault, node: InstructionRecord): string => {
  const date = dateOfNode(node);
  if (fault.kind === 'missingAttribute' && fault.attribute === 'xml:id') {
    return (
      `<${fault.element}> at ${String(date)} with no xml:id: one without an id cannot be ` +
      'attributed to the transformer that wrote it. Pass `id` in the options.'
    );
  }
  if (fault.kind === 'idTaken') {
    return `<${node.kind}> with the xml:id "${fault.id}", which another element of the document has`;
  }
  if (fault.kind === 'missingAttribute') {
    return `<${fault.element}> with no @${fault.attribute}`;
  }
  if (fault.kind === 'nonFiniteNumber') {
    return (
      `<${fault.element} @${fault.attribute}>="${nonFiniteIn(node) ?? 'NaN'}": an MPM attribute ` +
      'must be a finite number. Either what computed the value produced NaN or an infinity, or ' +
      'the instruction held one as the document was read.'
    );
  }
  return describeFault(fault);
};

/** The document a write answers, or an {@link AuthoringError} about `node`. */
const written = <T>(result: Result<T, AuthoringFault>, node: InstructionRecord): T => {
  if (!result.ok) throw new AuthoringError(result.error, explain(result.error, node));
  return result.value;
};

/** The node a key names, or an {@link AuthoringError}. */
const nodeOf = (mpm: Mpm, key: InstructionKey): InstructionRecord => {
  const found = findInstruction(mpm.record, key);
  if (!found.ok) throw new AuthoringError(found.error);
  return found.value.instruction;
};

/** The snapshot of the instruction a key names, as it now reads. */
const readBack = <K extends InstructionType>(
  mpm: Mpm,
  type: K,
  scope: Scope,
  key: InstructionKey,
): Instruction<K> => {
  const node = nodeOf(mpm, key);
  const options = fromRecord(type, node, dateOfNode(node) ?? NaN);
  if (options === null) {
    throw new Error(`the <${type}> just written does not read back as one: ${String(key)}`);
  }
  return { ...options, type, key, scope } as Instruction<K>;
};

/**
 * Put a node into the map of an instruction type, creating the part, the `<dated>` and the map
 * where they are not there yet. A `<style>` switch goes before everything at its date, an
 * instruction after.
 */
export const insertNode = (
  mpm: Mpm,
  type: InstructionType,
  scope: Scope,
  node: InstructionRecord,
): void => {
  ensurePerformance(mpm);
  mpm.record = written(
    insertInstructionOf(mpm.record, placeOf(scope, true), mapNames[type], node),
    node,
  );
};

/** Put `next` in place of `node`, which the document holds. */
export const replaceNode = (mpm: Mpm, node: InstructionRecord, next: InstructionRecord): void => {
  const key = keyOfNode(node);
  if (key === null) throw new Error(`a <${node.kind}> with neither an xml:id nor a ref`);
  mpm.record = written(replaceInstruction(mpm.record, key, next), next);
};

/**
 * Add an instruction to its map in a scope, after every instruction at its date or before.
 *
 * @returns the instruction as it now reads, which is as given but for what the document clamps
 * or spells by absence
 */
export const insertInstruction = <K extends InstructionType>(
  mpm: Mpm,
  type: K,
  scope: Scope,
  options: InstructionOptions<K>,
): Instruction<K> => {
  const node = toRecord(type, options);
  insertNode(mpm, type, scope, node);
  // Inserted, so it has an id.
  return readBack(mpm, type, scope, options.id ?? '');
};

/** What names an instruction: a snapshot of it. */
interface InstructionRef<K extends InstructionType> {
  readonly type: K;
  readonly key: InstructionKey;
  readonly scope: Scope;
}

/**
 * Change what an instruction says. A field the patch omits is left as it is; one it carries as
 * `undefined` is removed. A changed date moves the instruction where a map re-sorted by date
 * puts it.
 *
 * @returns the instruction as it now reads
 */
export const updateInstruction = <K extends InstructionType>(
  mpm: Mpm,
  instruction: InstructionRef<K>,
  patch: Partial<InstructionOptions<K>>,
): Instruction<K> => {
  const node = nodeOf(mpm, instruction.key);
  const next = patchRecord<K>(node, patch);
  mpm.record = written(replaceInstruction(mpm.record, instruction.key, next), next);

  // An instruction keeps the ref it was read with, and is named by its id where it has one.
  const key = next.id ?? node.ref ?? instruction.key;
  const draft = mpm.drafts.get(instruction.key);
  if (key !== instruction.key && draft !== undefined) {
    const drafts = new Map(mpm.drafts);
    drafts.delete(instruction.key);
    drafts.set(key, draft);
    mpm.drafts = drafts;
  }
  return readBack(mpm, instruction.type, instruction.scope, key);
};

/** Remove the instruction this snapshot stands for, wherever in the document it is. */
export const removeInstruction = (mpm: Mpm, instruction: { readonly key: InstructionKey }): void => {
  const found = removeInstructionOf(mpm.record, instruction.key);
  if (!found.ok) throw new AuthoringError(found.error);
  mpm.record = found.value;
  if (mpm.drafts.has(instruction.key)) {
    const drafts = new Map(mpm.drafts);
    drafts.delete(instruction.key);
    mpm.drafts = drafts;
  }
};

/**
 * The instruction of this kind already at this date, filled in with whatever it does not yet
 * say — or a new one, if there is none.
 *
 * Two places need this, and both are cases where **two transformers describe one element**:
 *
 * - `InsertDynamicsGradient` and `InsertTemporalSpread` each fit half of one `<ornament>`, a
 *   velocity ramp and a roll. Written separately they would be two `<ornament>`s at one date,
 *   and the renderer would apply both.
 * - `InsertDynamics` closes each fitted transition with a `<dynamics>` at the end of
 *   its window, and the next segment's fit lands on that same date. One element carries the
 *   closing volume and the next curve; two make the closer shadow the curve.
 *
 * Called at those two sites and nowhere else. Merging on a matching date inside a general insert
 * would make a contract between two named transformers look like a property of the format, and
 * leave every other caller wondering whether its insert had landed inside an existing element.
 *
 * A field the existing instruction already has a value for is left alone: the earlier
 * transformer's measurement wins.
 *
 * @returns the instruction as it now reads, whose key is the existing one's where there was one
 */
export const fillInAt = <K extends InstructionType>(
  mpm: Mpm,
  type: K,
  scope: Scope,
  options: InstructionOptions<K> & { readonly noteid?: string },
): Instruction<K> => {
  const map = mapOf(mpm, type, scope);
  const existing = map
    ? datedEntriesOf(map).find(
        ({ node, date }) =>
          // The kind, so a `<style>` switch sharing the date is not filled in.
          node.kind === type &&
          date === options.date &&
          ('noteid' in node ? (node.noteid ?? undefined) : undefined) === options.noteid,
      )
    : undefined;
  if (!existing) return insertInstruction(mpm, type, scope, options);

  const current = fromRecord(type, existing.node, existing.date) as Record<string, unknown> | null;
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(options)) {
    // `!== undefined`, not truthiness: a field the earlier transformer deliberately set to
    // `0` is set, and `0` is not exotic here — a diminuendo al niente is a `<dynamics>` whose
    // `volume` is exactly that, and the next segment's fit lands on it (issue #46).
    if (current?.[key] !== undefined) continue;
    patch[key] = value;
  }
  const key = keyOfNode(existing.node);
  if (key === null) throw new Error(`a <${type}> with neither an xml:id nor a ref`);
  return updateInstruction(mpm, { type, key, scope }, patch as Partial<InstructionOptions<K>>);
};
