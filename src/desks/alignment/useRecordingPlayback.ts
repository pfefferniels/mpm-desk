/**
 * Plays the recording itself (the MIDI file, not what the chain wrote), or any stretch of it,
 * lighting wherever the caller says each sounding note is drawn.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { usePiano, whenSamplesArrive, type Piano } from "../../performance/piano";
import type { TransportOption } from "../../hooks/Transport";
import type { AnyEvent } from "midifile-ts";
import {
    midiFileOf,
    type PlayableNote,
    type PlayablePedal,
} from "../../performance/buildMidiFile";

/** How long a note stays lit after it is struck */
const HIGHLIGHT_MS = 600;

/** The class a sounding note is lit with; the styles are per view */
const PLAYING_CLASS = "note-playing";

/** Silence allowed after the last note before the transport is called finished */
const TAIL_MS = 400;

interface PlaybackOptions {
    notes: readonly PlayableNote[];
    pedals?: readonly PlayablePedal[];
    /**
     * Where the note with this id is drawn, the first being the one scrolled to; by default the
     * element with its `data-id`.
     */
    elementsFor?: (id: string) => readonly Element[];
}

export interface Playback {
    /** How long the whole performance runs, in milliseconds */
    durationMs: number;
    /** The stretch that pressing play would sound */
    range: [number, number];
    setRange: (range: [number, number]) => void;
    /** Whether the range still covers the whole performance */
    whole: boolean;
    playing: boolean;
    /** A press waits for the samples, and starts by itself once they arrive; `stop` cancels it */
    pending: boolean;
    play: () => void;
    /** Sounds one stretch of the performance, leaving the range as it is */
    playStretch: (fromMs: number, toMs: number) => void;
    stop: () => void;
    /** Whether the piano is ready, loading or failed; `undefined` until something asks for sound */
    status: "loading" | "done" | "error" | undefined;
}

/** A moment of a performance, as minutes and seconds */
export function clock(ms: number): string {
    const seconds = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const byDataId = (id: string) =>
    document.querySelector(
        `[data-id="${typeof CSS?.escape === "function" ? CSS.escape(id) : id}"]`
    );

function clearHighlights() {
    for (const element of document.querySelectorAll(`.${PLAYING_CLASS}`)) {
        element.classList.remove(PLAYING_CLASS);
    }
}

export function useRecordingPlayback({ notes, pedals, elementsFor }: PlaybackOptions): Playback {
    const piano = usePiano();
    const [playing, setPlaying] = useState(false);
    /** The chosen stretch, with the duration it was chosen for, so another performance resets it */
    const [chosen, setChosen] = useState<{ of: number; range: [number, number] }>();
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    /** Cancels a press that is waiting for the samples; `stop` calls it */
    const pending = useRef<(() => void) | null>(null);
    const [waiting, setWaiting] = useState(false);
    // [knowledge] The latest `stop`, for callbacks made in an earlier render: `usePiano` returns
    // a new object every render, and an old `stop` holds a piano since replaced.
    const latest = useRef<() => void>(() => {});

    const durationMs = useMemo(
        () => notes.reduce((longest, note) => Math.max(longest, note.offsetMs), 0),
        [notes]
    );

    const range: [number, number] =
        chosen && chosen.of === durationMs ? chosen.range : [0, durationMs];

    const stop = () => {
        pending.current?.();
        pending.current = null;
        setWaiting(false);
        clearTimeout(timer.current);
        timer.current = undefined;
        piano.stop();
        setPlaying(false);
        clearHighlights();
    };

    /** Lights the note a sounding event belongs to, wherever it is drawn */
    const light = (event: AnyEvent) => {
        if (event.type !== "meta" || event.subtype !== "text" || !("text" in event)) return;

        const id = (event as AnyEvent & { text: string }).text;
        const drawn = byDataId(id);
        const elements = elementsFor ? elementsFor(id) : drawn ? [drawn] : [];
        if (elements.length === 0) return;

        for (const element of elements) element.classList.add(PLAYING_CLASS);
        elements[0].scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
        setTimeout(() => {
            for (const element of elements) element.classList.remove(PLAYING_CLASS);
        }, HIGHLIGHT_MS);
    };

    const playStretch = (fromMs: number, toMs: number) => {
        const playable = notes.filter(
            (note) => note.onsetMs >= fromMs && note.onsetMs <= toMs
        );
        if (playable.length === 0) return;

        stop();
        const file = midiFileOf(playable, pedals, { fromMs, toMs });
        // The end of the sound, worked out here: the transport runs on after the last note
        const last = playable.reduce((end, note) => Math.max(end, note.offsetMs), fromMs);

        const start = (ready: Piano) => {
            if (!ready.play(file, light)) return false;
            setPlaying(true);
            timer.current = setTimeout(() => latest.current(), last - fromMs + TAIL_MS);
            return true;
        };
        if (start(piano)) return;

        // Refused while the samples load (the first press sends for them): it starts by itself
        // once they arrive, unless `stop` cancels it
        const cancel = whenSamplesArrive((arrived) => {
            pending.current = null;
            setWaiting(false);
            start(arrived);
        });
        if (!cancel) return;
        pending.current = cancel;
        setWaiting(true);
    };

    const play = () => {
        playStretch(range[0], range[1]);
    };

    // Leaving, or loading another performance, silences this one.
    // [knowledge] Through `latest`: an effect keyed on `stop` would stop the sound as it starts.
    useEffect(() => {
        latest.current = stop;
    });
    useEffect(() => () => latest.current(), [durationMs]);

    return {
        durationMs,
        range,
        setRange: (range) => setChosen({ of: durationMs, range }),
        whole: range[0] === 0 && range[1] === durationMs,
        playing,
        pending: waiting,
        play,
        playStretch,
        stop,
        status: piano.status,
    };
}

/**
 * The recording, as the desk offers it to the app bar's transport: the stretch the range says,
 * or why there is none.
 */
export const recordingOption = (playback: Playback): TransportOption => ({
    key: "recording",
    label: "The recording",
    detail: `${clock(playback.range[0])} – ${clock(playback.range[1])}`,
    ...(playback.durationMs === 0 && { unavailable: "No recording aligned yet" }),
    sounding: playback.playing || playback.pending,
    pending: playback.pending && !playback.playing,
    play: playback.play,
    stop: playback.stop,
});
