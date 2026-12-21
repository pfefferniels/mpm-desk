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
import { isDefined } from '../../utils';
import { elementAt, pairwise } from 'espressivo';
import { generateId, idsOf, transformer, type ScopedTransformationOptions } from '../Transformer';
import { noteOrderOf } from './noteOrder';
import { type Range, rangeAt } from '../range';
import { determineIntensity } from './intensity';
import { graceEvidence, spreadGraces } from './graceSpread';

export { determineIntensity } from './intensity';

export type ArpeggioPlacement = 'on-beat' | 'before-beat' | 'estimate' | 'none';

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

type InsertTemporalSpreadOptions = ScopedTransformationOptions &
  (ChordSpreadOptions | GraceSpreadOptions);

/** Whether these options spread grace figures and not the rolls of chords. */
export const spreadsGraces = (
  options: InsertTemporalSpreadOptions,
): options is ScopedTransformationOptions & GraceSpreadOptions =>
  'group' in options || 'graces' in options;

/** The one group a call names, where it names one. */
const groupOf = (options: InsertTemporalSpreadOptions): string | undefined =>
  'group' in options ? options.group : undefined;

/**
 * Fits how an ornament's notes are spread in time, off the recorded onsets: the frame they fall
 * in, measured from the beat, and the spacing within it, in milliseconds.
 *
 * A chord's roll collapses the chord's recorded onsets onto one; a grace figure's lead
 * ({@link spreadsGraces}) subtracts nothing, since its notes have no time in the score.
 */
export const InsertTemporalSpread = transformer({
  name: 'InsertTemporalSpread',

  range: (options: InsertTemporalSpreadOptions, msm: Alignment): Range | undefined => {
    if (spreadsGraces(options)) {
      const group = groupOf(options);
      const row = group === undefined ? undefined : msm.graces.find((g) => g.group === group);
      return row === undefined ? undefined : rangeAt(row.date);
    }
    return 'date' in options ? rangeAt(options.date) : undefined;
  },

  /** For grace figures, the notes they name; for one chord's roll, its scope's notes at its date. */
  evidence: (options: InsertTemporalSpreadOptions, msm: Alignment): string[] => {
    if (spreadsGraces(options)) return graceEvidence(msm, options.scope, groupOf(options));
    if (!('date' in options)) return [];
    return idsOf(msm.in(options.scope).notesInRange(options.date, options.date));
  },

  /** Rolls before grace figures: a roll moves the onset its principal's figure is measured from. */
  precedence: (options: InsertTemporalSpreadOptions): number => (spreadsGraces(options) ? 1 : 0),

  run(spread: InsertTemporalSpreadOptions, msm: Alignment, mpm: Mpm): void {
    if (spreadsGraces(spread)) {
      spreadGraces(msm, mpm, spread.scope, groupOf(spread));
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
  },
});
