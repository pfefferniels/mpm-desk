/** The written notes and played spans the score-to-recording matching is tested on. */
import type { NoteSpan } from '../../src/performance/midiSpans';
import type { ScoreNote } from '../../src/score/scoreNotes';

/** A written note a quarter long: `note` is its MEI id, `onset` in quarters. */
export const writtenNote = (note: string, onset: number, pitch: number): ScoreNote => ({
  note,
  onset,
  duration: 1,
  pitch,
});

/** A note of the recording, `lengthMs` long at `velocity` on channel 0. */
export const playedNote = (
  id: string,
  onsetMs: number,
  pitch: number,
  lengthMs = 100,
  velocity = 64,
): NoteSpan => ({
  type: 'note',
  id,
  onset: onsetMs,
  offset: onsetMs + lengthMs,
  onsetMs,
  offsetMs: onsetMs + lengthMs,
  pitch,
  velocity,
  channel: 0,
});
