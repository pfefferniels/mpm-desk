/**
 * The document, and where a {@link Scope} meets it.
 *
 * The document is an immutable value: a transformer writes by replacing what an {@link Mpm} cell
 * holds, so a snapshot is a copy of the cell, sharing every node.
 */
import {
  addPart,
  addPerformance,
  emptyMpm,
  globalEnvironmentOf,
  isMalformed,
  partEnvironmentsOf,
  readMpm,
  updatePart,
  withoutMaps as withoutMapsOf,
  writeMpm,
  type AnyResult,
  type AuthoringFault,
  type EnvironmentView,
  type MapRecord,
  type MpmLayout,
  type MpmRecord,
  type OkOf,
  type PerformanceRecord,
  type Place,
} from 'espressivo';
import { PULSES_PER_QUARTER } from '../ppq';
import { type InstructionType, mapNames, type Scope } from './types';

/**
 * The document a transformer chain writes, as it stands: a cell, since writing the document makes
 * a new one. Plain data, so it crosses a worker boundary as it is.
 */
export interface Mpm {
  record: MpmRecord;
  /**
   * How the source of a document read from text lays it out, for writing it back as it was read.
   * Absent for a document built here. Not plain data: a structured clone drops it.
   */
  readonly layout?: MpmLayout;
}

/** The name of the one `<performance>` every document written here holds. */
const PERFORMANCE_NAME = 'unknown';

/** What espressivo's authoring refused, in a sentence. */
export const describeFault = (fault: AuthoringFault): string => {
  switch (fault.kind) {
    case 'noPerformance':
      return `the document has no performance ${String(fault.performance)}`;
    case 'noPart':
      return `performance ${String(fault.performance)} has no part ${String(fault.part)}`;
    case 'partNumberTaken':
      return `performance ${String(fault.performance)} has a part ${String(fault.part)} already`;
    case 'idNotFound':
      return `no instruction has the xml:id "${fault.id}"`;
    case 'refNotFound':
      return `no instruction was read from node ${String(fault.ref)}`;
    case 'idAmbiguous':
      return `${String(fault.count)} instructions have the xml:id "${fault.id}"`;
    case 'idTaken':
      return `the xml:id "${fault.id}" is taken`;
    case 'missingAttribute':
      return `<${fault.element}> has no @${fault.attribute}`;
    case 'nonFiniteNumber':
      return `<${fault.element} @${fault.attribute}> must be a finite number`;
    case 'notAnInteger':
      return `<${fault.element} @${fault.attribute}> must be an integer`;
    case 'notPositive':
      return `<${fault.element} @${fault.attribute}> must be above 0`;
    case 'nameReadsAsNumber':
      return `<${fault.element} @${fault.attribute}> holds a name that reads as a number`;
    case 'unreadableValue':
      return `<${fault.element} @${fault.attribute}>="${fault.text}" does not read back`;
    case 'unwrittenAttribute':
      return `<${fault.element}> cannot carry @${fault.attribute}`;
    case 'misnamed':
      return `"${fault.localName}" is not the name of a ${fault.expected}`;
    case 'otherKind':
      return `a <${fault.was}> cannot be replaced by a <${fault.is}>`;
    case 'noDef':
      return `${fault.collection}/${fault.styleDef} has no definition "${fault.def}"`;
    case 'defNameTaken':
      return `${fault.collection}/${fault.styleDef} has a definition "${fault.def}" already`;
  }
};

/** A write espressivo refused. Thrown, not returned: a refusal is a bug in the caller. */
export class AuthoringError extends Error {
  readonly fault: AuthoringFault;
  constructor(fault: AuthoringFault, message = describeFault(fault)) {
    super(message);
    this.name = 'AuthoringError';
    this.fault = fault;
  }
}

/** The value of one of espressivo's authoring results, or an {@link AuthoringError}. */
export const unwrap = <R extends AnyResult>(result: R): OkOf<R> => {
  if (!result.ok) {
    const error: unknown = result.error;
    if (typeof error === 'object' && error !== null && 'kind' in error) {
      throw new AuthoringError(error as AuthoringFault);
    }
    throw new Error(`espressivo refused: ${JSON.stringify(error)}`);
  }
  return result.value as OkOf<R>;
};

/** An empty MPM with the one `<performance>` written into, at this application's PPQ. */
export const createMpm = (): Mpm => ({
  record: unwrap(emptyMpm(PERFORMANCE_NAME, PULSES_PER_QUARTER)),
});

/** A copy of the cell, sharing the document: what a snapshot of it is. */
export const snapshotOf = (mpm: Mpm): Mpm => ({ ...mpm });

/** Read MPM source. Throws where it is not well-formed XML. */
export const parseMPM = (xml: string): Mpm => {
  const read = readMpm(xml);
  if (!read.ok) throw new Error(`not an MPM document: ${JSON.stringify(read.error)}`);
  return { record: read.value.record, layout: read.value.layout };
};

/**
 * Serialize an MPM document: one read from text laid out as it was read, but for what was
 * written since.
 */
export const exportMPM = (mpm: Mpm): string => writeMpm(mpm.record, mpm.layout);

/**
 * The `<performance>` the transformers work in: the first, as every place here addresses
 * performance 0. Null for a document that has none.
 */
export const performanceOf = (record: MpmRecord): PerformanceRecord | null =>
  record.performances[0] ?? null;

/**
 * The cell, given a performance to write into where its document has none, so a document read
 * from a file without one behaves like a fresh one.
 */
export const ensurePerformance = (mpm: Mpm): void => {
  if (mpm.record.performances.length > 0) return;
  mpm.record = unwrap(addPerformance(mpm.record, PERFORMANCE_NAME, PULSES_PER_QUARTER));
};

/** A part's `@number` as a scope: one less. Null where it is absent or does not read. */
const scopeOfPartNumber = (number: unknown): number | null =>
  typeof number === 'number' && !isMalformed(number) && Number.isInteger(number)
    ? number - 1
    : null;

/**
 * Every scope the document has something in: `'global'` first, where the performance has a
 * `<global>`, then parts by number.
 */
export const scopesOf = (mpm: Mpm): Scope[] => {
  const performance = performanceOf(mpm.record);
  if (!performance) return [];
  const scopes: Scope[] = performance.global ? ['global'] : [];
  for (const part of performance.parts) {
    const scope = scopeOfPartNumber(part.number);
    if (scope !== null) scopes.push(scope);
  }
  return scopes;
};

/**
 * The environment a scope names: the `<global>`, or the first part whose `@number` is
 * `scope + 1`, as espressivo's places find one. Null where there is none.
 */
export const environmentOf = (record: MpmRecord, scope: Scope): EnvironmentView | null => {
  const performance = performanceOf(record);
  if (!performance) return null;
  if (scope === 'global') return performance.global ? globalEnvironmentOf(performance) : null;
  return (
    partEnvironmentsOf(performance).find(
      (environment) => environment.part && scopeOfPartNumber(environment.part.number) === scope,
    ) ?? null
  );
};

/**
 * Where a scope is, as espressivo addresses it: a part's `@number` is `scope + 1` and its
 * `@midi.channel` is `scope`. With `create`, a part not there yet is made by the write that needs
 * it, named `part_${scope}` unless {@link nameScope} named it first.
 */
export const placeOf = (scope: Scope, create: boolean): Place => {
  if (scope === 'global') return { performance: 0, environment: 'global' };
  return {
    performance: 0,
    environment: {
      part: scope + 1,
      ...(create ? { create: { name: `part_${String(scope)}`, midiChannel: scope, midiPort: 0 } } : {}),
    },
  };
};

/** Names a part, creating it if the performance has none yet. */
export const nameScope = (mpm: Mpm, scope: Scope, name: string): void => {
  if (scope === 'global') return;
  ensurePerformance(mpm);
  mpm.record = unwrap(
    environmentOf(mpm.record, scope)
      ? updatePart(mpm.record, 0, scope + 1, { name })
      : addPart(mpm.record, 0, scope + 1, { name, midiChannel: scope, midiPort: 0 }),
  );
};

/** The map an instruction type lives in, in this scope, or null if there is none. */
export const mapOf = (mpm: Mpm, type: InstructionType, scope: Scope): MapRecord | null =>
  environmentOf(mpm.record, scope)?.maps.get(mapNames[type]) ?? null;

/**
 * A copy of this document with the maps of these instruction types taken out: a probe for what
 * the rest of the MPM explains. Leaves `mpm` as it is.
 */
export const withoutMaps = (mpm: Mpm, types: readonly InstructionType[]): Mpm => ({
  ...mpm,
  record: withoutMapsOf(
    mpm.record,
    types.map((type) => mapNames[type]),
  ),
});
