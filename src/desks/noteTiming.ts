import type { AlignedNote, AlignedPedal } from '../fitting/alignment';

// [knowledge] Desks read and write recorded timing only through these: `milliseconds.*` are
// milliseconds, and `milliseconds.date.end` is an absolute release, not a length.

/** Seconds from the start of the recording to this note's onset. */
export const onsetSeconds = (note: Pick<AlignedNote, 'milliseconds.date'>): number =>
    note['milliseconds.date'] / 1000;

/** Seconds from the start of the recording to this note's release. */
export const releaseSeconds = (note: Pick<AlignedNote, 'milliseconds.date.end'>): number =>
    note['milliseconds.date.end'] / 1000;

/** How long the note sounded, in seconds. */
export const soundedSeconds = (
    note: Pick<AlignedNote, 'milliseconds.date' | 'milliseconds.date.end'>,
): number => (note['milliseconds.date.end'] - note['milliseconds.date']) / 1000;

/** Seconds to a recorded pedal's depression. */
export const pedalOnsetSeconds = (pedal: Pick<AlignedPedal, 'milliseconds.date'>): number =>
    pedal['milliseconds.date'] / 1000;

/** How long a recorded pedal was held, in seconds. */
export const pedalHeldSeconds = (
    pedal: Pick<AlignedPedal, 'milliseconds.date' | 'milliseconds.date.end'>,
): number => (pedal['milliseconds.date.end'] - pedal['milliseconds.date']) / 1000;

/** Whether the recording sounded this note at all; an onset of `0` is the very start. */
export const wasSounded = (note: Pick<AlignedNote, 'milliseconds.date'>): boolean =>
    Number.isFinite(note['milliseconds.date']);

/** The recorded-timing fields of a note sounding from `onset` for `sounded` seconds. */
export const soundingAt = (
    onset: number,
    sounded: number,
): { 'milliseconds.date': number; 'milliseconds.date.end': number } => ({
    'milliseconds.date': onset * 1000,
    'milliseconds.date.end': (onset + sounded) * 1000,
});
