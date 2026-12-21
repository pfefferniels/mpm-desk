import {
  FrameDomain,
  type Mpm,
  NoteOffShift,
  type OrnamentFit,
  type Fields,
  fillInAt,
  setOrnamentFit,
} from '../../instructions/index';
import { Alignment } from '../../alignment';
import type { Residual } from '../../residual';
import { isDefined } from '../../utils';
import { elementAt, pairwise } from 'espressivo';
import {
  AbstractTransformer,
  generateId,
  type ScopedTransformationOptions,
} from '../Transformer';
import { noteOrderOf } from './noteOrder';
import { type Range, rangeAt } from '../range';
import { determineIntensity } from './intensity';
import { graceEvidence, spreadGraces } from './graceSpread';

export { determineIntensity } from './intensity';

export type ArpeggioPlacement = 'on-beat' | 'before-beat' | 'estimate' | 'none';
export type DatedArpeggioPlacement = Map<number, ArpeggioPlacement>;

/**
 * The roll of a chord: of the one on a date, or of every chord of the scope rolled wider than a
 * threshold, in ms.
 */
type ChordSpreadOptions = {
  placement: ArpeggioPlacement;
  noteOffShiftTolerance: number;
} & ({ date: number } | { durationThreshold: number });

/**
 * The lead of a grace figure: of one group, by the `xml:id` of its `graceGrp` (or grace chord),
 * or of every group the recording timed in the scope.
 */
type GraceSpreadOptions = { group: string } | { graces: 'all' };

export type InsertTemporalSpreadOptions = ScopedTransformationOptions &
  (ChordSpreadOptions | GraceSpreadOptions);

/** Whether these options spread grace figures and not the rolls of chords. */
export const spreadsGraces = (
  options: InsertTemporalSpreadOptions,
): options is ScopedTransformationOptions & GraceSpreadOptions =>
  'group' in options || 'graces' in options;

/**
 * Fits how an ornament's notes are spread in time, off the recorded onsets: the frame they fall
 * in, measured from the beat, and the spacing within it, in milliseconds.
 *
 * A chord's roll collapses the chord's recorded onsets onto one; a grace figure's lead
 * ({@link spreadsGraces}) subtracts nothing, since its notes have no time in the score.
 */
export class InsertTemporalSpread extends AbstractTransformer<InsertTemporalSpreadOptions> {
  readonly name = 'InsertTemporalSpread';
  requires = [];

  constructor(options?: InsertTemporalSpreadOptions) {
    super(
      options || {
        durationThreshold: 35,
        placement: 'estimate',
        noteOffShiftTolerance: 500,
        scope: 'global',
      },
    );
  }

  /** The one group a call names, where it names one. */
  private group(): string | undefined {
    return 'group' in this.options ? this.options.group : undefined;
  }

  range(msm: Alignment): Range | undefined {
    if (spreadsGraces(this.options)) {
      const group = this.group();
      const row = group === undefined ? undefined : msm.graces.find((g) => g.group === group);
      return row === undefined ? undefined : rangeAt(row.date);
    }
    return 'date' in this.options ? rangeAt(this.options.date) : undefined;
  }

  /** For a grace figure, the notes it names; for a chord's roll, the default. */
  override evidence(msm: Alignment, residual?: Residual): string[] {
    return spreadsGraces(this.options)
      ? graceEvidence(msm, this.options.scope, this.group())
      : super.evidence(msm, residual);
  }

  /** Rolls before grace figures: a roll moves the onset its principal's figure is measured from. */
  override precedence(): number {
    return spreadsGraces(this.options) ? 1 : 0;
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    const spread = this.options;
    if (spreadsGraces(spread)) {
      spreadGraces(msm, mpm, spread.scope, this.group());
      return;
    }

    // Fields an `<ornament>` cannot hold go into its provisional def, for `StylizeOrnamentation`.
    const ornaments: { options: Fields<'ornament'>; fit: OrnamentFit }[] = [];

    const score = msm.in(spread.scope);
    const chords = score.chords();
    for (const [date, chordNotes] of chords) {
      if ('date' in spread && date !== spread.date) {
        continue;
      }

      const arpeggioNotes = chordNotes.filter((note) => isDefined(note['milliseconds.date']));

      if (arpeggioNotes.length < 2) continue;

      const sortedByOnset = arpeggioNotes.sort(
        (a, b) => a['milliseconds.date'] - b['milliseconds.date'],
      );
      const firstNote = elementAt(sortedByOnset, 0, 'the arpeggiated chord');
      const lastNote = elementAt(sortedByOnset, sortedByOnset.length - 1, 'the arpeggiated chord');

      // [knowledge] Shared with `InsertDynamicsGradient`, which writes the same attribute.
      const noteOrder = noteOrderOf(sortedByOnset, [
        ...score.tiedPrincipalsAt(date),
        ...score.straysAt(date),
      ]);

      const duration = lastNote['milliseconds.date'] - firstNote['milliseconds.date'];
      if ('durationThreshold' in spread) {
        if (duration <= (spread.durationThreshold || 0)) continue;
      }

      let noteOffShift: NoteOffShift = NoteOffShift.False;

      const sortedByOffset = sortedByOnset
        .slice()
        .sort((a, b) => a['milliseconds.date.end'] - b['milliseconds.date.end']);
      const sameOrder = sortedByOnset.every((note, i) => note === sortedByOffset[i]);

      const offsetScaleTolerance = 0.8;
      const minOffsetDistance = duration * offsetScaleTolerance;
      if (
        lastNote['milliseconds.date.end'] - firstNote['milliseconds.date.end'] >
          minOffsetDistance &&
        sameOrder
      ) {
        noteOffShift = NoteOffShift.True;
      }

      // ms: how far a release may sit from the next onset for one note to give way to the next
      const monophonicTolerance = 20;
      const isMonophonic = pairwise(sortedByOnset).every(
        ([prev, curr]) =>
          Math.abs(prev['milliseconds.date.end'] - curr['milliseconds.date']) <=
          monophonicTolerance,
      );

      if (isMonophonic) {
        noteOffShift = NoteOffShift.Monophonic;
      }

      const frameLength = duration;
      let frameStart: number, newOnset: number;

      const placement = spread.placement;

      if (placement === 'none') {
        continue;
      } else if (placement === 'on-beat') {
        frameStart = 0;
        newOnset = firstNote['milliseconds.date'];
      } else if (placement === 'before-beat') {
        frameStart = -frameLength;
        newOnset = lastNote['milliseconds.date'];
      } else {
        newOnset =
          sortedByOnset.map((note) => note['milliseconds.date']).reduce((a, b) => a + b, 0) /
          arpeggioNotes.length;

        frameStart = firstNote['milliseconds.date'] - newOnset;
      }

      const normalizedOnsets = sortedByOnset
        .map((note) => note['milliseconds.date'])
        .map((onset) => (onset - firstNote['milliseconds.date']) / duration);

      const intensity = determineIntensity(normalizedOnsets);

      const id = generateId('ornament', date, mpm);
      ornaments.push({
        options: { id, date, nameRef: id, noteOrder },
        fit: {
          noteOffShift,
          frameStart,
          frameLength,
          frameDomain: FrameDomain.Milliseconds,
          intensity: intensity === 1 ? undefined : intensity,
        },
      });

      // Collapse the chord onto one onset, moving each release as far as its onset. The stagger
      // taken out is kept in `AlignedNote.spread`.
      sortedByOnset.forEach((note) => {
        note['milliseconds.date.end'] += newOnset - note['milliseconds.date'];
        note.spread = (note.spread ?? 0) + note['milliseconds.date'] - newOnset;
        note['milliseconds.date'] = newOnset;
      });
    }

    // [knowledge] `fillInAt`, not `insertInstruction`: `InsertDynamicsGradient` may already have
    // written this `<ornament>`.
    for (const { options, fit } of ornaments) {
      setOrnamentFit(mpm, fillInAt(mpm, 'ornament', spread.scope, options), fit);
    }
  }
}
