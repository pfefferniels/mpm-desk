/**
 * What the ornament fitters measure for one `<ornament>`, kept in the document as a provisional
 * `<ornamentDef>` of its own.
 *
 * A roll's frame and a velocity ramp's two ends are def fields, not `<ornament>` attributes, and
 * which ornaments come to share a def is `StylizeOrnamentation`'s to decide, after the fitters
 * have all run. Until then each fitted ornament names a def of its own, named after it, that
 * holds what was measured: a document mid-chain says everything it knows, and renders it once a
 * style puts the def in scope. `StylizeOrnamentation` reads the provisional defs, writes the
 * shared ones and removes the provisional defs it folded.
 */
import { NoteOffShift, type TemporalText } from 'espressivo';
import type { Mpm } from './scope';
import { getDefinitions, insertDefinition, removeDefinition } from './styles';
import type { DefOf, Instruction } from './types';

export { NoteOffShift };

/** The clock a frame is measured on: the recording's, or the score's once a tempo places it. */
export const FrameDomain = {
  Ticks: 'ticks',
  Milliseconds: 'milliseconds',
} as const;
export type FrameDomain = (typeof FrameDomain)[keyof typeof FrameDomain];

/** A fit, field by field; each absent where nothing measured it. */
export interface OrnamentFit {
  readonly transitionFrom?: number;
  readonly transitionTo?: number;
  readonly frameStart?: number;
  readonly frameLength?: number;
  readonly frameDomain?: FrameDomain;
  readonly noteOffShift?: NoteOffShift;
  readonly intensity?: number;
}

type Ornament = Pick<Instruction<'ornament'>, 'id' | 'scope'>;

/**
 * A frame bound as espressivo can read it back.
 *
 * JavaScript spells anything under 1e-6 in exponent notation, which MPM's number grammar
 * refuses: the hinge's ms-to-ticks round trip leaves offsets of 1e-10 to 1e-7 ticks where the
 * roll began on the beat, and the document refuses to hold them. Such a value is zero to well
 * below anything `RoundNumbers` keeps, so it is written as zero.
 */
export const writable = (value: number): number => (Math.abs(value) < 1e-6 ? 0 : value);

/** A frame bound as a v2 `<temporalSpread>` states it: a bare number, its clock in `@time.unit`. */
const bound = (value: number): TemporalText => ({ value: writable(value), suffix: '' });

const isFrameDomain = (unit: string | undefined): unit is FrameDomain =>
  (Object.values(FrameDomain) as (string | undefined)[]).includes(unit);

const isNoteOffShift = (text: string | undefined): text is NoteOffShift =>
  (Object.values(NoteOffShift) as (string | undefined)[]).includes(text);

/** The provisional def of an ornament, or null where it has none. */
const provisionalDefOf = (mpm: Mpm, ornament: Ornament): DefOf<'ornamentDef'> | null =>
  ornament.id === undefined
    ? null
    : (getDefinitions(mpm, 'ornamentDef', ornament.scope).find((def) => def.name === ornament.id) ??
      null);

/** What the fitters measured for an ornament: its provisional def, read back. */
export const ornamentFitOf = (
  mpm: Mpm,
  ornament: Ornament,
): OrnamentFit => {
  const def = provisionalDefOf(mpm, ornament);
  const spread = def?.temporalSpreads?.at(-1);
  const gradient = def?.dynamicsGradients?.at(-1);
  const fit: OrnamentFit = {
    transitionFrom: gradient?.transitionFrom,
    transitionTo: gradient?.transitionTo,
    frameStart: spread?.frameStart?.value,
    frameLength: spread?.frameLength?.value,
    frameDomain: isFrameDomain(spread?.timeUnit) ? spread.timeUnit : undefined,
    noteOffShift: isNoteOffShift(spread?.noteoffShift) ? spread.noteoffShift : undefined,
    intensity: spread?.intensity,
  };
  return Object.fromEntries(Object.entries(fit).filter(([, value]) => value !== undefined));
};

/**
 * Write what a fitter measured into an ornament's provisional def: a field the fit gives replaces
 * the def's, one it gives as `undefined` is removed, and the rest are kept. A frame is a frame
 * only with both its ends; a fit with neither a frame nor a ramp left takes the def away.
 */
export const setOrnamentFit = (
  mpm: Mpm,
  ornament: Ornament,
  fit: OrnamentFit,
): void => {
  const name = ornament.id;
  if (name === undefined) throw new Error('an ornament without an xml:id has no provisional def');
  const next = { ...ornamentFitOf(mpm, ornament), ...fit };
  const { frameStart, frameLength, frameDomain, transitionFrom, transitionTo } = next;
  const def: DefOf<'ornamentDef'> = {
    name,
    temporalSpreads:
      frameStart === undefined || frameLength === undefined
        ? []
        : [
            {
              frameStart: bound(frameStart),
              frameLength: bound(frameLength),
              timeUnit: frameDomain,
              intensity: next.intensity,
              noteoffShift: next.noteOffShift,
            },
          ],
    dynamicsGradients:
      transitionFrom === undefined && transitionTo === undefined
        ? []
        : [{ transitionFrom, transitionTo }],
  };
  if (def.temporalSpreads?.length || def.dynamicsGradients?.length) {
    insertDefinition(mpm, 'ornamentDef', def, ornament.scope);
  } else if (provisionalDefOf(mpm, ornament)) {
    removeDefinition(mpm, 'ornamentDef', name, ornament.scope);
  }
};

/** Take an ornament's provisional def away, once a shared def holds what it said. */
export const clearOrnamentFit = (
  mpm: Mpm,
  ornament: Ornament,
): void => {
  if (provisionalDefOf(mpm, ornament) && ornament.id !== undefined) {
    removeDefinition(mpm, 'ornamentDef', ornament.id, ornament.scope);
  }
};
