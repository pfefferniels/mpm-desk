import { Alignment, type AlignedNote, type AlignedPedal } from '../../../src/fitting/alignment';
import type { TimeSignature } from '../../../src/fitting/timeSignature';
import { scoreNote, sharpSpelling } from '../../support/alignment';

export const PPQ = 720;
/** One quarter note, the beat these scores are built on. */
export const QUARTER = PPQ;
/** What a spec that states no signature is counted in. */
export const COMMON_TIME: TimeSignature = { numerator: 4, denominator: 4 };

export interface ScoreSpec {
  /** Number of beats. One note per voice per beat. */
  beats: number;
  /** Ticks per beat. Defaults to a quarter note. */
  beatTicks?: number;
  /** One signature for the whole score, from tick 0. */
  timeSignature?: TimeSignature;
  /** MIDI pitch of each simultaneous voice; several make every beat a chord. */
  pitches?: number[];
  /** Put each voice in its own MSM part rather than stacking them in part 1. */
  separateParts?: boolean;
  /** Note length as a fraction of the beat. 1 is a fully tied-over legato score. */
  gate?: number;
}

/** A score MSM carrying only `midi.pitch`: everything expressive has to come from the MPM. */
export const buildScore = (spec: ScoreSpec): Alignment => {
  const beatTicks = spec.beatTicks ?? QUARTER;
  const pitches = spec.pitches ?? [67];
  const gate = spec.gate ?? 1;

  const notes: AlignedNote[] = [];
  for (let beat = 0; beat < spec.beats; beat++) {
    pitches.forEach((pitch, voice) => {
      const part = spec.separateParts ? voice + 1 : 1;
      notes.push(
        scoreNote(`n${voice}_${beat}`, {
          part,
          date: beat * beatTicks,
          duration: Math.round(beatTicks * gate),
          ...sharpSpelling(pitch),
          octave: Math.floor(pitch / 12) - 1,
          'midi.pitch': pitch,
        }) as AlignedNote,
      );
    });
  }

  return new Alignment(notes, [{ date: 0, ...(spec.timeSignature ?? COMMON_TIME) }]);
};


/**
 * Eight beats as a recording at 120 bpm played them, under `pedals`: half a second to the quarter,
 * each note held half a second at 64.
 */
export const pedalledScore = (pedals: AlignedPedal[]): Alignment => {
  const score = buildScore({ beats: 8 });
  for (const note of score.allNotes) {
    const onset = (note.date / QUARTER) * 500;
    note['milliseconds.date'] = onset;
    note['milliseconds.date.end'] = onset + 500;
    note.velocity = 64;
  }
  score.pedals = pedals;
  return score;
};
