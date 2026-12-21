/**
 * The `ornamentDef` fields a fitter measures per instruction, before it knows which instructions
 * share a definition.
 *
 * **These are not `<ornament>` attributes.** Every one of them belongs on the def its
 * `@name.ref` points at — `transitionFrom`/`transitionTo` on a `<dynamicsGradient>`, the rest on
 * a `<temporalSpread>`. MPM has no place for them on the instruction, so they cannot travel as
 * part of one.
 *
 * They are kept beside the document, in the cell's `drafts`, by the key of the `<ornament>` they
 * belong to. The key is what the two transformers that fill one in share:
 * `InsertDynamicsGradient` writes the gradient half and `InsertTemporalSpread` the spread half at
 * the same date, and `fillInAt` makes the two one `<ornament>` with one key. The cell crosses a
 * worker boundary as it is, so the drafts survive whatever `TranslatePhysicalTimeToTicks` does in
 * between, which is to rewrite two of these fields. The spread of a grace figure is kept the same
 * way, by an `<ornament>` of the figure's own.
 *
 * `StylizeOrnamentation` ends their life, moving them into a real `<ornamentDef>` and calling
 * {@link clearOrnamentDraft}. They are never written: a saved document carries none.
 */
import type { InstructionKey } from 'espressivo';
import type { Mpm } from './scope';
import type { FrameDomain, Instruction, NoteOffShift } from './types';

export interface OrnamentDraft {
  /** `<dynamicsGradient>`'s `@transition.from`. */
  readonly transitionFrom?: number;
  /** `<dynamicsGradient>`'s `@transition.to`. */
  readonly transitionTo?: number;
  /** `<temporalSpread>`'s `@frame.start`. */
  readonly frameStart?: number;
  /** `<temporalSpread>`'s `@frameLength`. */
  readonly frameLength?: number;
  /** `<temporalSpread>`'s `@noteoff.shift`. */
  readonly noteOffShift?: NoteOffShift;
  /** `<temporalSpread>`'s `@time.unit`, as the domain the frame figures are in. */
  readonly frameDomain?: FrameDomain;
  /** `<temporalSpread>`'s `@intensity`. */
  readonly intensity?: number;
}

/** What names an `<ornament>`: a snapshot of it, or its key. */
type OrnamentRef = Pick<Instruction<'ornament'>, 'key'> | InstructionKey;

const keyOf = (ornament: OrnamentRef): InstructionKey =>
  typeof ornament === 'object' ? ornament.key : ornament;

/** What is kept for this `<ornament>`. Absent fields are fields nothing has fitted yet. */
export const ornamentDraftOf = (mpm: Mpm, ornament: OrnamentRef): OrnamentDraft =>
  mpm.drafts.get(keyOf(ornament)) ?? {};

/**
 * Keep these fields for the `<ornament>`. A field the draft omits is left alone; one it carries
 * as `undefined` is removed — the same three cases `updateInstruction` makes, so the two halves
 * of an `<ornament>` behave alike whichever one a caller is writing.
 */
export const setOrnamentDraft = (mpm: Mpm, ornament: OrnamentRef, draft: OrnamentDraft): void => {
  const key = keyOf(ornament);
  const next: Record<string, unknown> = { ...mpm.drafts.get(key) };
  for (const [field, value] of Object.entries(draft)) {
    if (value === undefined) delete next[field];
    else next[field] = value;
  }
  const drafts = new Map(mpm.drafts);
  if (Object.keys(next).length === 0) drafts.delete(key);
  else drafts.set(key, next as OrnamentDraft);
  mpm.drafts = drafts;
};

/** Take every kept field away, once a real `<ornamentDef>` holds them. */
export const clearOrnamentDraft = (mpm: Mpm, ornament: OrnamentRef): void => {
  const key = keyOf(ornament);
  if (!mpm.drafts.has(key)) return;
  const drafts = new Map(mpm.drafts);
  drafts.delete(key);
  mpm.drafts = drafts;
};
