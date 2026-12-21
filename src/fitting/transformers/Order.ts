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
import {
  InsertTempo,
  TranslatePhysicalTimeToTicks,
} from './tempo/index';
import { ProcessVoices } from './voices/index';
import type { Transformer } from './Transformer';
import {
  getTransformerOrder,
  isRegistered,
  registerTransformer,
} from './TransformerRegistry';

// Registered in reduction order: a chain runs in this order whatever order its calls were written.
// [knowledge] Keep a transformer registered while a desk can reach it, even if no saved call uses
// it (`CombineAdjacentRubatos`, `StylizeArticulation`, `MakeDefaultArticulation`).
const REGISTERED = [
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
  // [knowledge] `Describe` and `Take` write nothing; they stay registered so that a saved remark or
  // take is a known call rather than reported as unknown.
  Describe,
  Take,
  // [knowledge] Last: it rewrites every number the calls before it wrote. Injected, like the hinge.
  RoundNumbers,
] as const;

for (const transformer of REGISTERED) registerTransformer(transformer);

/** A transformer this build can rebuild from a saved call. */
export type RegisteredTransformer = InstanceType<(typeof REGISTERED)[number]>;

/** Orders transformers by registered rank, for `Array.sort`; unregistered names sort last. */
export const compareTransformers = (a: Transformer, b: Transformer): number => {
  const currentOrder = getTransformerOrder();
  const rank = (name: string) => {
    const index = currentOrder.indexOf(name);
    return index === -1 ? currentOrder.length : index;
  };
  const aIndex = rank(a.name);
  const bIndex = rank(b.name);

  if (aIndex === bIndex) {
    const precedence = a.precedence() - b.precedence();
    if (precedence !== 0) return precedence;

    if (
      'from' in a.options &&
      'from' in b.options &&
      typeof a.options.from === 'number' &&
      typeof b.options.from === 'number'
    ) {
      return a.options.from - b.options.from;
    }
  }

  return aIndex - bIndex;
};

export interface ValidationMessage {
  index: number;
  message: string;
}

export const validate = (chain: Transformer[]): ValidationMessage[] => {
  const messages: ValidationMessage[] = [];
  const done: string[] = [];
  for (const t of chain) {
    // [knowledge] The pipeline drops unregistered transformers silently, so report them here.
    if (!isRegistered(t.name)) {
      messages.push({
        index: chain.indexOf(t),
        message: `Transformer ${t.name} is not registered, so it cannot be ordered, saved or run`,
      });
    }
    for (const required of t.requires) {
      const instance = new required();
      if (!done.includes(instance.name)) {
        messages.push({
          index: chain.indexOf(t),
          message: `Transformer ${t.name} requires ${instance.name} to be present in the chain`,
        });
      }
    }
    done.push(t.name);
  }
  return messages;
};
