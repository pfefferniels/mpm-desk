import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { usePiano, whenSamplesArrive, type Piano } from '../performance/piano';
import type { AnyEvent } from 'midifile-ts';
import { renderCached, type RenderRequest, type Rendered } from '../utils/espressivo';
import { UNIDENTIFIED_NOTE, pickAnchor } from '../utils/anchor';
import { useZoom } from './ZoomProvider';
import { useEditable } from './Editing';
import { useLatest } from './useLatest';
import { TransportProvider, useTransportOptions } from './Transport';

const SKETCH_THRESHOLD = 10;
const SKETCH_MAX = 1.5;

/**
 * Minimum spacing between mid-playback updates, shared by the zoom and exaggeration knobs.
 *
 * Leading edge, so the first nudge of a drag is audible at once — debouncing on the trailing edge
 * alone gives a continuous drag no audio change at all until the finger stops. Trailing edge too,
 * so the value the drag ends on always lands.
 *
 * Notes attack roughly every 330 ms in this piece, and an update can only manifest at an attack,
 * so ten a second is already more than the music can express.
 */
const MIN_UPDATE_INTERVAL_MS = 100;

/** How far a slow machine is allowed to stretch that interval, as a multiple of its own cost. */
const BACKOFF_FACTOR = 3;

/**
 * How far ahead of the dispatch frontier an anchor must sit.
 *
 * Only a hair is needed: `getTransportSeconds()` already reports `currentTime + lookAhead`, so
 * anything past it provably has not been dispatched. The real spacing between updates comes from
 * note density, not from this number.
 */
const ANCHOR_LEAD_S = 0.02;

/**
 * How long playback is left running past the last note.
 *
 * The final chord is still ringing when its onset has passed, and stopping the transport damps
 * it. A little tail lets it decay instead of being cut off mid-sound.
 */
const TAIL_MS = 900;

function computeSketchiness(stretchX: number): number {
    if (stretchX >= SKETCH_THRESHOLD) return 1.0;
    const t = (SKETCH_THRESHOLD - stretchX) / SKETCH_THRESHOLD;
    return 1 + (SKETCH_MAX - 1) * t * t;
}

/**
 * When the piece is over, in the rendering's own milliseconds: its last event. `events` is sorted
 * by `abs`.
 */
const endOfPlayback = (rendered: Rendered): number | undefined => rendered.events.at(-1)?.abs;

interface PlayOptions {
    exaggerate?: number;
}

export interface PlaybackNoteEvent {
    noteId: string;
    /** Symbolic date (ticks) of the sounding note. */
    date: number;
}

type NoteEventListener = (event: PlaybackNoteEvent) => void;

interface PlaybackContextValue {
    isPlaying: boolean;
    /**
     * A press of play was refused because the samples were still coming, and will start by itself
     * once they are here. `stop()` cancels it, and a transport offers Stop meanwhile.
     */
    isPending: boolean;
    play: (options?: PlayOptions) => void;
    stop: () => void;
    exaggeration: number;
    setExaggeration: (value: number) => void;
    /**
     * Hear every note as it sounds — how anything follows the playhead. Returns the unsubscribe.
     *
     * A subscription rather than an option on `play()`: who plays and who follows are different
     * questions, and the same run may be followed by a desk or by nothing at all.
     */
    subscribeNoteEvents: (listener: NoteEventListener) => () => void;
}

const PlaybackContext = createContext<PlaybackContextValue | null>(null);

interface PlaybackProviderProps {
    /** The score as MSM XML. */
    scoreMsm: string;
    /** The performance as MPM XML. */
    performanceMpm: string;
    /** Note `xml:id` ⇒ symbolic date, for reporting where the playhead is. */
    dateByNoteId: Map<string, number>;
    /**
     * Whether the MPM has anything to hear yet. Where it has not, the transport still offers it,
     * greyed out, with why.
     */
    canPlay?: boolean;
    children: ReactNode;
}

/** Why the MPM cannot be played where it has nothing in it. */
const NOTHING_TO_PLAY = 'Nothing to play yet — the chain has written no instructions';

/**
 * The document's own option on the app bar's transport: the MPM, which is there whatever desk is
 * open. A component rather than a call in the provider, which renders the transport it offers to.
 */
const OfferThePerformance = ({ canPlay }: { canPlay: boolean }) => {
    const { isPlaying, isPending, play, stop } = usePlayback();
    useTransportOptions(
        [
            {
                key: 'mpm',
                label: 'The MPM',
                detail: 'The whole piece, as the performance renders it',
                ...(!canPlay && { unavailable: NOTHING_TO_PLAY }),
                sounding: isPlaying || isPending,
                pending: isPending && !isPlaying,
                play: () => play(),
                stop,
            },
        ],
        { document: true },
    );
    return null;
};

/**
 * The MPM's playback, and the app bar's transport over it and every desk's player (see
 * `Transport.tsx`), which offers the MPM as the document's own option.
 */
export const PlaybackProvider = ({
    scoreMsm,
    performanceMpm,
    dateByNoteId,
    canPlay = true,
    children,
}: PlaybackProviderProps) => {
    const piano = usePiano();
    const { stretchX } = useZoom();
    const editable = useEditable();
    const [isPlaying, setIsPlaying] = useState(false);
    const [exaggeration, setExaggeration] = useState(1.0);

    /**
     * The documents a press that is waiting for the samples was made for.
     *
     * It is pending only while they are still the documents playback has. A press made for one
     * document does not start on another, and holding what it was made for is how an edit made
     * meanwhile cancels it, without an effect to notice the edit.
     */
    const [pending, setPending] = useState<{ msm: string; mpm: string } | null>(null);
    const cancelPendingRef = useRef<(() => void) | null>(null);
    const isPending = pending !== null
        && pending.msm === scoreMsm
        && pending.mpm === performanceMpm
        && piano.status !== 'error';

    /**
     * How loose the zoom makes the rendering: in the editor only.
     *
     * The viewer plays the reconstruction as it is published, at every zoom. Nothing on its
     * screen says that zooming out exaggerates what is heard, and a reader comparing a curve
     * against the recording has to hear the curve that is drawn, not one stretched by up to half
     * again because the plot was made smaller to see more of it.
     */
    const sketchiness = editable ? computeSketchiness(stretchX) : 1;

    // Store props and the unstable usePiano() references in refs so downstream callbacks and the
    // context value stay stable.
    const scoreMsmRef = useLatest(scoreMsm);
    const performanceMpmRef = useLatest(performanceMpm);
    const dateByNoteIdRef = useLatest(dateByNoteId);
    const sketchinessRef = useLatest(sketchiness);
    const pianoRef = useLatest(piano);

    // Track playback state for mid-playback updates
    const lastNoteIdRef = useRef<string | null>(null);
    const playOptionsRef = useRef<PlayOptions | undefined>(undefined);
    const isPlayingRef = useRef(false);

    // Throttle bookkeeping
    const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastUpdateRef = useRef(0);
    const intervalRef = useRef(MIN_UPDATE_INTERVAL_MS);

    const noteEventListenersRef = useRef(new Set<NoteEventListener>());
    const subscribeNoteEvents = useCallback((listener: NoteEventListener) => {
        noteEventListenersRef.current.add(listener);
        return () => {
            noteEventListenersRef.current.delete(listener);
        };
    }, []);

    /** Drop a press that is waiting for the samples, so that it never starts. */
    const cancelPending = useCallback(() => {
        cancelPendingRef.current?.();
        cancelPendingRef.current = null;
        setPending(null);
    }, []);

    // Nothing may start once the provider is gone.
    useEffect(() => () => cancelPendingRef.current?.(), []);

    const stop = useCallback(() => {
        cancelPending();
        pianoRef.current.stop();
        setIsPlaying(false);
        isPlayingRef.current = false;
        lastNoteIdRef.current = null;
        playOptionsRef.current = undefined;
        if (throttleTimerRef.current) {
            clearTimeout(throttleTimerRef.current);
            throttleTimerRef.current = null;
        }
        if (stopTimerRef.current) {
            clearTimeout(stopTimerRef.current);
            stopTimerRef.current = null;
        }
    }, [cancelPending, pianoRef]);

    /**
     * The one note listener, shared by the initial play and every later splice — a spliced-in
     * schedule has to keep reporting where the playhead is, and keep the resume anchor current.
     */
    const noteListener = useCallback((event: AnyEvent) => {
        if (event.type !== 'meta' || event.subtype !== 'text') return;
        // Only identified notes are anchors; `'unknown'` would resolve to nothing and,
        // on the fallback path, restart the piece from bar 1.
        if (event.text !== UNIDENTIFIED_NOTE) lastNoteIdRef.current = event.text;

        if (noteEventListenersRef.current.size === 0) return;
        const date = dateByNoteIdRef.current.get(event.text);
        if (date === undefined) return;
        noteEventListenersRef.current.forEach(listener => listener({ noteId: event.text, date }));
    }, [dateByNoteIdRef]);

    const buildRequest = useCallback((options: PlayOptions | undefined): RenderRequest => {
        const request: RenderRequest = {
            msm: scoreMsmRef.current,
            mpm: performanceMpmRef.current,
            sketchiness: sketchinessRef.current,
        };
        if (options?.exaggerate !== undefined) request.exaggerate = options.exaggerate;
        return request;
    }, [scoreMsmRef, performanceMpmRef, sketchinessRef]);

    /**
     * Stop once what is playing has been heard through.
     *
     * The transport runs on past the last event of its own accord, so this is the only thing that
     * puts `isPlaying` back when nobody presses stop — otherwise the button sits on Stop over
     * silence.
     *
     * Re-armed against every rendering that gets installed, never carried over: the exaggeration
     * knob rescales time under a running piece, so how long is left is a property of the rendering
     * that is playing rather than of the click that started it.
     */
    const armStop = useCallback((endMs: number | undefined, piano: Piano = pianoRef.current) => {
        if (stopTimerRef.current) {
            clearTimeout(stopTimerRef.current);
            stopTimerRef.current = null;
        }
        if (endMs === undefined) return;
        const { offset } = piano.getSchedule() ?? { offset: 0 };
        const left = endMs + offset * 1000 - piano.getTransportSeconds() * 1000;
        stopTimerRef.current = setTimeout(() => {
            stopTimerRef.current = null;
            stop();
        }, Math.max(0, left + TAIL_MS));
    }, [pianoRef, stop]);

    /**
     * Install a rendering from the top, discarding whatever was scheduled.
     *
     * With `resume`, the piece picks up where the last heard note sits in the *new* rendering —
     * which is somewhere else entirely, since exaggeration stretches the piece by up to a fifth.
     * The transport still restarts, so there is a short hole in the rhythm, but nothing is damped:
     * no `stopAll()` is called on the way through, so the sounding notes ring on. Re-striking the
     * note it lands on is a no-op while that note is still held.
     *
     * Returns whether it started. The piano refuses while its samples are still coming, and the
     * one it is handed is the one to play on: a press that waited for them gets the piano that
     * arrived, where `pianoRef` still holds the one that refused.
     */
    const startPlayback = useCallback((
        options: PlayOptions | undefined,
        resume: Rendered | null,
        piano: Piano = pianoRef.current,
    ): boolean => {
        try {
            const rendered = resume ?? renderCached(buildRequest(options));
            const noteId = resume ? lastNoteIdRef.current : null;
            if (!piano.play(rendered.file, noteListener)) return false;
            const startMs = noteId === null ? undefined : rendered.noteIds.get(noteId);
            if (startMs !== undefined) piano.jumpTo(startMs / 1000);
            setIsPlaying(true);
            isPlayingRef.current = true;
            armStop(endOfPlayback(rendered), piano);
            return true;
        } catch (error) {
            console.error('Playback error:', error);
            return false;
        }
    }, [armStop, buildRequest, noteListener, pianoRef]);

    /**
     * Play from the top, now or, when the samples are still coming, as soon as they are here.
     *
     * The first press on a visit is the one that sends for them, and it used to be refused like
     * any other while they loaded, so hearing anything took a second press nothing asked for. It
     * now waits instead, and starts by itself unless something cancels it first: `stop()`, another
     * press, a change of document, or the provider going away.
     */
    const play = useCallback((options?: PlayOptions) => {
        cancelPending();
        lastNoteIdRef.current = null;
        playOptionsRef.current = options;
        lastUpdateRef.current = Date.now();
        if (startPlayback(options, null)) return;

        const msm = scoreMsmRef.current;
        const mpm = performanceMpmRef.current;
        const cancel = whenSamplesArrive((arrived) => {
            cancelPendingRef.current = null;
            setPending(null);
            if (scoreMsmRef.current !== msm || performanceMpmRef.current !== mpm) return;
            lastUpdateRef.current = Date.now();
            startPlayback(options, null, arrived);
        });
        if (!cancel) return;
        cancelPendingRef.current = cancel;
        setPending({ msm, mpm });
    }, [cancelPending, performanceMpmRef, scoreMsmRef, startPlayback]);

    /**
     * Swap in a rendering at the new knob position without stopping the transport.
     *
     * The transport never stops: the two renderings are glued at the next note onset, so nothing
     * before the seam is disturbed and nothing is struck twice. Stopping the piano to re-render
     * and seek back in would damp every sounding note and every bit of pedal resonance and then
     * re-strike the note it landed on, which makes moving the knob sound like an event rather
     * than like a value moving.
     */
    const applyUpdate = useCallback(() => {
        lastUpdateRef.current = Date.now();
        if (!isPlayingRef.current) return;

        const startedAt = performance.now();
        const options = playOptionsRef.current;

        let rendered: Rendered;
        try {
            rendered = renderCached(buildRequest(options));
        } catch (error) {
            console.error('Playback error:', error);
            return;
        }

        const { splice, canSplice, getSchedule, getTransportSeconds } = pianoRef.current;
        const schedule = getSchedule();
        if (canSplice && schedule) {
            const notBefore = Math.max(getTransportSeconds() + ANCHOR_LEAD_S, schedule.from);
            const anchor = pickAnchor(schedule, rendered.noteIds, notBefore);
            // Past the last note the two renderings share, there is nothing to glue: let the
            // current one play out rather than reaching for a restart at the very end.
            if (!anchor) return;

            const result = splice({ events: rendered.events, anchor, cb: noteListener });
            if (result.ok) {
                // The seam rescales what is left, so the remaining time is re-read here.
                armStop(endOfPlayback(rendered));
                intervalRef.current = Math.max(
                    MIN_UPDATE_INTERVAL_MS,
                    (performance.now() - startedAt) * BACKOFF_FACTOR,
                );
                return;
            }
            // The playhead outran the anchor, or the anchor went backwards: nothing was cancelled,
            // so simply try again on the next tick with a fresh one.
            if (result.reason === 'stale' || result.reason === 'backwards') return;
        }

        // No seamless path (hardware output, or samples still loading): restart and seek back in,
        // without a `stopAll()` on the way, which would damp everything sounding.
        startPlayback(options, rendered);
    }, [armStop, buildRequest, noteListener, pianoRef, startPlayback]);

    const scheduleUpdate = useCallback(() => {
        if (!isPlayingRef.current) return;
        const wait = lastUpdateRef.current + intervalRef.current - Date.now();
        if (wait <= 0) {
            applyUpdate();
            return;
        }
        // A trailing call is already armed; it reads the refs at fire time, so it picks up
        // whatever the drag has reached by then.
        if (throttleTimerRef.current) return;
        throttleTimerRef.current = setTimeout(() => {
            throttleTimerRef.current = null;
            applyUpdate();
        }, wait);
    }, [applyUpdate]);

    // Re-render on zoom change during playback, wherever the zoom changes what is heard
    const prevSketchinessRef = useRef(sketchiness);
    useEffect(() => {
        const prev = prevSketchinessRef.current;
        prevSketchinessRef.current = sketchiness;

        if (!isPlayingRef.current || prev === sketchiness) return;
        scheduleUpdate();
    }, [sketchiness, scheduleUpdate]);

    // Re-render on exaggeration change during playback
    const prevExaggerationRef = useRef(exaggeration);
    useEffect(() => {
        const prev = prevExaggerationRef.current;
        prevExaggerationRef.current = exaggeration;

        if (!isPlayingRef.current || prev === exaggeration) return;
        // Carry the new value into the next rendering.
        playOptionsRef.current = { ...playOptionsRef.current, exaggerate: exaggeration };
        scheduleUpdate();
    }, [exaggeration, scheduleUpdate]);

    const value = useMemo(() => ({
        isPlaying,
        isPending,
        play,
        stop,
        exaggeration,
        setExaggeration,
        subscribeNoteEvents,
    }), [isPlaying, isPending, play, stop, exaggeration, subscribeNoteEvents]);

    return (
        <PlaybackContext value={value}>
            <TransportProvider>
                <OfferThePerformance canPlay={canPlay} />
                {children}
            </TransportProvider>
        </PlaybackContext>
    );
};

/**
 * What stops the MPM's playback, for a desk that plays on the piano itself and has to take it
 * from the MPM first: where it plays from somewhere the transport does not start it, as a
 * reading's button in a legend. Undefined where there is no transport, as for a desk mounted
 * on its own.
 */
export const useStopPlayback = (): (() => void) | undefined => useContext(PlaybackContext)?.stop;

export const usePlayback = (): PlaybackContextValue => {
    const context = useContext(PlaybackContext);
    if (!context) {
        throw new Error('usePlayback must be used within a PlaybackProvider');
    }
    return context;
};
