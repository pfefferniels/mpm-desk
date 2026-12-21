import { Alignment, type ScoreNote } from '../../alignment';
import { voiceKey } from '../../voices';
import { nameScope, type Mpm } from '../../instructions/index';
import { AbstractTransformer, type TransformationOptions } from '../Transformer';

/**
 * Which notes a move takes (the selector, not the destination): a list of `xml:id`s, or a voice
 * over a tick range, which keeps its meaning after the notes under it are re-selected.
 */
export type VoiceSelection =
  | { noteIDs: string[] }
  | { voice: string; from: number; to: number };

export interface VoiceMove {
  /** The part these notes join, by its `number` in {@link ProcessVoicesOptions.parts}. */
  part: number;
  select: VoiceSelection;
}

export interface PartLayout {
  /**
   * The part's number, 1-based: `number - 1` is the `Scope` every other call names. Never
   * renumbered here, which would re-point the `scope` of every saved call.
   */
  number: number;
  /** What to call it; empty means unnamed. */
  name: string;
  /** The voices folded into it, by {@link voiceKey}: `"1/1"`, `"1/2"`, … */
  voices: string[];
}

/** The whole layout. */
interface ProcessVoicesOptions extends TransformationOptions {
  parts: PartLayout[];
  moves?: VoiceMove[];
}

/** MIDI's drum channel, which a part must not be given by accident. */
const DRUM_CHANNEL = 9;
const MIDI_CHANNELS = 16;

/**
 * Which MEI voice goes into which MSM part, and what the parts are called.
 *
 * One call per document holds the whole layout and writes no instruction. Empty options leave
 * `note.part` as read: the staff.
 */
export class ProcessVoices extends AbstractTransformer<ProcessVoicesOptions> {
  readonly name = 'ProcessVoices';
  requires = [];

  constructor(options?: ProcessVoicesOptions) {
    super(options ?? { parts: [] });
  }

  range(): undefined {
    return undefined;
  }

  protected transform(msm: Alignment, mpm: Mpm): void {
    const parts = this.options.parts ?? [];
    const moves = this.options.moves ?? [];
    if (parts.length === 0 && moves.length === 0) return;

    this.report(parts, moves);

    // voice ⇒ part. Of two parts claiming a voice, the last wins (reported above).
    const partOfVoice = new Map<string, number>();
    for (const part of parts) {
      for (const voice of part.voices) partOfVoice.set(voice, part.number);
    }

    // note ⇒ part, from the moves, which override the voice layout; later moves win.
    const partOfNote = new Map<string, number>();
    for (const move of moves) {
      if ('noteIDs' in move.select) {
        for (const id of move.select.noteIDs) partOfNote.set(id, move.part);
        continue;
      }
      const { voice, from, to } = move.select;
      // [knowledge] Half-open: `to` is the downbeat of the bar after the range.
      for (const note of [...msm.allNotes, ...msm.tiedPrincipals]) {
        if (voiceKey(note) === voice && note.date >= from && note.date < to) {
          partOfNote.set(note['xml:id'], move.part);
        }
      }
    }

    // [knowledge] Rebuild notes rather than write `part` through (it is readonly), and map in
    // place so the array stays sorted by date for `NotesProvider.slice`.
    const laidOut = <N extends ScoreNote>(note: N): N => {
      const next = partOfNote.get(note['xml:id']) ?? partOfVoice.get(voiceKey(note)) ?? note.part;
      return next === note.part ? note : { ...note, part: next };
    };
    msm.allNotes = msm.allNotes.map(laidOut);
    msm.tiedPrincipals = msm.tiedPrincipals.map(laidOut);

    // Names go only onto parts that hold notes; an empty `<part>` describes nothing.
    const held = msm.parts();
    for (const part of parts) {
      if (!part.name || !held.has(part.number - 1)) continue;
      nameScope(mpm, part.number - 1, part.name);
    }
  }

  /**
   * Reports what is wrong with the layout, without renumbering: every other call names a part
   * number as its `scope`.
   */
  private report(parts: readonly PartLayout[], moves: readonly VoiceMove[]): void {
    const seen = new Set<number>();
    const claimedBy = new Map<string, number>();

    for (const part of parts) {
      if (!Number.isInteger(part.number) || part.number < 1) {
        console.error(
          `ProcessVoices: part number ${String(part.number)} is not a part. There is no scope ${String(part.number - 1)}.`,
        );
      }
      // `Alignment.build` maps part n to MIDI channel n - 1 without skipping the drum channel.
      if (part.number - 1 === DRUM_CHANNEL) {
        console.error(
          `ProcessVoices: part ${String(part.number)} lands on MIDI channel ${String(DRUM_CHANNEL)}, which is the drum channel`,
        );
      }
      if (part.number > MIDI_CHANNELS) {
        console.error(
          `ProcessVoices: part ${String(part.number)} has no MIDI channel. There are only ${String(MIDI_CHANNELS)}.`,
        );
      }
      if (seen.has(part.number)) {
        console.error(`ProcessVoices: two parts are numbered ${String(part.number)}`);
      }
      seen.add(part.number);

      for (const voice of part.voices) {
        const other = claimedBy.get(voice);
        if (other !== undefined) {
          console.error(
            `ProcessVoices: voice ${voice} is claimed by parts ${String(other)} and ${String(part.number)}; the later wins`,
          );
        }
        claimedBy.set(voice, part.number);
      }
    }

    for (const move of moves) {
      if (!seen.has(move.part)) {
        console.error(`ProcessVoices: a move names part ${String(move.part)}, which the layout has no entry for`);
      }
    }
  }
}
