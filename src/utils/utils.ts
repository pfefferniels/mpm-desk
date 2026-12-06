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
 * What to call a file, given that a title here is a sentence.
 *
 * The chain carries the title as a `<comment>`, so it is prose: spaces, punctuation and no
 * length worth trusting. Handed straight to a download, a slash becomes a path separator and a
 * colon becomes one on macOS, and the file lands somewhere nobody asked for or not at all.
 *
 * So: the first few words, letters and digits only, hyphen-joined, and `reconstruction` where
 * that leaves nothing. A title of pure punctuation leaves nothing too, which is why the fallback
 * is tested after the stripping.
 *
 * Two lines are not obvious. Decomposing to NFKD *and* dropping the combining marks is what turns
 * `Überschrift` into `uberschrift`; without the second step the mark is simply not a letter and
 * the title comes out `u-berschrift`. And the trim runs *after* the truncation, since a cut at
 * sixty characters usually lands mid-word and would leave its hyphen dangling.
 *
 * The extension is the caller's: the archive is `.zip`, the markup desk's render is `.mid`, and
 * they are the same document under two names.
 */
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

/** `count(3, 'note')` ⇒ `3 notes`, `count(1, 'note')` ⇒ `1 note`: a plural by `s`, which is all anything here asks of one. */
export const count = (n: number, what: string) => `${String(n)} ${what}${n === 1 ? '' : 's'}`;

/** Whether two sets hold the same members — for a state setter that must not re-render on an equal set. */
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
 * One tick is one millisecond (`ticksPerBeat: 1`, `microsecondsPerBeat: 1000`), and every note-on
 * carries a text meta event holding the note's **symbolic date**. That is a desk-preview
 * convention and NOT the one `PlaybackProvider` uses — espressivo's render writes the note's
 * `xml:id` into the same slot. Both are here on purpose, and neither can read the other's.
 *
 * ## Absent physical timing means "play it as written"
 *
 * A caller that *deletes* `milliseconds.date` before calling gets the passage on the symbolic
 * grid instead of as recorded, at `date / 1000`. Several desks rely on that to preview a
 * correction against the score rather than against the roll, so the fallback is load-bearing.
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
            // Seconds throughout. The alignment holds milliseconds; `noteTiming` is the one
            // place that divides, so that the thousandfold error cannot be written here.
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
