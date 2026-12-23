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

/** Minimum spacing between re-renders while the zoom or exaggeration knob moves in playback. */
const MIN_UPDATE_INTERVAL_MS = 100;

/** How far a slow machine is allowed to stretch that interval, as a multiple of its own cost. */
const BACKOFF_FACTOR = 3;

/** How far past the dispatch frontier, `getTransportSeconds()`, a splice anchor must sit. */
const ANCHOR_LEAD_S = 0.02;

/** How long playback runs past the last note, so the final chord decays rather than damps. */
const TAIL_MS = 900;

function computeSketchiness(stretchX: number): number {
    if (stretchX >= SKETCH_THRESHOLD) return 1.0;
    const t = (SKETCH_THRESHOLD - stretchX) / SKETCH_THRESHOLD;
    return 1 + (SKETCH_MAX - 1) * t * t;
}

/** The time of the rendering's last event, in its own milliseconds. */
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
    /** Whether a press of play waits for the samples, to start when they arrive unless stopped. */
    isPending: boolean;
    play: (options?: PlayOptions) => void;
    stop: () => void;
    exaggeration: number;
    setExaggeration: (value: number) => void;
    /** Calls `listener` with every note as it sounds, and returns the unsubscribe. */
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
    /** Whether the MPM has anything to hear; otherwise the transport offers it disabled. */
    canPlay?: boolean;
    children: ReactNode;
}

/** Why the MPM cannot be played where it has nothing in it. */
const NOTHING_TO_PLAY = 'Nothing to play yet';

/** Offers the MPM on the app bar's transport as the document's own option. */
const OfferThePerformance = ({ canPlay }: { canPlay: boolean }) => {
    const { isPlaying, isPending, play, stop } = usePlayback();
    useTransportOptions(
        [
            {
                key: 'mpm',
                label: 'The MPM',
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

/** The MPM's playback, and the app bar's transport over it and every desk's player. */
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

    /** The documents a waiting press was made for; it is pending only while they are current. */
    const [pending, setPending] = useState<{ msm: string; mpm: string } | null>(null);
    const cancelPendingRef = useRef<(() => void) | null>(null);
    const isPending = pending !== null
        && pending.msm === scoreMsm
        && pending.mpm === performanceMpm
        && piano.status !== 'error';

    /** How loose the zoom makes the rendering; the viewer plays the reconstruction as published. */
    const sketchiness = editable ? computeSketchiness(stretchX) : 1;

    // Refs keep the callbacks and the context value stable.
    const scoreMsmRef = useLatest(scoreMsm);
    const performanceMpmRef = useLatest(performanceMpm);
    const dateByNoteIdRef = useLatest(dateByNoteId);
    const sketchinessRef = useLatest(sketchiness);
    const pianoRef = useLatest(piano);

    const lastNoteIdRef = useRef<string | null>(null);
    const playOptionsRef = useRef<PlayOptions | undefined>(undefined);
    const isPlayingRef = useRef(false);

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

    /** Drops a press that is waiting for the samples. */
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

    /** The listener every schedule, initial or spliced, reports its notes to. */
    const noteListener = useCallback((event: AnyEvent) => {
        if (event.type !== 'meta' || event.subtype !== 'text') return;
        // Only identified notes are anchors; an unknown one would restart the piece on resume.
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
     * Arms the stop at the end of what is playing, replacing any armed before.
     *
     * Re-arm it for every rendering installed: exaggeration rescales time under a running piece.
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
     * Installs a rendering, discarding what was scheduled, and returns whether the piano started.
     *
     * With `resume`, picks up at the last heard note's place in the new rendering, without
     * damping what sounds. `piano` is the one to play on, which can be newer than `pianoRef`'s.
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
     * Plays from the top, now or once the samples arrive.
     *
     * A waiting press is cancelled by `stop()`, another press, a change of document or unmounting.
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

    /** Swaps in a rendering at the new knob position without stopping the transport. */
    // [knowledge] Splice at the next onset rather than stop and seek: stopping damps every
    // sounding note and the pedal resonance, and re-strikes the note it lands on.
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
            // Past the last shared note there is nothing to glue; the current rendering plays out.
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
            // Nothing was cancelled: the next tick tries again with a fresh anchor.
            if (result.reason === 'stale' || result.reason === 'backwards') return;
        }

        // No seamless path (hardware output, or samples loading): restart and seek, undamped.
        startPlayback(options, rendered);
    }, [armStop, buildRequest, noteListener, pianoRef, startPlayback]);

    const scheduleUpdate = useCallback(() => {
        if (!isPlayingRef.current) return;
        const wait = lastUpdateRef.current + intervalRef.current - Date.now();
        if (wait <= 0) {
            applyUpdate();
            return;
        }
        // The armed trailing call reads the refs when it fires.
        if (throttleTimerRef.current) return;
        throttleTimerRef.current = setTimeout(() => {
            throttleTimerRef.current = null;
            applyUpdate();
        }, wait);
    }, [applyUpdate]);

    const prevSketchinessRef = useRef(sketchiness);
    useEffect(() => {
        const prev = prevSketchinessRef.current;
        prevSketchinessRef.current = sketchiness;

        if (!isPlayingRef.current || prev === sketchiness) return;
        scheduleUpdate();
    }, [sketchiness, scheduleUpdate]);

    const prevExaggerationRef = useRef(exaggeration);
    useEffect(() => {
        const prev = prevExaggerationRef.current;
        prevExaggerationRef.current = exaggeration;

        if (!isPlayingRef.current || prev === exaggeration) return;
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

/** Stops the MPM's playback, for a desk that plays the piano itself; undefined with no provider. */
export const useStopPlayback = (): (() => void) | undefined => useContext(PlaybackContext)?.stop;

export const usePlayback = (): PlaybackContextValue => {
    const context = useContext(PlaybackContext);
    if (!context) {
        throw new Error('usePlayback must be used within a PlaybackProvider');
    }
    return context;
};
