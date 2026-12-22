import { AnyEvent, MidiFile } from "midifile-ts";
import type { AlignedNote } from "../fitting/alignment";
import { onsetSeconds, soundedSeconds } from "../desks/noteTiming";

export const downloadAsFile = (
    content: string | ArrayBuffer | Blob,
    filename: string,
    mimeType = 'text/plain') => {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

/**
 * A file name stem for a document title: its first words, letters and digits only,
 * hyphen-joined, lower case, or `reconstruction` where that leaves nothing.
 */
// [knowledge] NFKD and dropping the marks turns `Ü` into `u`; trim after truncating so a cut
// mid-word leaves no dangling hyphen.
export const documentSlug = (title: string): string => {
    const slug = title
        .normalize('NFKD')
        .replace(/\p{Mark}+/gu, '')
        .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
        .slice(0, 60)
        .replace(/^-+|-+$/g, '')
        .toLowerCase();
    return slug || 'reconstruction';
};

export type PartialBy<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>

/** `count(3, 'note')` ⇒ `3 notes`, `count(1, 'note')` ⇒ `1 note`. */
export const count = (n: number, what: string) => `${String(n)} ${what}${n === 1 ? '' : 's'}`;

/** Whether two sets hold the same members. */
export const setsEqual = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean => {
    if (a.size !== b.size) return false;
    for (const item of a) {
        if (!b.has(item)) return false;
    }
    return true;
};

/**
 * A few notes as an in-memory MIDI file, for a desk to audition on hover.
 *
 * One tick is one millisecond, and every note-on carries a text meta event holding the note's
 * symbolic date, unlike espressivo's renders, which carry its `xml:id`. A note without
 * `milliseconds.date` plays at its symbolic date, `date / 1000` seconds.
 */
export const asMIDI = (
    notes_: PartialBy<AlignedNote, 'milliseconds.date' | 'milliseconds.date.end'>[],
): MidiFile | undefined => {
    if (!notes_.length) return

    const events: AnyEvent[] = []

    type NoteEvent = {
        type: 'on' | 'off',
        at: number,
        pitch: number,
        velocity: number,
        date: number
    }

    const notes = notes_
        .reduce((prev, curr) => {
            // Seconds throughout; `noteTiming` converts the alignment's milliseconds.
            const at = curr["milliseconds.date"] === undefined
                ? curr.date / 1000
                : onsetSeconds(curr as AlignedNote)
            const held = curr["milliseconds.date.end"] === undefined || curr["milliseconds.date"] === undefined
                ? curr.duration / 1000
                : soundedSeconds(curr as AlignedNote)

            prev.push({
                type: 'on',
                at,
                velocity: curr.velocity,
                pitch: curr["midi.pitch"],
                date: curr.date
            })

            prev.push({
                type: 'off',
                at: at + held,
                velocity: curr.velocity,
                pitch: curr["midi.pitch"],
                date: curr.date + curr.duration
            })

            return prev
        }, [] as NoteEvent[])
        .sort((a, b) => a.at - b.at)

    const initialTime = notes[0].at
    for (const note of notes) note.at -= initialTime

    let currentTime = 0
    events.push({
        type: 'meta',
        subtype: 'setTempo',
        microsecondsPerBeat: 1000,
        deltaTime: 0
    })
    for (const event of notes) {
        const deltaTimeMs = (event.at - currentTime) * 1000

        if (event.type === 'on') {
            if (event.velocity > 0) {
                events.push({
                    type: 'channel',
                    subtype: 'noteOn',
                    noteNumber: event.pitch,
                    velocity: +event.velocity.toFixed(0),
                    deltaTime: deltaTimeMs,
                    channel: 0
                })
            }

            events.push({
                type: 'meta',
                subtype: 'text',
                text: event.date.toString(),
                deltaTime: 0
            })
        }
        else if (event.type === 'off') {
            events.push({
                type: 'channel',
                subtype: 'noteOff',
                noteNumber: event.pitch,
                velocity: +event.velocity.toFixed(0),
                deltaTime: deltaTimeMs,
                channel: 0
            })
        }

        currentTime = event.at
    }

    return {
        header: {
            ticksPerBeat: 1,
            formatType: 0,
            trackCount: 1
        },
        tracks: [events]
    }
}
