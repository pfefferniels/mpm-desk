/**
 * Between espressivo's record nodes and the options this module reads and writes.
 *
 * A record field says what the document says: a value, `null` where the attribute is absent, or
 * a `Malformed` where its text does not read. An options field is a value or absent. Reading,
 * `null` and `Malformed` both become absent: nothing here writes a malformed value, and a document
 * that holds one says nothing a fitter could use. Writing, absent becomes `null`, which espressivo
 * writes as no attribute.
 *
 * Every function here is total over what it is given and touches no document; `read.ts` and
 * `styles.ts` decide what is read and where it is written.
 */
import {
  isMalformed,
  type AccentuationPatternDefRecord,
  type AccentuationPatternRecord,
  type AccentuationRecord,
  type ArticulationDefRecord,
  type ArticulationRecord,
  type AsynchronyRecord,
  type DynamicsGradientRecord,
  type DynamicsRecord,
  type Malformed,
  type InstructionKey,
  type InstructionRecord,
  type MovementRecord,
  type OrnamentDefRecord,
  type OrnamentPitchSpec,
  type OrnamentPoolNote,
  type OrnamentRecord,
  type PoolNoteRecord,
  type RubatoRecord,
  type StyleSwitchRecord,
  type TempoRecord,
  type TemporalDomain,
  type TemporalSpreadRecord,
  type TemporalText,
  type TemporalValue,
  type WrittenSuffix,
} from 'espressivo';
import {
  FrameDomain,
  NoteOffShift,
  type AccentuationOptions,
  type AccentuationTuple,
  type AccentuationPatternDefOptions,
  type ArticulationDefOptions,
  type ArticulationModifierOptions,
  type DynamicsGradientOptions,
  type InstructionOptions,
  type InstructionType,
  type OrnamentDefOptions,
  type Style,
  type TemporalSpreadOptions,
} from './types';

/** A field's value, or undefined where the document says nothing readable. */
const value = <F>(field: F | undefined): Exclude<F, Malformed | null> | undefined =>
  field === null || field === undefined || isMalformed(field)
    ? undefined
    : (field as Exclude<F, Malformed | null>);

/** An option as a field: absent is `null`, which is written as no attribute. */
const field = <V>(option: V | undefined): V | null => (option === undefined ? null : option);

/**
 * `{ key: value }` where the value is there, `{}` where it is not — so a read options object
 * carries no key for what the document does not say.
 */
const present = <K extends string, V>(key: K, v: V | undefined): { [P in K]?: V } =>
  (v === undefined ? {} : { [key]: v }) as { [P in K]?: V };

// ── instructions: options to record ─────────────────────────────────────────────────────────

const modifierFields = (options: ArticulationModifierOptions) => ({
  absoluteDuration: field(options.absoluteDuration),
  absoluteDurationChange: field(options.absoluteDurationChange),
  relativeDuration: field(options.relativeDuration),
  absoluteDurationMs: field(options.absoluteDurationMs),
  absoluteDurationChangeMs: field(options.absoluteDurationChangeMs),
  absoluteDelay: field(options.absoluteDelay),
  absoluteDelayMs: field(options.absoluteDelayMs),
  absoluteVelocity: field(options.absoluteVelocity),
  absoluteVelocityChange: field(options.absoluteVelocityChange),
  relativeVelocity: field(options.relativeVelocity),
  detuneCents: field(options.detuneCents),
  detuneHz: field(options.detuneHz),
});

const PITCH_FIELD = {
  midi: 'midiPitch',
  chromatic: 'intervalChromatic',
  diatonic: 'intervalDiatonic',
} as const satisfies Record<OrnamentPitchSpec['kind'], keyof PoolNoteRecord>;

const poolNoteRecord = (note: OrnamentPoolNote): PoolNoteRecord => ({
  kind: 'note',
  ref: null,
  id: note.id,
  midiPitch: null,
  intervalChromatic: null,
  intervalDiatonic: null,
  [PITCH_FIELD[note.pitchSpec.kind]]: note.pitchSpec.value,
});

/** The record node a new instruction of `type` is written as. */
const TO_RECORD: {
  readonly [K in InstructionType]: (options: InstructionOptions<K>) => InstructionRecord;
} = {
  tempo: (o): TempoRecord => ({
    kind: 'tempo',
    ref: null,
    date: field(o.date),
    bpm: o.bpm,
    transitionTo: field(o.transitionTo),
    meanTempoAt: field(o.meanTempoAt),
    beatLength: o.beatLength,
    id: field(o.id),
  }),
  dynamics: (o): DynamicsRecord => ({
    kind: 'dynamics',
    ref: null,
    date: field(o.date),
    volume: o.volume,
    transitionTo: field(o.transitionTo),
    curvature: field(o.curvature),
    protraction: field(o.protraction),
    subNoteDynamics: field(o.subNoteDynamics),
    id: field(o.id),
  }),
  movement: (o): MovementRecord => ({
    kind: 'movement',
    ref: null,
    date: field(o.date),
    position: field(o.position),
    transitionTo: field(o.transitionTo),
    curvature: field(o.curvature),
    protraction: field(o.protraction),
    controller: field(o.controller),
    id: field(o.id),
  }),
  articulation: (o): ArticulationRecord => ({
    kind: 'articulation',
    ref: null,
    date: field(o.date),
    nameRef: o.nameRef,
    noteid: field(o.noteid),
    ...modifierFields(o),
    id: field(o.id),
  }),
  rubato: (o): RubatoRecord => ({
    kind: 'rubato',
    ref: null,
    date: field(o.date),
    nameRef: field(o.nameRef),
    frameLength: field(o.frameLength),
    intensity: field(o.intensity),
    lateStart: field(o.lateStart),
    earlyEnd: field(o.earlyEnd),
    loop: field(o.loop),
    id: field(o.id),
  }),
  ornament: (o): OrnamentRecord => ({
    kind: 'ornament',
    ref: null,
    date: field(o.date),
    nameRef: o.nameRef,
    noteid: field(o.noteid),
    scale: field(o.scale),
    noteOrder: field(o.noteOrder),
    repetitions: field(o.repetitions),
    id: field(o.id),
    notes: (o.notes ?? []).map(poolNoteRecord),
  }),
  accentuationPattern: (o): AccentuationPatternRecord => ({
    kind: 'accentuationPattern',
    ref: null,
    date: field(o.date),
    accentuationPatternDefName: o.accentuationPatternDefName,
    scale: o.scale,
    loop: field(o.loop),
    stickToMeasures: field(o.stickToMeasures),
    id: field(o.id),
  }),
  asynchrony: (o): AsynchronyRecord => ({
    kind: 'asynchrony',
    ref: null,
    date: field(o.date),
    millisecondsOffset: o.millisecondsOffset,
    id: field(o.id),
  }),
};

/** The record node a new instruction is written as. */
export const toRecord = <K extends InstructionType>(
  type: K,
  options: InstructionOptions<K>,
): InstructionRecord => TO_RECORD[type](options);

/** What names an instruction node: its `@xml:id`, or the ref of the element it was read from. */
export const keyOfNode = (node: InstructionRecord): InstructionKey | null => node.id ?? node.ref;

/**
 * An entry's date as the renderer reads it: `parseFloat` of what `@date` says, NaN where that is
 * not a number; null where there is no `@date`, which the renderer passes over.
 */
export const dateOfNode = (node: InstructionRecord): number | null =>
  node.date === null ? null : isMalformed(node.date) ? parseFloat(node.date.malformed) : node.date;

/**
 * `node` with what `patch` names set: a field it carries as a value to that value, one it
 * carries as `undefined` to absent. Every field it does not name stays as the node has it, a
 * malformed one included; a key that is no field of the node — a snapshot's `type`, `key` and
 * `scope`, a fitter's working field — is not written.
 */
export const patchRecord = <K extends InstructionType>(
  node: InstructionRecord,
  patch: Partial<InstructionOptions<K>>,
): InstructionRecord => {
  const fields: Record<string, unknown> = {};
  for (const [key, option] of Object.entries(patch)) {
    if (!(key in node) || key === 'kind' || key === 'ref') continue;
    fields[key] =
      key === 'notes'
        ? ((option ?? []) as readonly OrnamentPoolNote[]).map(poolNoteRecord)
        : field(option);
  }
  return { ...node, ...fields } as InstructionRecord;
};

/**
 * Whether two record nodes say the same thing: every field and child alike, whatever element
 * either was read from. O(1) for a node a write did not reach, which is the same object.
 */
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

// ── instructions: record to options ─────────────────────────────────────────────────────────

const modifierOptions = (r: ArticulationRecord | ArticulationDefRecord) => ({
  ...present('absoluteDuration', value(r.absoluteDuration)),
  ...present('absoluteDurationChange', value(r.absoluteDurationChange)),
  ...present('relativeDuration', value(r.relativeDuration)),
  ...present('absoluteDurationMs', value(r.absoluteDurationMs)),
  ...present('absoluteDurationChangeMs', value(r.absoluteDurationChangeMs)),
  ...present('absoluteDelay', value(r.absoluteDelay)),
  ...present('absoluteDelayMs', value(r.absoluteDelayMs)),
  ...present('absoluteVelocity', value(r.absoluteVelocity)),
  ...present('absoluteVelocityChange', value(r.absoluteVelocityChange)),
  ...present('relativeVelocity', value(r.relativeVelocity)),
  ...present('detuneCents', value(r.detuneCents)),
  ...present('detuneHz', value(r.detuneHz)),
});

/**
 * A pool note's pitch: the first of `midi.pitch`, `interval.chromatic` and `interval.diatonic` it
 * states, or a chromatic `0` where it states none. Null where the stated one does not read, or
 * the note has no `xml:id` for `@note.order` to name it by — the renderer skips such a note.
 */
const poolNote = (note: PoolNoteRecord): OrnamentPoolNote | null => {
  if (note.id === null) return null;
  for (const kind of ['midi', 'chromatic', 'diatonic'] as const) {
    const stated = note[PITCH_FIELD[kind]];
    if (stated === null) continue;
    const pitch = value(stated);
    return pitch === undefined || !Number.isFinite(pitch)
      ? null
      : { id: note.id, pitchSpec: { kind, value: pitch } };
  }
  return { id: note.id, pitchSpec: { kind: 'chromatic', value: 0 } };
};

/** MPM's `@scale` on an `<ornament>` that states none: no dynamics effect. */
const DEFAULT_ORNAMENT_SCALE = 0;

/**
 * What an instruction node reads as, or null where it is not an instruction of `type` or lacks
 * what one must state: a `<tempo>` its `@bpm` and `@beatLength`, a `<dynamics>` its `@volume`,
 * an `<articulation>` and an `<ornament>` their `@name.ref`, an `<accentuationPattern>` its
 * `@name.ref` and `@scale`, an `<asynchrony>` its `@milliseconds.offset`.
 *
 * @param date the entry's date, as the map orders it
 */
export const fromRecord = <K extends InstructionType>(
  type: K,
  node: InstructionRecord,
  date: number,
): InstructionOptions<K> | null => {
  const read = readOptions(node, date);
  return read !== null && read.type === type ? (read.options as InstructionOptions<K>) : null;
};

type ReadOptions = { [K in InstructionType]: { type: K; options: InstructionOptions<K> } }[InstructionType];

const readOptions = (node: InstructionRecord, date: number): ReadOptions | null => {
  const id = present('id', value(node.id));
  switch (node.kind) {
    case 'tempo': {
      const bpm = value(node.bpm);
      const beatLength = value(node.beatLength);
      if (bpm === undefined || beatLength === undefined) return null;
      return {
        type: 'tempo',
        options: {
          date,
          bpm,
          ...present('transitionTo', value(node.transitionTo)),
          ...present('meanTempoAt', value(node.meanTempoAt)),
          beatLength,
          ...id,
        },
      };
    }
    case 'dynamics': {
      const volume = value(node.volume);
      if (volume === undefined) return null;
      return {
        type: 'dynamics',
        options: {
          date,
          volume,
          ...present('transitionTo', value(node.transitionTo)),
          ...present('curvature', value(node.curvature)),
          ...present('protraction', value(node.protraction)),
          ...present('subNoteDynamics', value(node.subNoteDynamics)),
          ...id,
        },
      };
    }
    case 'movement':
      return {
        type: 'movement',
        options: {
          date,
          ...present('position', value(node.position)),
          ...present('transitionTo', value(node.transitionTo)),
          ...present('curvature', value(node.curvature)),
          ...present('protraction', value(node.protraction)),
          ...present('controller', value(node.controller)),
          ...id,
        },
      };
    case 'articulation': {
      const nameRef = value(node.nameRef);
      if (nameRef === undefined) return null;
      return {
        type: 'articulation',
        options: {
          date,
          nameRef,
          ...present('noteid', value(node.noteid)),
          ...modifierOptions(node),
          ...id,
        },
      };
    }
    case 'rubato':
      return {
        type: 'rubato',
        options: {
          date,
          ...present('nameRef', value(node.nameRef)),
          ...present('frameLength', value(node.frameLength)),
          ...present('intensity', value(node.intensity)),
          ...present('lateStart', value(node.lateStart)),
          ...present('earlyEnd', value(node.earlyEnd)),
          ...present('loop', value(node.loop)),
          ...id,
        },
      };
    case 'ornament': {
      const nameRef = value(node.nameRef);
      if (nameRef === undefined) return null;
      const notes = node.notes.map(poolNote).filter((note) => note !== null);
      return {
        type: 'ornament',
        options: {
          date,
          nameRef,
          scale: value(node.scale) ?? DEFAULT_ORNAMENT_SCALE,
          ...present('noteOrder', value(node.noteOrder)),
          ...present('noteid', value(node.noteid)),
          ...present('repetitions', value(node.repetitions)),
          ...present('notes', notes.length === 0 ? undefined : notes),
          ...id,
        },
      };
    }
    case 'accentuationPattern': {
      const accentuationPatternDefName = value(node.accentuationPatternDefName);
      const scale = value(node.scale);
      if (accentuationPatternDefName === undefined || scale === undefined) return null;
      return {
        type: 'accentuationPattern',
        options: {
          date,
          accentuationPatternDefName,
          scale,
          ...present('loop', value(node.loop)),
          ...present('stickToMeasures', value(node.stickToMeasures)),
          ...id,
        },
      };
    }
    case 'asynchrony': {
      const millisecondsOffset = value(node.millisecondsOffset);
      if (millisecondsOffset === undefined) return null;
      return { type: 'asynchrony', options: { date, millisecondsOffset, ...id } };
    }
    default:
      return null;
  }
};

// ── style switches ──────────────────────────────────────────────────────────────────────────

/** The record a new `<style>` switch is written as. */
export const styleRecord = (style: Style): StyleSwitchRecord => ({
  kind: 'style',
  ref: null,
  date: field(style.date),
  nameRef: style['name.ref'],
  defaultArticulation: field(style.defaultArticulation),
  id: style['xml:id'],
});

/** What a `<style>` switch reads as. */
export const styleOf = (node: StyleSwitchRecord): Style => ({
  'xml:id': value(node.id) ?? '',
  date: value(node.date) ?? 0,
  'name.ref': value(node.nameRef) ?? '',
  ...present('defaultArticulation', value(node.defaultArticulation)),
});

// ── definitions ─────────────────────────────────────────────────────────────────────────────

export const articulationDefRecord = (def: ArticulationDefOptions): ArticulationDefRecord => ({
  kind: 'articulationDef',
  ref: null,
  name: def.name,
  ...modifierFields(def),
  id: field(def.id),
});

export const articulationDefOf = (record: ArticulationDefRecord): ArticulationDefOptions => ({
  name: value(record.name) ?? '',
  ...modifierOptions(record),
  ...present('id', value(record.id)),
});

const accentuationRecord = (accentuation: AccentuationOptions): AccentuationRecord => ({
  kind: 'accentuation',
  ref: null,
  beat: accentuation.beat,
  value: accentuation.value,
  transitionFrom: field(accentuation.transitionFrom),
  transitionTo: field(accentuation.transitionTo),
  id: field(accentuation.id),
});

/**
 * The record of an `<accentuationPatternDef>`, its accentuations ordered by beat as a reader
 * orders them: each after every one on the same beat or an earlier one.
 */
export const accentuationPatternDefRecord = (
  def: AccentuationPatternDefOptions,
): AccentuationPatternDefRecord => ({
  kind: 'accentuationPatternDef',
  ref: null,
  name: def.name,
  length: field(def.length),
  accentuations: def.accentuations
    .map((accentuation, index) => ({ accentuation, index }))
    .sort((a, b) => a.accentuation.beat - b.accentuation.beat || a.index - b.index)
    .map(({ accentuation }) => accentuationRecord(accentuation)),
});

/** MPM's `@length` on an `<accentuationPatternDef>` that states none, in beats. */
export const DEFAULT_PATTERN_LENGTH = 4;

export const accentuationPatternDefOf = (
  record: AccentuationPatternDefRecord,
): AccentuationPatternDefOptions => ({
  name: value(record.name) ?? '',
  ...present('length', value(record.length)),
  accentuations: record.accentuations.flatMap((accentuation): AccentuationOptions[] => {
    const beat = value(accentuation.beat);
    if (beat === undefined) return [];
    return [
      {
        beat,
        value: value(accentuation.value) ?? 0,
        ...present('transitionFrom', value(accentuation.transitionFrom)),
        ...present('transitionTo', value(accentuation.transitionTo)),
        ...present('id', value(accentuation.id)),
      },
    ];
  })
    // By beat, ties in document order, as the renderer reads them.
    .sort((a, b) => a.beat - b.beat),
});

/**
 * A pattern's accentuations as the renderer reads them: by beat, each with its value and the two
 * ends of its transition — `@transition.from` the value where absent, `@transition.to` the
 * `@transition.from` where absent.
 */
export const accentuationTuplesOf = (def: AccentuationPatternDefOptions): AccentuationTuple[] =>
  def.accentuations.map(({ beat, value: level, transitionFrom, transitionTo }) => {
    const from = transitionFrom ?? level;
    return [beat, level, from, transitionTo ?? from];
  });

/** A temporal value's unit as `@frame.offset` and `@frameLength` spell it. */
const SUFFIX = {
  ticks: 'ticks',
  milliseconds: 'ms',
  relative: '%',
} as const satisfies Record<TemporalDomain, string>;

const DOMAIN_OF_SUFFIX: Readonly<Record<WrittenSuffix, TemporalDomain | undefined>> = {
  '': undefined,
  ticks: 'ticks',
  ms: 'milliseconds',
  '%': 'relative',
};

const temporalText = (temporal: TemporalValue): TemporalText => ({
  value: temporal.value,
  suffix: SUFFIX[temporal.domain],
});

const isNoteOffShift = (text: string): text is NoteOffShift =>
  (Object.values(NoteOffShift) as string[]).includes(text);

/** `<temporalSpread>`'s `@noteoff.shift`, written only where it is not MPM's `false`. */
const noteOffShiftField = (shift: NoteOffShift | undefined): string | null =>
  shift === undefined || shift === NoteOffShift.False ? null : shift;

/**
 * The record of a `<temporalSpread>`, written as 0.13's `TemporalSpread.generateXML` wrote one:
 * a v3 frame with both bounds and their units, a v2 frame with only the bounds that are not `0`
 * and `@time.unit` only for milliseconds; `@intensity` only where it is not `1`.
 */
const temporalSpreadRecord = (spread: TemporalSpreadOptions): TemporalSpreadRecord => {
  const common = {
    kind: 'temporalSpread',
    ref: null,
    intensity: spread.intensity === undefined || spread.intensity === 1 ? null : spread.intensity,
    noteoffShift: noteOffShiftField(spread.noteOffShift),
    alignment: null,
    id: field(spread.id),
  } as const;
  if (spread.format === 'v3') {
    return {
      ...common,
      frameStart: null,
      frameOffset: temporalText(spread.frameOffset),
      frameLength: temporalText(spread.frameLength),
      timeUnit: null,
    };
  }
  const start = spread.frameStart ?? 0;
  const length = Math.max(0, spread.frameLength ?? 0);
  return {
    ...common,
    frameStart: start === 0 ? null : { value: start, suffix: '' },
    frameOffset: null,
    frameLength: length === 0 ? null : { value: length, suffix: '' },
    timeUnit: spread.frameDomain === FrameDomain.Milliseconds ? FrameDomain.Milliseconds : null,
  };
};

/** The domain a v3 bound written without a unit is in: the element's `@time.unit`, else ticks. */
const fallbackDomain = (timeUnit: string | null): TemporalDomain =>
  timeUnit === 'milliseconds' ? 'milliseconds' : timeUnit === 'relative' ? 'relative' : 'ticks';

const DEFAULT_V3_OFFSET: TemporalValue = { value: 0, domain: 'ticks' };
const DEFAULT_V3_LENGTH: TemporalValue = { value: 100, domain: 'relative' };

const boundOf = (
  text: TemporalText | undefined,
  fallback: TemporalDomain,
): TemporalValue | undefined =>
  text === undefined || !Number.isFinite(text.value)
    ? undefined
    : { value: text.value, domain: DOMAIN_OF_SUFFIX[text.suffix] ?? fallback };

/**
 * What a `<temporalSpread>` reads as. v3 where it states `@frame.offset` or writes a bound with a
 * unit, v2 otherwise — the test 0.13's `TemporalSpread` made.
 */
const temporalSpreadOf = (record: TemporalSpreadRecord): TemporalSpreadOptions => {
  const start = value(record.frameStart);
  const offset = value(record.frameOffset);
  const length = value(record.frameLength);
  const timeUnit = value(record.timeUnit) ?? null;
  const shift = value(record.noteoffShift);
  const common = {
    ...present('intensity', value(record.intensity)),
    ...present('noteOffShift', shift !== undefined && isNoteOffShift(shift) ? shift : undefined),
    ...present('id', value(record.id)),
  };
  const v3 = offset !== undefined || start?.suffix || length?.suffix;
  if (v3) {
    const fallback = fallbackDomain(timeUnit);
    const frameLength = boundOf(length, fallback) ?? DEFAULT_V3_LENGTH;
    return {
      format: 'v3',
      frameOffset: boundOf(offset ?? start, fallback) ?? DEFAULT_V3_OFFSET,
      frameLength:
        frameLength.value < 0 ? { value: 0, domain: frameLength.domain } : frameLength,
      ...common,
    };
  }
  return {
    format: 'v2',
    ...present('frameStart', start?.value),
    ...present('frameLength', length === undefined ? undefined : Math.max(0, length.value)),
    ...present(
      'frameDomain',
      timeUnit === FrameDomain.Milliseconds ? FrameDomain.Milliseconds : undefined,
    ),
    ...common,
  };
};

/**
 * The record of a `<dynamicsGradient>`, written as 0.13's `DynamicsGradient.generateXML` wrote
 * one: `@transition.from` only where it is not `0`, `@transition.to` only where it differs.
 */
const dynamicsGradientRecord = (gradient: DynamicsGradientOptions): DynamicsGradientRecord => {
  const from = gradient.transitionFrom ?? 0;
  const to = gradient.transitionTo ?? from;
  return {
    kind: 'dynamicsGradient',
    ref: null,
    transitionFrom: from === 0 ? null : from,
    transitionTo: to === from ? null : to,
    id: field(gradient.id),
  };
};

const dynamicsGradientOf = (record: DynamicsGradientRecord): DynamicsGradientOptions => ({
  ...present('transitionFrom', value(record.transitionFrom)),
  ...present('transitionTo', value(record.transitionTo)),
  ...present('id', value(record.id)),
});

export const ornamentDefRecord = (def: OrnamentDefOptions): OrnamentDefRecord => ({
  kind: 'ornamentDef',
  ref: null,
  name: def.name,
  alignment: null,
  id: field(def.id),
  temporalSpreads: def.temporalSpread ? [temporalSpreadRecord(def.temporalSpread)] : [],
  dynamicsGradients: def.dynamicsGradient ? [dynamicsGradientRecord(def.dynamicsGradient)] : [],
});

/** What an `<ornamentDef>` reads as: the last spread and the last gradient, as the renderer takes them. */
export const ornamentDefOf = (record: OrnamentDefRecord): OrnamentDefOptions => {
  const spread = record.temporalSpreads.at(-1);
  const gradient = record.dynamicsGradients.at(-1);
  return {
    name: value(record.name) ?? '',
    ...present('temporalSpread', spread && temporalSpreadOf(spread)),
    ...present('dynamicsGradient', gradient && dynamicsGradientOf(gradient)),
    ...present('id', value(record.id)),
  };
};
