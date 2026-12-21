/**
 * Writing instructions: each write replaces the cell's document with a new one.
 *
 * espressivo's authoring refuses what a document must not say — an `xml:id` another element has,
 * a number that is NaN or infinite — at the write, so a transformer that computes one stops right
 * there, with the element and the attribute named, rather than several steps later in a renderer.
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
import { datedEntriesOf, instructionOf } from './read';
import { dateOfNode, keyOfNode, nodeOf, patched, plain } from './record';
import {
  AuthoringError,
  describeFault,
  ensurePerformance,
  mapOf,
  type Mpm,
  placeOf,
} from './scope';
import { type Fields, type Instruction, type InstructionType, mapNames, type Scope } from './types';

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
  if (fault.kind === 'idTaken') {
    return `<${node.kind}> with the xml:id "${fault.id}", which another element of the document has`;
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
const nodeAt = (mpm: Mpm, key: InstructionKey): InstructionRecord => {
  const found = findInstruction(mpm.record, key);
  if (!found.ok) throw new AuthoringError(found.error);
  return found.value.instruction;
};

/** The instruction a key names, as it now reads. */
const readBack = <K extends InstructionType>(
  mpm: Mpm,
  kind: K,
  scope: Scope,
  key: InstructionKey,
): Instruction<K> => {
  const node = nodeAt(mpm, key);
  const found = instructionOf(kind, { node, date: dateOfNode(node) ?? NaN }, scope);
  if (!found) throw new Error(`the <${kind}> just written does not read back as one: ${String(key)}`);
  return found as Instruction<K>;
};

/**
 * Put a node into the map of an instruction kind, creating the part, the `<dated>` and the map
 * where they are not there yet. A `<style>` switch goes before everything at its date, an
 * instruction after.
 */
export const insertNode = (
  mpm: Mpm,
  kind: InstructionType,
  scope: Scope,
  node: InstructionRecord,
): void => {
  ensurePerformance(mpm);
  mpm.record = written(
    insertInstructionOf(mpm.record, placeOf(scope, true), mapNames[kind], node),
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
 * Add an instruction to its map in a scope, after every instruction at its date or before. It
 * needs an `id`: one without cannot be attributed to the transformer that wrote it, and the
 * document refuses it.
 *
 * @returns the instruction as it now reads
 */
export const insertInstruction = <K extends InstructionType>(
  mpm: Mpm,
  kind: K,
  scope: Scope,
  fields: Fields<K>,
): Instruction<K> => {
  insertNode(mpm, kind, scope, nodeOf(kind, fields));
  return readBack(mpm, kind, scope, fields.id ?? '');
};

/** What names an instruction: one a query found. */
interface InstructionRef<K extends InstructionType> {
  readonly kind: K;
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
  patch: Partial<Fields<K>>,
): Instruction<K> => {
  const node = nodeAt(mpm, instruction.key);
  const next = patched(node, patch);
  mpm.record = written(replaceInstruction(mpm.record, instruction.key, next), next);
  return readBack(mpm, instruction.kind, instruction.scope, next.id ?? node.ref ?? instruction.key);
};

/** Remove the instruction a query found, wherever in the document it is. */
export const removeInstruction = (mpm: Mpm, instruction: { readonly key: InstructionKey }): void => {
  const removed = removeInstructionOf(mpm.record, instruction.key);
  if (!removed.ok) throw new AuthoringError(removed.error);
  mpm.record = removed.value;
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
  kind: K,
  scope: Scope,
  fields: Fields<K> & { readonly noteid?: string },
): Instruction<K> => {
  const map = mapOf(mpm, kind, scope);
  const existing = map
    ? datedEntriesOf(map).find(
        ({ node, date }) =>
          node.kind === kind &&
          date === fields.date &&
          ('noteid' in node ? (node.noteid ?? undefined) : undefined) === fields.noteid,
      )
    : undefined;
  if (!existing) return insertInstruction(mpm, kind, scope, fields);

  const key = keyOfNode(existing.node);
  if (key === null) throw new Error(`a <${kind}> with neither an xml:id nor a ref`);
  const said = plain(existing.node) as Record<string, unknown>;
  const patch = Object.fromEntries(
    Object.entries(fields).filter(([name]) => said[name] === undefined),
  ) as Partial<Fields<K>>;
  return updateInstruction(mpm, { kind, key, scope }, patch);
};
