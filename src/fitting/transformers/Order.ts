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

// Register the transformers, in reduction order — which is the order a chain runs in, whatever
// order its calls were written.
//
// Twenty-two of them. What is registered is decided by whether anything in the editor can reach
// it, rather than by how often a transformer is used.
//
// Not registered: `InsertAsynchrony`, `CompressOrnamentation` and `ApproximateLogarithmicTempo`
// appear nowhere in this codebase at all. The last is replaced by `InsertTempo`, because a tempo
// somebody draws replaces a tempo the fitter solved for. None of the three has a control anywhere
// in the editor.
//
// Kept, despite appearing in no call of the 494 that make up the reconstruction:
// `CombineAdjacentRubatos` (the rubato desk's Combine button), `StylizeArticulation` (the
// articulation Style desk) and `MakeDefaultArticulation`. Retiring a transformer that a desk can
// still reach means deleting a control, and a control nobody notices going is much harder to ask
// for back than a registry entry nobody runs. Unused is not the same as unreachable.
//
// `Describe` is a remark of the describe desk. It writes nothing: the calls its steps resolve to
// do, and those are resolved by `src/fitting/description`, never by the chain. It is registered
// so that the chain passes over a remark as a call it knows, where a file naming a step the
// registry does not hold is reported as unknown. `Take`, a take of the take desk, is the same:
// the calls it was read as do the writing, and they are read by `src/fitting/take`.
//
// No registered transformer `requires` an unregistered one — checked, not assumed. A saved work
// file naming one is reported as unknown rather than silently skipped; see `validate` below.
//
// A list rather than a call per transformer, so that the type of what is registered is read off
// the same list that registers it. See `src/fitting/calls.ts`.
const REGISTERED = [
  // First, and it has to be. Everything after it that takes a scope answers through `msm.in(scope)`,
  // whose four queries all filter on `note.part` — so a fitter running before the layout was
  // applied would fit the wrong notes and say nothing about it.
  // `requires` cannot carry this: it asserts what came *earlier*, and nothing comes earlier.
  //
  // Registered by position rather than with `{ before: 'MakeChoice' }`, which would have to be
  // written after the anchor it names and would read as though it ran there.
  ProcessVoices,
  MakeChoice,
  // After the choice, so a press it adds is not a reading for the choice to discard; before
  // `Modify`, so a displacement can reach a press it added and a release it redrew.
  CorrectPedal,
  // After `CorrectPedal`, so a stretch of the recording's time reaches a press it added. Among
  // themselves its calls run scale first, then shift (`Modify.precedence`), so a correction by
  // hand is made on the scale that has been opened rather than being stretched along with it.
  Modify,
  // The gradient before the spread, because the spread destroys what the gradient reads.
  // `InsertDynamicsGradient` sorts a chord by `milliseconds.date` to find which way its ramp runs, and
  // `InsertTemporalSpread` collapses every onset in the chord onto one date. Run the other way
  // round, the direction is read off onsets that no longer differ and every arpeggio's ramp comes
  // back reversed — a truth of 39/51.5/64 refitting as 64/51.5/39. `InsertDynamicsGradient`'s own
  // doc comment says the same. See issue #32.
  //
  // The order carries a second weight the two transformers do not state. They share one
  // `<ornament>` through `fillInAt`, which leaves a field the element already has alone — and
  // espressivo's `addOrnamentV3` always writes `@scale`, at the spec's default of 0. So an
  // `<ornament>` the spread wrote already has a scale, and the gradient's fitted one would be
  // dropped into it silently. Gradient first, and the question does not arise.
  InsertDynamicsGradient,
  // The rolls of the chords and the leads of the grace figures, in that order among its own calls
  // (`InsertTemporalSpread.precedence`): a figure replaces its principal, and is measured from the
  // onset a roll collapsed the principal's chord onto, plus the stagger it took out of the
  // principal (`AlignedNote.spread`). Before `InsertTempo`, because both read onsets in the
  // recording's own domain, and before the hinge, which turns their frames into ticks.
  InsertTemporalSpread,
  // The last to rewrite the recording: `InsertTempo` calls `shiftToFirstOnset`, which moves
  // `milliseconds.date` on every note. Every fitter above works in the recording's own domain,
  // milliseconds, and several rewrite the recorded onsets as they go; from here on the question
  // is where a recorded onset falls on the score grid, in ticks, which only a tempo map can
  // answer and `deriveResidual` answers on demand. See issue #31 for what running a fitter on
  // the wrong side of this costs.
  InsertTempo,
  // Before the hinge, and that is what moved them here. A `<rubato>` warps the tick grid, so it
  // moves every note the grid holds, and the notes of a grace figure are among them: the hinge
  // has to see the rubato to say which ticks a figure's notes are to be written at so that the
  // warp lands them where they were played. Converted before the rubato was fitted, a figure
  // came out off by what the rubato did to it afterwards, 13 ms on one principal of WM 225.
  //
  // Nothing here needs the hinge to have run: a rubato is fitted to where the *notes* fall on
  // the grid, which the residual derives from the tempo map and the recording, and an ornament's
  // frame is no part of that.
  InsertRubato,
  CombineAdjacentRubatos,
  // THE HINGE: where the frames the ornament fitters measured in milliseconds become ticks. A
  // frame is a distance the renderer measures, on the tick grid as the tempo map times it and
  // the rubato warps it, so this comes after everything that does either.
  //
  // Registered, but no longer reachable from a desk: `buildChain` puts one in every chain, so this
  // entry is what gives the injected call its rank and what a `requires` naming it resolves
  // against. The `requires` relations below are therefore satisfied by construction — they are kept
  // because they state which side of the hinge a fitter belongs on, which is worth stating whether
  // or not anything can now break it.
  TranslatePhysicalTimeToTicks,
  // Straight after the hinge, on the frames it has just put into ticks, and before
  // `InsertDynamics`: an ornament sounds only once it has a definition, and the dynamics are
  // fitted to what the ramps of the ornaments leave unexplained.
  StylizeOrnamentation,
  InsertDynamics,
  InsertMetricalAccentuation,
  MergeMetricalAccentuations,
  InsertArticulation,
  StylizeArticulation,
  MakeDefaultArticulation,
  InsertPedal,
  InsertMetadata,
  // A remark and the calls it became. It writes nothing, so it can stand anywhere; here, beside
  // the other call that is about the document rather than the performance.
  Describe,
  // A take hummed along with the recording, and the calls it was read as. Like a remark it writes
  // nothing, and stands beside it.
  Take,
  // Last, and it has to be: it restates what every call before it wrote, so anything registered
  // after it would be fitting against numbers that are about to be rewritten. Injected rather than
  // offered, like the hinge above — see the note on `INJECTED` in `chain.ts`.
  RoundNumbers,
] as const;

for (const transformer of REGISTERED) registerTransformer(transformer);

/** A transformer this build can rebuild from a saved call. */
export type RegisteredTransformer = InstanceType<(typeof REGISTERED)[number]>;

/**
 * This function is meant to be passed to Array.sort()
 *
 * A name the registry has never seen sorts *after* everything known rather than before it:
 * `indexOf` answers -1, which taken as a rank would place an unregistered transformer ahead of
 * the chain it depends on. `validate` reports the name separately, so the ordering here only has
 * to be the least surprising of the two possible wrong answers.
 */
export const compareTransformers = (a: Transformer, b: Transformer): number => {
  const currentOrder = getTransformerOrder();
  const rank = (name: string) => {
    const index = currentOrder.indexOf(name);
    return index === -1 ? currentOrder.length : index;
  };
  const aIndex = rank(a.name);
  const bIndex = rank(b.name);

  if (aIndex === bIndex) {
    // First what the transformer says of its own calls, then where they are in the score.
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
    // An unregistered name cannot be rebuilt from a saved work file and is dropped by the
    // pipeline, so the chain would run without it and say nothing. Report it instead.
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
