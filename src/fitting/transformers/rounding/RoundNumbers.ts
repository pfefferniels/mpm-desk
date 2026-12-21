import type { Mpm } from '../../instructions/index';
import { Alignment } from '../../alignment';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface RoundNumbersOptions extends TransformationOptions {}

/** Digits kept after the decimal point, for every attribute, dates included. */
// [knowledge] Do not lower: `@meanTempoAt` error accumulates over a whole tempo segment, and two
// places already shift onsets audibly.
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
 * The fields that carry a measured quantity, by record node kind. Any other field, such as a
 * part's `@number` or `@midi.channel`, is a reference or label that rounding would break.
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
 * where it is not a number (absent, malformed, or a name) or rounding does not change it.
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
 * The subtree with every measured field rounded, collecting into `restated` the `xml:id` of each
 * node whose numbers moved. A subtree in which nothing moved is returned as the same object.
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
 * Rounds every measured attribute in the document to {@link DECIMALS} places. Takes no options;
 * `buildChain` puts one at the end of every chain. Answerable for nothing it rounds
 * ({@link disowned}).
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
    // [knowledge] Round dates too, but never snap them to ticks: MPM dates are real-valued.
    // Rounding is monotone, so every map stays in date order.
    mpm.record = roundSubtree(mpm.record, this.restated) as Mpm['record'];
  }

  protected override disowned(): readonly string[] {
    return this.restated;
  }
}
