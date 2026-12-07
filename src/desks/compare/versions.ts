/**
 * What comparative listening plays: one passage of the score in each of several versions of the
 * recording, so that they can be heard against each other.
 *
 * A version is a list of notes on a clock of its own: one reading of the roll, or the roll as it
 * was read and as the corrections left it. Two versions need not agree on any millisecond — two
 * scans of a roll begin at different places on it — so what they share is the score. A passage is
 * a stretch of ticks, and each version plays the notes it has there. A note keeps its `xml:id` in
 * every version, which is how a change of version half-way through finds the same place.
 */
import type { AlignedGrace, AlignedNote, AlignedPedal } from '../../fitting/alignment';
import { PULSES_PER_WHOLE } from '../../fitting/ppq';
import { bars, type DatedTimeSignature } from '../../fitting/timeSignature';
import { midiFileOf, type PlayableNote, type PlayablePedal } from '../../performance/buildMidiFile';
import { struck } from '../describe/playback/hearing';
import type { MidiFile } from 'midifile-ts';

/** The playing begins this long before the first note, so that its attack is not clipped. */
const LEAD_IN_MS = 60;

/** A note as one version sounds it, and the date it is written at. */
export interface HeardNote extends PlayableNote {
    /** Where it stands in the score, in ticks: what places it in a passage. */
    date: number;
}

/** What a version sounds: its notes and its presses, on its own clock. */
interface Heard {
    notes: readonly HeardNote[];
    pedals: readonly PlayablePedal[];
}

/** One way the passage can be heard. */
export interface Version extends Heard {
    /** Names it from render to render: a reading's `@source`, or what the desk calls it. */
    key: string;
    /** On its button. */
    label: string;
    /** What it is, in a sentence: its button's tooltip. */
    title: string;
    /** The colour the desk draws it in, where it has one. */
    colour?: string;
    /** Why it cannot be heard now, where it cannot. It is still offered, greyed out. */
    unavailable?: string;
}

/** A stretch of the score, in ticks, both ends played. */
export interface Passage {
    from: number;
    to: number;
    /** The bars it spans, as the score numbers them, where the score states a metre. */
    bars?: { first: number; last: number };
}

const velocityOf = (velocity: number) => Math.min(127, Math.max(1, Math.round(velocity)));

/**
 * The recorded events of a version, as the piano is handed them. A note the recording never
 * sounded is left out, and one struck again on its own key before it was released is cut short
 * there, since the piano passes over a key that is still down.
 *
 * Velocities are held to what MIDI can strike: a note at 0 would be a release.
 */
export const heardOf = (
    notes: Iterable<AlignedNote | AlignedGrace>,
    pedals: Iterable<AlignedPedal>,
): Heard => ({
    notes: struck(
        [...notes].flatMap((note): HeardNote[] => {
            const onset = note['milliseconds.date'];
            const end = note['milliseconds.date.end'];
            if (!Number.isFinite(onset)) return [];
            return [
                {
                    id: note['xml:id'],
                    pitch: note['midi.pitch'],
                    onsetMs: onset,
                    offsetMs: Number.isFinite(end) ? Math.max(end, onset) : onset,
                    velocity: velocityOf(note.velocity),
                    date: note.date,
                },
            ];
        }),
    ),
    pedals: [...pedals].flatMap((pedal): PlayablePedal[] => {
        const onset = pedal['milliseconds.date'];
        const end = pedal['milliseconds.date.end'];
        if (!Number.isFinite(onset) || !Number.isFinite(end)) return [];
        return [
            {
                type: pedal.type,
                onsetMs: onset,
                durationMs: Math.max(0, end - onset),
                ...(pedal.travel ? { travel: pedal.travel } : {}),
            },
        ];
    }),
});

/**
 * The passage played for what is selected: from the start of the bar its earliest date is in, to
 * the downbeat after the bar of its latest, so that what is selected is heard in its bar and comes
 * to rest. Without a metre to rule bars by, from the first date to the last.
 *
 * Null for nothing selected, which plays the whole piece.
 */
export const passageAround = (
    dates: readonly number[],
    signatures: readonly DatedTimeSignature[],
): Passage | null => {
    const finite = dates.filter(Number.isFinite);
    if (finite.length === 0) return null;
    const first = Math.min(...finite);
    const last = Math.max(...finite);
    // Ruled a good way past the last date: an upbeat is only told from the bar after it, so bars
    // ruled to the last date alone would number an upbeat selected on its own as bar 1.
    const ruled = bars(signatures, last + 4 * PULSES_PER_WHOLE, PULSES_PER_WHOLE);
    const opening = ruled.findLast((bar) => bar.date <= first);
    const closing = ruled.findLast((bar) => bar.date <= last);
    if (!opening || !closing) return { from: first, to: last };
    return {
        from: opening.date,
        to: closing.date + closing.ticks,
        bars: { first: opening.number, last: closing.number },
    };
};

/** A passage in words: `bar 12`, `bars 12–14`, `ticks 720–1440`, or the whole piece. */
export const passageWords = (passage: Passage | null): string => {
    if (!passage) return 'the whole piece';
    if (passage.bars) {
        const { first, last } = passage.bars;
        return first === last ? `bar ${String(first)}` : `bars ${String(first)}–${String(last)}`;
    }
    return passage.from === passage.to
        ? `tick ${String(passage.from)}`
        : `ticks ${String(passage.from)}–${String(passage.to)}`;
};

/** What a version plays of a passage, and where that is on its own clock. */
interface Stretch {
    notes: HeardNote[];
    /** Where the playing begins: a little before the first note. */
    fromMs: number;
    /** The last onset. */
    lastOnsetMs: number;
    /** When the last of its notes is released. */
    endMs: number;
}

/** What a version has of a passage, or of the whole piece; null where it has no note there. */
export const stretchOf = (heard: Pick<Heard, 'notes'>, passage: Passage | null): Stretch | null => {
    const notes = passage
        ? heard.notes.filter((note) => note.date >= passage.from && note.date <= passage.to)
        : [...heard.notes];
    if (notes.length === 0) return null;
    const first = Math.min(...notes.map((note) => note.onsetMs));
    const last = Math.max(...notes.map((note) => note.onsetMs));
    const end = Math.max(...notes.map((note) => note.offsetMs));
    return { notes, fromMs: first - LEAD_IN_MS, lastOnsetMs: last, endMs: Math.max(end, last) };
};

/**
 * A stretch as the piano plays it: from where it begins, or from `fromMs` of the version's clock
 * for one taken up half-way, with every press of the version that is down meanwhile.
 *
 * The notes are the stretch's alone, not whatever the version strikes between its first and last
 * onset: a version stitched together from two readings has notes of other bars in that time.
 */
export const fileOf = (heard: Pick<Heard, 'pedals'>, stretch: Stretch, fromMs = stretch.fromMs): MidiFile =>
    midiFileOf(
        stretch.notes.filter((note) => note.onsetMs >= fromMs),
        heard.pedals,
        { fromMs, toMs: stretch.lastOnsetMs },
    );
