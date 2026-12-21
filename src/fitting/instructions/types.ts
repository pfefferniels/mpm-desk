/**
 * The names used here for what an MPM instruction says, and which map and collection it lives in.
 *
 * espressivo models a document as a record: every node a plain value, every attribute a field
 * that holds what the document says — `null` where it says nothing, a `Malformed` where it says
 * something unreadable. That is the right shape for a document and the wrong one for a fitter,
 * which wants to read `tempo.transitionTo` as a number or nothing. So this module keeps its own
 * vocabulary: one options type per instruction, with the attribute names of espressivo's record
 * tables, a field absent where the document says nothing, and `convert.ts` as the one place that
 * translates between the two.
 *
 * Three more things are this module's own:
 *
 * - **`Scope`.** The alignment names a part `'global'` or by index; MPM names a `<part>` by its
 *   `@number`. `scope.ts` converts.
 * - **The element names.** MPM calls the element `<tempo>` and the map it lives in `tempoMap`,
 *   and the questions here are asked in element names. {@link mapNames} is that pairing.
 * - **{@link Instruction}**, the result of a query: the options an instruction reads as, with
 *   the key it is found by again.
 */
import type {
  AccentuationTuple,
  InstructionKey,
  Normalized,
  OrnamentPoolNote,
  TemporalValue,
} from 'espressivo';
import {
  ARTICULATION_MAP,
  ARTICULATION_STYLE,
  ASYNCHRONY_MAP,
  DYNAMICS_MAP,
  METRICAL_ACCENTUATION_MAP,
  METRICAL_ACCENTUATION_STYLE,
  MOVEMENT_MAP,
  NoteOffShift,
  ORNAMENTATION_MAP,
  ORNAMENTATION_STYLE,
  RUBATO_MAP,
  TEMPO_MAP,
} from 'espressivo';

/**
 * A part can be specified as either a given part number or global. Used by the alignment and
 * the MPM alike.
 */
export type Scope = number | 'global';

/** Whether a value read from a file, where nothing is typed, is a {@link Scope}. */
export const isScope = (value: unknown): value is Scope =>
  value === 'global' || typeof value === 'number';

/** A `<tempo>`. */
interface TempoOptions {
  /** `@date`, in ticks. */
  readonly date: number;
  /** `@bpm`: a number, or a name a `<tempoDef>` resolves. */
  readonly bpm: number | string;
  /** `@transition.to`, spelled as {@link bpm} is; absent means a constant tempo. */
  readonly transitionTo?: number | string;
  /** `@meanTempoAt`; absent is the reader's linear ramp. */
  readonly meanTempoAt?: number;
  /** `@beatLength`, as a fraction of a whole note: 0.25 is a quarter note. */
  readonly beatLength: number;
  readonly id?: string;
}

/** A `<dynamics>`. */
export interface DynamicsOptions {
  readonly date: number;
  /** `@volume`: a number, or a name a `<dynamicsDef>` resolves. */
  readonly volume: number | string;
  readonly transitionTo?: number | string;
  readonly curvature?: number;
  readonly protraction?: number;
  readonly subNoteDynamics?: boolean;
  readonly id?: string;
}

/** A `<movement>`: a pedal's position, or a ramp to another. */
export interface MovementOptions {
  readonly date: number;
  readonly position?: Normalized;
  readonly transitionTo?: Normalized;
  readonly curvature?: number;
  readonly protraction?: number;
  /** `@controller`; absent, a reader takes `sustain`. */
  readonly controller?: string;
  readonly id?: string;
}

/** The modifiers an `<articulation>` and an `<articulationDef>` share. */
export interface ArticulationModifierOptions {
  readonly absoluteDuration?: number;
  readonly absoluteDurationChange?: number;
  readonly relativeDuration?: number;
  readonly absoluteDurationMs?: number;
  readonly absoluteDurationChangeMs?: number;
  readonly absoluteDelay?: number;
  readonly absoluteDelayMs?: number;
  readonly absoluteVelocity?: number;
  readonly absoluteVelocityChange?: number;
  readonly relativeVelocity?: number;
  readonly detuneCents?: number;
  readonly detuneHz?: number;
}

/** An `<articulation>`. */
interface ArticulationOptions extends ArticulationModifierOptions {
  readonly date: number;
  /** `@name.ref`: the `<articulationDef>` it names. */
  readonly nameRef: string;
  /** `@noteid`, `#`-prefixed. */
  readonly noteid?: string;
  readonly id?: string;
}

/** A `<rubato>`. Every field but the date may come from the `<rubatoDef>` it names instead. */
export interface RubatoOptions {
  readonly date: number;
  readonly nameRef?: string;
  readonly frameLength?: number;
  readonly intensity?: number;
  readonly lateStart?: number;
  readonly earlyEnd?: number;
  readonly loop?: boolean;
  readonly id?: string;
}

/** An `<ornament>`. */
export interface OrnamentOptions {
  readonly date: number;
  /** `@name.ref`: the `<ornamentDef>` in the style in scope. */
  readonly nameRef: string;
  /**
   * `@scale`, the factor on the def's dynamics gradient. Absent it is MPM's `0.0`, "no dynamics
   * effect", and a new `<ornament>` always writes it.
   */
  readonly scale?: number;
  /** `@note.order`: a v3 text verbatim, or the v2 list of ids. */
  readonly noteOrder?: string | readonly string[];
  /** `@noteid`, the principal note. */
  readonly noteid?: string;
  /** `@repetitions`; not written at the default `0`. */
  readonly repetitions?: number;
  /** The note pool, as `<note>` children in this order. */
  readonly notes?: readonly OrnamentPoolNote[];
  readonly id?: string;
}

/** An `<accentuationPattern>`. */
interface AccentuationPatternOptions {
  readonly date: number;
  /** `@name.ref`: the `<accentuationPatternDef>` it names. */
  readonly accentuationPatternDefName: string;
  readonly scale: number;
  readonly loop?: boolean;
  readonly stickToMeasures?: boolean;
  readonly id?: string;
}

/** An `<asynchrony>`. */
interface AsynchronyOptions {
  readonly date: number;
  readonly millisecondsOffset: number;
  readonly id?: string;
}

/** The options each instruction type is written from and read back into. */
export interface OptionsOfType {
  tempo: TempoOptions;
  dynamics: DynamicsOptions;
  movement: MovementOptions;
  articulation: ArticulationOptions;
  rubato: RubatoOptions;
  ornament: OrnamentOptions;
  accentuationPattern: AccentuationPatternOptions;
  asynchrony: AsynchronyOptions;
}

export type InstructionType = keyof OptionsOfType;

/**
 * What a given instruction type is written from — so a caller states the type once.
 *
 * Named from the instruction, not from the transformer that writes it — a transformer's own
 * options are a separate thing.
 */
export type InstructionOptions<K extends InstructionType> = OptionsOfType[K];

export const instructionTypes = [
  'articulation',
  'asynchrony',
  'dynamics',
  'movement',
  'ornament',
  'rubato',
  'tempo',
  'accentuationPattern',
] as const satisfies readonly InstructionType[];

/**
 * One instruction as it stands in the document: everything it says, plus where it is.
 *
 * A **snapshot**, not a live view — the result of a query, the way a row is the result of a
 * `SELECT`. The document is an immutable record, so a snapshot cannot go stale by itself being
 * written to; writing is a call (`insertInstruction`, `updateInstruction`, `removeInstruction`)
 * that replaces the document's record.
 *
 * `key` is the identity that survives the snapshot — what `updateInstruction` and
 * `removeInstruction` find the instruction by, and what the ornament draft hangs off. It is the
 * `@xml:id`, which every instruction written here carries, or the node's ref where an instruction
 * read from a file has none.
 */
export type Instruction<K extends InstructionType> = InstructionOptions<K> & {
  readonly type: K;
  readonly key: InstructionKey;
  readonly scope: Scope;
};

/** Any instruction, as a union over the types — not an intersection of all of them. */
export type AnyInstruction = { [K in InstructionType]: Instruction<K> }[InstructionType];

/** Which `<dated>` map each instruction type lives in. */
export const mapNames = {
  articulation: ARTICULATION_MAP,
  asynchrony: ASYNCHRONY_MAP,
  dynamics: DYNAMICS_MAP,
  movement: MOVEMENT_MAP,
  ornament: ORNAMENTATION_MAP,
  rubato: RUBATO_MAP,
  tempo: TEMPO_MAP,
  accentuationPattern: METRICAL_ACCENTUATION_MAP,
} as const satisfies Record<InstructionType, string>;

/**
 * `<temporalSpread>`'s `@time.unit` in the v2 spelling, and the domain a fitter measures an
 * ornament's frame in before it is written as one.
 */
export const FrameDomain = {
  Ticks: 'ticks',
  Milliseconds: 'milliseconds',
} as const;
export type FrameDomain = (typeof FrameDomain)[keyof typeof FrameDomain];

export { NoteOffShift };

/** An `<articulationDef>`: a name and the modifiers it stands for. */
export interface ArticulationDefOptions extends ArticulationModifierOptions {
  readonly name: string;
  readonly id?: string;
}

/** One `<accentuation>` of a pattern. Absent, `transitionFrom` is `value` and `transitionTo` is `transitionFrom`. */
export interface AccentuationOptions {
  readonly beat: number;
  readonly value: number;
  readonly transitionFrom?: number;
  readonly transitionTo?: number;
  readonly id?: string;
}

/** An `<accentuationPatternDef>`: a name, its length in beats, and its accentuations by beat. */
export interface AccentuationPatternDefOptions {
  readonly name: string;
  /** `@length`, in beats. Absent, MPM's `4`. */
  readonly length?: number;
  readonly accentuations: readonly AccentuationOptions[];
}

/**
 * An `<ornamentDef>`'s `<temporalSpread>`.
 *
 * A v2 frame states `frameStart` and `frameLength` as numbers in `frameDomain`; a v3 frame states
 * `frameOffset` and `frameLength` as temporal values, each in the domain its own unit names. A
 * spread is one or the other: {@link isV3Spread} tells them apart, and `spreadFrameOf` reads
 * either as the frame the renderer performs.
 */
export type TemporalSpreadOptions = V2SpreadOptions | V3SpreadOptions;

interface SpreadCommon {
  /** `@intensity`. Absent, `1`. */
  readonly intensity?: number;
  /** `@noteoff.shift`. Absent, `false`. */
  readonly noteOffShift?: NoteOffShift;
  readonly id?: string;
}

export interface V2SpreadOptions extends SpreadCommon {
  readonly format: 'v2';
  /** `@frame.start`. Absent, `0`. */
  readonly frameStart?: number;
  /** `@frameLength`. Absent, `0`. */
  readonly frameLength?: number;
  /** `@time.unit`. Absent, ticks. */
  readonly frameDomain?: FrameDomain;
}

export interface V3SpreadOptions extends SpreadCommon {
  readonly format: 'v3';
  /** `@frame.offset`, in the domain its unit names. */
  readonly frameOffset: TemporalValue;
  /** `@frameLength`, in the domain its unit names. */
  readonly frameLength: TemporalValue;
}

const isV3Spread = (spread: TemporalSpreadOptions): spread is V3SpreadOptions =>
  spread.format === 'v3';

/** A spread's frame as the renderer performs it: where it starts and how long it is. */
interface SpreadFrameValues {
  readonly offset: TemporalValue;
  readonly length: TemporalValue;
}

/**
 * The frame a spread performs: a v3 frame as stated, a v2 frame's two numbers in its one domain,
 * an absent bound `0`.
 */
export const spreadFrameOf = (spread: TemporalSpreadOptions): SpreadFrameValues => {
  if (isV3Spread(spread)) return { offset: spread.frameOffset, length: spread.frameLength };
  const domain = spread.frameDomain === FrameDomain.Milliseconds ? 'milliseconds' : 'ticks';
  return {
    offset: { value: spread.frameStart ?? 0, domain },
    length: { value: spread.frameLength ?? 0, domain },
  };
};

/** An `<ornamentDef>`'s `<dynamicsGradient>`. Absent, `transitionFrom` is `0` and `transitionTo` is `transitionFrom`. */
export interface DynamicsGradientOptions {
  readonly transitionFrom?: number;
  readonly transitionTo?: number;
  readonly id?: string;
}

/** An `<ornamentDef>`: a name, and the spread and the gradient it performs, either absent. */
export interface OrnamentDefOptions {
  readonly name: string;
  readonly temporalSpread?: TemporalSpreadOptions;
  readonly dynamicsGradient?: DynamicsGradientOptions;
  readonly id?: string;
}

/** The definition each definition type is written from and read back into. */
export interface DefOfType {
  articulationDef: ArticulationDefOptions;
  ornamentDef: OrnamentDefOptions;
  accentuationPatternDef: AccentuationPatternDefOptions;
}

export type DefinitionType = keyof DefOfType;
export type DefOf<T extends DefinitionType> = DefOfType[T];

/** The `<header>` collection each definition type is kept in. */
export const styleCollections = {
  articulationDef: ARTICULATION_STYLE,
  ornamentDef: ORNAMENTATION_STYLE,
  accentuationPatternDef: METRICAL_ACCENTUATION_STYLE,
} as const satisfies Record<DefinitionType, string>;

/** A `<style>` switch: which `<styleDef>` is in force from a date. */
export interface Style {
  'xml:id': string;
  date: number;
  'name.ref': string;
  defaultArticulation?: string;
}

/**
 * The `<styleDef>` every definition written here goes into. No more than one style per
 * collection is ever written, and the `<style>` switches emitted all name this one.
 */
export const DEFAULT_STYLE_NAME = 'performance_style';

/** An accentuation as the renderer reads it: beat, value, and the transition's two ends. */
export type { AccentuationTuple };
