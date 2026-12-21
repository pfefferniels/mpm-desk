/**
 * What mpm-desk calls the parts of an MPM document, every one of them derived from espressivo's
 * record types.
 *
 * espressivo models a document as a record: every node a plain value, every attribute a field
 * that holds what the document says — `null` where it says nothing, a `Malformed` where it says
 * something unreadable. A fitter wants to read `tempo.transitionTo` as a number or nothing, so a
 * query answers with a {@link Plain} view of the node: the same fields under the same names, an
 * absent or unreadable one left out. The view is derived from the record type, and `record.ts`
 * derives it from the node, so there is nothing per kind to keep in step with espressivo.
 *
 * Three things are this module's own:
 *
 * - **`Scope`.** The alignment names a part `'global'` or by index; MPM names a `<part>` by its
 *   `@number`. `scope.ts` converts.
 * - **The element names.** MPM calls the element `<tempo>` and the map it lives in `tempoMap`,
 *   and the questions here are asked in element names. {@link mapNames} is that pairing.
 * - **{@link requiredFields}**: the fields without which an instruction says nothing a fitter
 *   can use. A query passes over a node that lacks one, and a write must state them.
 */
import type {
  DefRecord,
  InstructionKey,
  InstructionRecord,
  Malformed,
  StyleSwitchRecord,
} from 'espressivo';
import {
  ARTICULATION_MAP,
  ARTICULATION_STYLE,
  ASYNCHRONY_MAP,
  DYNAMICS_MAP,
  METRICAL_ACCENTUATION_MAP,
  METRICAL_ACCENTUATION_STYLE,
  MOVEMENT_MAP,
  ORNAMENTATION_MAP,
  ORNAMENTATION_STYLE,
  RUBATO_MAP,
  TEMPO_MAP,
} from 'espressivo';

export type Scope = number | 'global';

export const isScope = (value: unknown): value is Scope =>
  value === 'global' || typeof value === 'number';

export const mapNames = {
  articulation: ARTICULATION_MAP,
  asynchrony: ASYNCHRONY_MAP,
  dynamics: DYNAMICS_MAP,
  movement: MOVEMENT_MAP,
  ornament: ORNAMENTATION_MAP,
  rubato: RUBATO_MAP,
  tempo: TEMPO_MAP,
  accentuationPattern: METRICAL_ACCENTUATION_MAP,
} as const;

export type InstructionType = keyof typeof mapNames;

export const instructionTypes = Object.keys(mapNames) as readonly InstructionType[];

/** The record espressivo reads an instruction of this kind as. */
export type NodeOf<K extends InstructionType> = Extract<InstructionRecord, { readonly kind: K }>;

/** The child lists a record has, and the kind of node each holds. */
export const childKinds = {
  notes: 'note',
  accentuations: 'accentuation',
  temporalSpreads: 'temporalSpread',
  dynamicsGradients: 'dynamicsGradient',
} as const;

type Value<F> = Exclude<F, Malformed | null>;

/**
 * A record as a fitter reads it: its fields under their own names, one the document leaves out
 * or states unreadably absent, and its child lists as lists of views, an empty one absent.
 * `kind` and `ref` are the node's, not the view's: an {@link Instruction} says its kind, and
 * finds its node by its key.
 */
export type Plain<R> = {
  readonly [F in Exclude<keyof R, 'kind' | 'ref'>]?: F extends keyof typeof childKinds
    ? R[F] extends readonly (infer C)[]
      ? readonly Plain<C>[]
      : never
    : Value<R[F]>;
};

/** Every instruction is dated; these are the fields it says nothing usable without. */
export const requiredFields = {
  articulation: ['nameRef'],
  asynchrony: ['millisecondsOffset'],
  dynamics: ['volume'],
  movement: [],
  ornament: ['nameRef'],
  rubato: [],
  tempo: ['bpm', 'beatLength'],
  accentuationPattern: ['accentuationPatternDefName', 'scale'],
} as const satisfies { readonly [K in InstructionType]: readonly (keyof NodeOf<K>)[] };

type RequiredOf<K extends InstructionType> =
  | 'date'
  | ((typeof requiredFields)[K][number] & keyof NodeOf<K>);

/** What an instruction of this kind says: its {@link Plain} view, the required fields stated. */
export type Fields<K extends InstructionType> = Plain<NodeOf<K>> & {
  readonly [F in RequiredOf<K>]: Value<NodeOf<K>[F]>;
};

/**
 * An instruction a query found: what it says, its kind, the key to find its node by again — its
 * `xml:id`, or, for one read without one, its ref — and the scope it was found in.
 */
export type Instruction<K extends InstructionType> = Fields<K> & {
  readonly kind: K;
  readonly key: InstructionKey;
  readonly scope: Scope;
};

export type AnyInstruction = { [K in InstructionType]: Instruction<K> }[InstructionType];

export const styleCollections = {
  articulationDef: ARTICULATION_STYLE,
  ornamentDef: ORNAMENTATION_STYLE,
  accentuationPatternDef: METRICAL_ACCENTUATION_STYLE,
} as const;

export type DefinitionType = keyof typeof styleCollections;

export type DefNodeOf<T extends DefinitionType> = Extract<DefRecord, { readonly kind: T }>;

/** A definition as a fitter reads and writes it: its {@link Plain} view, named. */
export type DefOf<T extends DefinitionType> = Plain<DefNodeOf<T>> & { readonly name: string };

/** A `<style>` switch: from its date on, its map's instructions name defs in `nameRef`. */
export type Style = Plain<StyleSwitchRecord> & {
  readonly id: string;
  readonly date: number;
  readonly nameRef: string;
};

/** The one styleDef every collection here writes into, and every map's switch names. */
export const DEFAULT_STYLE_NAME = 'performance_style';
