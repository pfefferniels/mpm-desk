/**
 * The one translation between espressivo's nodes and what a fitter reads and writes: a node's
 * {@link Plain} view, and a node made or patched from fields. Generic over kinds — the fields are
 * the record's own, under the record's names.
 */
import {
  isMalformed,
  mpmNode,
  type InstructionKey,
  type InstructionRecord,
  type MpmNodeFields,
  type MpmNodeKind,
  type MpmNodeRecords,
} from 'espressivo';
import { childKinds, type Plain } from './types';

const isChildList = (name: string): name is keyof typeof childKinds => name in childKinds;

/** A node's {@link Plain} view: what it states, an empty child list no more than a null field. */
export const plain = <R extends object>(node: R): Plain<R> => {
  const view: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(node)) {
    if (name === 'kind' || name === 'ref' || field === null || isMalformed(field)) continue;
    if (!isChildList(name)) view[name] = field;
    else if ((field as readonly object[]).length > 0) {
      view[name] = (field as readonly object[]).map(plain);
    }
  }
  return view as Plain<R>;
};

/** Fields as a record holds them: a child list as nodes, and an absent field as `absent`. */
const recordFields = (fields: object, absent: null | undefined): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(fields)) {
    if (isChildList(name)) {
      const children = (field ?? []) as readonly object[];
      out[name] = children.map((child) => nodeOf(childKinds[name], child));
    } else if (field !== undefined) out[name] = field;
    else if (absent === null) out[name] = null;
  }
  return out;
};

/** A new node of this kind, saying what the fields say and nothing else. */
export const nodeOf = <K extends MpmNodeKind>(kind: K, fields: object): MpmNodeRecords[K] =>
  mpmNode(kind, recordFields(fields, undefined) as MpmNodeFields<K>);

/**
 * The node with the patch applied: a field the patch states replaced, one it states `undefined`
 * cleared, and every other field — `ref` among them — as it was. A field the node does not have
 * (a query's `key` or `scope`, passed back in) is no field of the patch.
 */
export const patched = <R extends object>(node: R, patch: object): R => {
  const own = Object.fromEntries(
    Object.entries(patch).filter(([name]) => name in node && name !== 'kind' && name !== 'ref'),
  );
  return { ...node, ...recordFields(own, null) };
};

/** Every node has one or the other: a node read has a ref, and a node written an id. */
export const keyOfNode = (node: InstructionRecord): InstructionKey | null => node.id ?? node.ref;

/** A date the document states unreadably is still a place in the map: as a number, or NaN. */
export const dateOfNode = (node: InstructionRecord): number | null =>
  node.date === null ? null : isMalformed(node.date) ? parseFloat(node.date.malformed) : node.date;

/** Two nodes that say the same, wherever each was read from. */
export const sameNode = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a).filter((key) => key !== 'ref');
  if (keys.length !== Object.keys(b).filter((key) => key !== 'ref').length) return false;
  return keys.every(
    (key) =>
      key in b && sameNode((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
};
