import { InsertMetricalAccentuation, MergeMetricalAccentuations } from './accentuation/index';
import { InsertArticulation, MakeDefaultArticulation } from './articulation/index';
import { StylizeArticulation } from './articulation/StylizeArticulation';
import { MakeChoice } from './choice/MakeChoice';
import { InsertDynamics } from './dynamics/index';
import { Describe } from './description/index';
import { Take } from './take/index';
import { InsertMetadata } from './metadata/index';
import { Modify } from './modification/Modify';
import { CorrectPedal } from './modification/CorrectPedal';
import {
  InsertTemporalSpread,
  InsertDynamicsGradient,
  StylizeOrnamentation,
} from './ornamentation/index';
import { InsertPedal } from './pedal/InsertPedal';
import { RoundNumbers } from './rounding/RoundNumbers';
import { InsertRubato } from './rubato/InsertRubato';
import { CombineAdjacentRubatos } from './rubato/CombineAdjacentRubatos';
import { InsertTempo, TranslatePhysicalTimeToTicks } from './tempo/index';
import { ProcessVoices } from './voices/index';
import type { AnyTransformer } from './Transformer';
import type { Call } from '../../model/Work';

/** Every transformer, in reduction order: a chain runs in this order whatever order its calls were written. */
// [knowledge] Keep a transformer here while a desk can reach it, even if no saved call uses it
// (`CombineAdjacentRubatos`, `StylizeArticulation`, `MakeDefaultArticulation`).
export const TRANSFORMERS = [
  // [knowledge] First: later fitters select notes through `msm.in(scope)`, which filters on
  // `note.part`, so running them before the voice layout silently fits the wrong notes.
  ProcessVoices,
  MakeChoice,
  // [knowledge] After `MakeChoice`, so the choice cannot discard a press this adds; before
  // `Modify`, so a displacement reaches the presses this adds and redraws.
  CorrectPedal,
  // [knowledge] After `CorrectPedal`, so a time stretch reaches the presses it adds.
  Modify,
  // [knowledge] Before `InsertTemporalSpread` (issue #32): the spread collapses the chord onsets
  // this reads for ramp direction, and the `@scale` it writes on the shared `<ornament>` wins.
  InsertDynamicsGradient,
  // [knowledge] Before `InsertTempo`, which shifts onsets, and the hinge, which converts frames.
  InsertTemporalSpread,
  // [knowledge] The last transformer to rewrite `milliseconds.date` (`shiftToFirstOnset`): fitters
  // that read recorded onsets in milliseconds belong above it (issue #31).
  InsertTempo,
  // [knowledge] Before the hinge, which needs the rubato's warp to place grace notes in ticks.
  InsertRubato,
  CombineAdjacentRubatos,
  // [knowledge] The hinge, converting ornament frames to ticks: after everything that times or
  // warps the tick grid. `buildChain` injects it; this entry gives it its rank.
  TranslatePhysicalTimeToTicks,
  // [knowledge] After the hinge, whose ticks it reads; before `InsertDynamics`, which fits what
  // the ornament ramps leave unexplained.
  StylizeOrnamentation,
  InsertDynamics,
  InsertMetricalAccentuation,
  MergeMetricalAccentuations,
  InsertArticulation,
  StylizeArticulation,
  MakeDefaultArticulation,
  InsertPedal,
  InsertMetadata,
  // [knowledge] `Describe` and `Take` write nothing; they are here so that a saved remark or take
  // is a known call rather than reported as unknown.
  Describe,
  Take,
  // [knowledge] Last: it rewrites every number the calls before it wrote. Injected, like the hinge.
  RoundNumbers,
] as const;

/** A transformer this build can run a saved call of. */
export type RegisteredTransformer = (typeof TRANSFORMERS)[number];

const byName = new Map<string, AnyTransformer>(TRANSFORMERS.map((spec) => [spec.name, spec]));

/** The transformer saved as `name`, or `undefined` where this build has none. */
export const transformerNamed = (name: string): AnyTransformer | undefined => byName.get(name);

/** The transformer `call` names. Precondition: this build has one (see {@link transformerNamed}). */
export const transformerOf = (call: Call): AnyTransformer => {
  const spec = byName.get(call.name);
  if (!spec) throw new Error(`No transformer is named ${call.name}`);
  return spec;
};

/** Position in {@link TRANSFORMERS}; an unknown name ranks after every known one. */
export const rankOf = (name: string): number => {
  const index = TRANSFORMERS.findIndex((spec) => spec.name === name);
  return index === -1 ? TRANSFORMERS.length : index;
};

/**
 * Orders calls for `Array.sort`: by transformer rank, then by `precedence`, then by `from`; ties
 * keep their order.
 */
export const compareCalls = (a: Call, b: Call): number => {
  const rank = rankOf(a.name) - rankOf(b.name);
  if (rank !== 0) return rank;

  const spec = transformerNamed(a.name);
  const precedence = (spec?.precedence?.(a.options) ?? 0) - (spec?.precedence?.(b.options) ?? 0);
  if (precedence !== 0) return precedence;

  const { from: aFrom } = a.options;
  const { from: bFrom } = b.options;
  return typeof aFrom === 'number' && typeof bFrom === 'number' ? aFrom - bFrom : 0;
};

interface ValidationMessage {
  index: number;
  message: string;
}

/** Calls naming no known transformer, and calls whose `requires` nothing before them meets. */
export const validate = (chain: readonly Call[]): ValidationMessage[] => {
  const messages: ValidationMessage[] = [];
  const done = new Set<string>();
  chain.forEach((call, index) => {
    const spec = transformerNamed(call.name);
    if (!spec) {
      messages.push({
        index,
        message: `Transformer ${call.name} is not registered, so it cannot be ordered, saved or run`,
      });
    }
    for (const required of spec?.requires ?? []) {
      if (!done.has(required)) {
        messages.push({
          index,
          message: `Transformer ${call.name} requires ${required} to be present in the chain`,
        });
      }
    }
    done.add(call.name);
  });
  return messages;
};
