/**
 * A performance, rendered as MIDI so that it can be heard, with each note's id as a text event
 * for score following.
 */

import type { MidiFile, AnyEvent } from "midifile-ts";
import type { RecordingInfo } from "../mei/parseRecordings";
import { positionAt, switchTravel, type Travel } from "./pedalTravel";

/** A note to sound, and the id of whatever should light up while it sounds. */
export interface PlayableNote {
    id: string;
    pitch: number;
    onsetMs: number;
    offsetMs: number;
    velocity: number;
}

export interface PlayablePedal {
    type: "sustain" | "soft";
    onsetMs: number;
    durationMs: number;
    /** The line the pedal drew, where known; a switch held for `durationMs` otherwise. */
    travel?: Travel;
}

/** The stretch of the performance to play, in milliseconds from its start. */
interface PlayRange {
    fromMs: number;
    toMs: number;
}

interface AbsoluteEvent {
    absTime: number;
    event: AnyEvent;
}

/**
 * The notes and pedal movements of a performance, as a MIDI file starting at
 * the beginning of the range asked for.
 *
 * A note struck in the range keeps its release beyond it, and a pedal already down at the start
 * starts there.
 */
export function midiFileOf(
    notes: Iterable<PlayableNote>,
    pedals: Iterable<PlayablePedal> = [],
    range?: PlayRange
): MidiFile {
    const from = range?.fromMs ?? 0;
    const to = range?.toMs ?? Infinity;
    const at = (ms: number) => Math.max(0, Math.round(ms - from));

    const events: AbsoluteEvent[] = [];

    // 60 BPM at 1000 ticks per beat: one tick per millisecond
    events.push({
        absTime: 0,
        event: {
            deltaTime: 0,
            type: "meta",
            subtype: "setTempo",
            microsecondsPerBeat: 1000000,
        } as AnyEvent,
    });

    for (const note of notes) {
        if (note.onsetMs < from || note.onsetMs > to) continue;

        events.push({
            absTime: at(note.onsetMs),
            event: {
                deltaTime: 0,
                type: "meta",
                subtype: "text",
                text: note.id,
            } as AnyEvent,
        });

        events.push({
            absTime: at(note.onsetMs),
            event: {
                deltaTime: 0,
                type: "channel",
                subtype: "noteOn",
                channel: 0,
                noteNumber: note.pitch,
                velocity: note.velocity,
            } as AnyEvent,
        });

        events.push({
            absTime: at(Math.max(note.offsetMs, note.onsetMs)),
            event: {
                deltaTime: 0,
                type: "channel",
                subtype: "noteOff",
                channel: 0,
                noteNumber: note.pitch,
                velocity: 0,
            } as AnyEvent,
        });
    }

    for (const pedal of pedals) {
        if (pedal.onsetMs > to || pedal.onsetMs + pedal.durationMs < from) continue;

        const cc = pedal.type === "sustain" ? 64 : 67;
        const controller = (absTime: number, position: number): AbsoluteEvent => ({
            absTime,
            event: {
                deltaTime: 0,
                type: "channel",
                subtype: "controller",
                channel: 0,
                controllerType: cc,
                value: Math.round(position * 127),
            } as AnyEvent,
        });

        const travel = pedal.travel ?? switchTravel(pedal.durationMs);
        const standing = positionAt(travel, from - pedal.onsetMs);
        if (standing > 0) events.push(controller(0, standing));

        events.push(
            ...travel
                .filter((vertex) => pedal.onsetMs + vertex.ms > from)
                .map((vertex) => controller(at(pedal.onsetMs + vertex.ms), vertex.position)),
        );
    }

    const maxTime = events.reduce((max, e) => Math.max(max, e.absTime), 0);
    events.push({
        absTime: maxTime + 1,
        event: {
            deltaTime: 0,
            type: "meta",
            subtype: "endOfTrack",
        } as AnyEvent,
    });

    // Stable, so simultaneous events keep their order
    events.sort((a, b) => a.absTime - b.absTime);

    let prevTime = 0;
    for (const e of events) {
        e.event.deltaTime = e.absTime - prevTime;
        prevTime = e.absTime;
    }

    return {
        header: {
            formatType: 0,
            trackCount: 1,
            ticksPerBeat: 1000,
        },
        tracks: [events.map((e) => e.event)],
    };
}

/** A recording read out of an MEI, as MIDI, each note pitched from the score by its id. */
export function buildMidiFile(
    recording: RecordingInfo,
    pitchMap: Map<string, number>,
    range?: PlayRange
): MidiFile {
    const notes: PlayableNote[] = [];

    for (const [noteId, span] of recording.noteSpans) {
        const pitch = pitchMap.get(noteId);
        if (pitch === undefined) continue;

        notes.push({
            id: noteId,
            pitch,
            onsetMs: span.onsetMs,
            offsetMs: span.offsetMs,
            velocity: span.velocity,
        });
    }

    return midiFileOf(notes, recording.pedalEvents, range);
}
