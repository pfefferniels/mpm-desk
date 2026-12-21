import type { Mpm } from '../../instructions/index';
import { Alignment } from '../../alignment';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface RoundNumbersOptions extends TransformationOptions {}

/**
 * Digits kept after the decimal point. One figure for every attribute, dates included.
 *
 * Four rather than the two a `bpm` wants to read at, and the reason is measured. Rounding the
 * shipped reconstruction and rendering it against the same document unrounded:
 *
 *     places   largest onset shift   largest change in a gap between two onsets
 *          2             62.92 ms                                     11.75 ms
 *          3              7.55 ms                                      1.05 ms
 *          4              0.44 ms                                      0.17 ms
 *
 * Two places is not a uniform loss: four significant figures on a `@bpm` of 59 and two on a
 * `@meanTempoAt` of 0.57. `@meanTempoAt` shapes the elapsed time of a whole tempo segment, so its
 * error integrates along the piece rather than being spent on one note, and it alone accounts for
 * 60.3 ms of the 62.9. `@lateStart` fares worse: two places turn 0.00129 into nothing.
 *
 * At four places nothing audible survives, 0.44 ms against a JND of some tens of milliseconds,
 * and the document still reads in numbers a person can repeat.
 */
const DECIMALS = 4;

/** The modifiers MPM lets an `<articulation>` carry, and an `<articulationDef>` name. */
const ARTICULATION_MODIFIERS = [
  'absoluteDuration',
  'absoluteDurationChange',
  'absoluteDurationMs',
  'absoluteDurationChangeMs',
  'relativeDuration',
  'absoluteDelay',
  'absoluteDelayMs',
  'absoluteVelocity',
  'relativeVelocity',
  'absoluteVelocityChange',
  'detuneCents',
  'detuneHz',
] as const;

/**
 * The fields that carry a measured quantity, by the kind of record node carrying them.
 *
 * An allow-list rather than "any field that holds a number", and node-qualified rather than by
 * field name alone. MPM writes plenty of numbers that are not measurements — a part's `@number`,
 * `@midi.channel`, `@pulsesPerQuarter` — and rounding a reference is not a loss of precision, it
 * is a broken document. `@volume` and `@bpm` may hold the name of a definition instead of a
 * number, and a name is left as it is.
 *
 * The vocabulary is what this application's transformers write, which is the whole of what can
 * reach here: `runFit` builds the document from `createMpm()` and never parses a foreign one.
 * A field missing from this table is left as it stands. `@frame.offset` and `@frameLength` of a
 * `<temporalSpread>` carry their unit, which stays as written.
 */
const MEASURED: Readonly<Record<string, readonly string[] | undefined>> = {
  tempo: ['date', 'bpm', 'transitionTo', 'beatLength', 'meanTempoAt'],
  dynamics: ['date', 'volume', 'transitionTo', 'curvature', 'protraction'],
  movement: ['date', 'position', 'transitionTo', 'curvature', 'protraction'],
  rubato: ['date', 'frameLength', 'intensity', 'lateStart', 'earlyEnd'],
  articulation: ['date', ...ARTICULATION_MODIFIERS],
  articulationDef: ARTICULATION_MODIFIERS,
  ornament: ['date', 'scale'],
  temporalSpread: ['frameOffset', 'frameLength', 'intensity'],
  dynamicsGradient: ['transitionFrom', 'transitionTo'],
  accentuationPattern: ['date', 'scale'],
  accentuationPatternDef: ['length'],
  accentuation: ['beat', 'value', 'transitionFrom', 'transitionTo'],
  asynchrony: ['date', 'millisecondsOffset'],
  style: ['date'],
};

/** A number as it should read once rounded, or `undefined` where rounding leaves it as it is. */
const roundedNumber = (value: number): number | undefined => {
  if (!Number.isFinite(value)) return undefined;
  const rounded = Number(value.toFixed(DECIMALS));
  return rounded === value ? undefined : rounded;
};

/**
 * A field as it should read once rounded, or `undefined` where it is to be left as it stands:
 * where it is not a number — absent, malformed, or a name — and where rounding does not change
 * it, so that an already-round document comes out the same.
 */
const roundedField = (field: unknown): unknown => {
  if (typeof field === 'number') return roundedNumber(field);
  // A number with its unit: a `TemporalText`.
  if (typeof field === 'object' && field !== null && 'suffix' in field && 'value' in field) {
    const { value } = field;
    if (typeof value !== 'number') return undefined;
    const rounded = roundedNumber(value);
    return rounded === undefined ? undefined : { ...field, value: rounded };
  }
  return undefined;
};

const isRecordNode = (value: unknown): value is Record<string, unknown> & { kind: string } =>
  typeof value === 'object' && value !== null && 'kind' in value;

/**
 * The subtree with every measured field rounded, and the `xml:id` of each node whose numbers
 * moved collected into `restated`. A subtree in which nothing moved is the one given, so the
 * diff in `AbstractTransformer.run` sees no change there.
 */
const roundSubtree = (value: unknown, restated: string[]): unknown => {
  if (Array.isArray(value)) {
    const rounded = value.map((child: unknown) => roundSubtree(child, restated));
    return rounded.some((child, index) => child !== value[index]) ? rounded : value;
  }
  if (!isRecordNode(value)) return value;

  let next: Record<string, unknown> | null = null;
  for (const name of MEASURED[value.kind] ?? []) {
    const rounded = roundedField(value[name]);
    if (rounded === undefined) continue;
    next ??= { ...value };
    next[name] = rounded;
  }
  if (next && typeof value.id === 'string') restated.push(value.id);

  for (const [key, child] of Object.entries(value)) {
    if (!Array.isArray(child) && !isRecordNode(child)) continue;
    const rounded = roundSubtree(child, restated);
    if (rounded === child) continue;
    next ??= { ...value };
    next[key] = rounded;
  }
  return next ?? value;
};

/**
 * Round every measured attribute in the document.
 *
 * A fitted MPM says `bpm="59.15049362182617"` where the recording knows a note's onset to a
 * millisecond. The long tail is the solver talking to itself, and MPM's premise is that a
 * performance is composed of simple statements, so the last thing a run does is write numbers a
 * reader could repeat.
 *
 * Measured over the shipped reconstruction by rendering before and after: the largest onset moves
 * by 0.44 ms, the largest note end by 0.44 ms, the largest velocity by 0.003 of a MIDI step, and
 * nothing reorders. {@link DECIMALS} says why four places and not two.
 *
 * Dates are rounded like everything else rather than snapped to whole ticks, which the same
 * measurement says would cost nothing (0.013 ms on top). An MPM date is real-valued by design:
 * 198 of this document's 200 `<movement>`s sit between ticks, because that is where the pedal
 * moved. Cutting digits states how precisely the document knows a number; moving a pedal onto the
 * grid states something about the performance.
 *
 * **No desk offers this.** `buildChain` puts one at the end of every chain, on the same footing
 * as `TranslatePhysicalTimeToTicks`: where it goes is not the user's to pick, it takes no options
 * and no scope, and a document is not made worse by having run it.
 *
 * It is answerable for nothing. Rounding changes the text of nearly every instruction, so the
 * diff in `AbstractTransformer.run` would credit this call with the whole document, where what it
 * did is restate what other calls decided. Hence {@link disowned}.
 */
export class RoundNumbers extends AbstractTransformer<RoundNumbersOptions> {
  readonly name = 'RoundNumbers';
  requires = [];

  private restated: string[] = [];

  constructor() {
    super({});
  }

  range(): undefined {
    return undefined;
  }

  protected transform(_msm: Alignment, mpm: Mpm): void {
    this.restated = [];
    // Rounding is monotone, so no entry passes another and every map stays in date order.
    mpm.record = roundSubtree(mpm.record, this.restated) as Mpm['record'];
  }

  protected override disowned(): readonly string[] {
    return this.restated;
  }
}
