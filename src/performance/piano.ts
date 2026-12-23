/**
 * The piano, gated on its samples.
 *
 * A play the samples cannot serve is refused and counted, and the first request for sound starts
 * the download, whose progress is exposed for display.
 */
// [knowledge] Import `usePiano` from here, never from `react-pianosound`: `@tonejs/piano` drops
// notes silently until its samples arrive, and only this module gates that.

import { useMemo, useSyncExternalStore } from 'react'
import type { usePiano as usePianoSound } from 'react-pianosound'

/** Velocity layers to load: what `PianoProvider` mounts the piano with, and the count below. */
export const PIANO_VELOCITIES = 3

/** Where `@tonejs/piano` fetches its samples from: its default `url`. */
const SAMPLE_URL = 'https://tambien.github.io/Piano/audio/'

/** How many sample files the download comes to: 30 notes per velocity layer, and the pedal's 4. */
// [knowledge] Counted, not measured in bytes: the sample host sends no `Timing-Allow-Origin`, so
// every transfer reports zero bytes.
const SAMPLED_NOTES = 30
const PEDAL_SAMPLES = 4
const TOTAL_SAMPLES = SAMPLED_NOTES * PIANO_VELOCITIES + PEDAL_SAMPLES

const arrived = new Set<string>()
let refusals = 0

const listeners = new Set<() => void>()
const announce = () => listeners.forEach((listener) => listener())

let observer: PerformanceObserver | null = null

/** Counts the samples as they land, including those that arrived earlier. */
// [knowledge] An observer, not `getEntriesByType`: the 250-entry resource timing buffer can fill
// and hide samples.
const watchSamples = () => {
    const supported = typeof PerformanceObserver === 'function'
        && (PerformanceObserver.supportedEntryTypes ?? []).includes('resource')
    if (observer || !supported) return

    observer = new PerformanceObserver((list) => {
        const before = arrived.size
        for (const entry of list.getEntries()) {
            if (entry.name.startsWith(SAMPLE_URL)) arrived.add(entry.name)
        }
        if (arrived.size === before) return
        if (arrived.size >= TOTAL_SAMPLES) {
            observer?.disconnect()
            observer = null
        }
        announce()
    })
    observer.observe({ type: 'resource', buffered: true })
}

const subscribe = (listener: () => void) => {
    watchSamples()
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export type Piano = ReturnType<typeof usePianoSound>

/** Whether anything has asked to be heard yet; the download waits for it. */
let wanted = false

/** The piano `PianoProvider` mounted, as the library's own hook last handed it over. */
let mounted: Piano | null = null

/** The presses waiting for the samples, each to be started with the piano once they are here. */
const arrivals = new Set<(piano: Piano) => void>()

/** Sends for the samples, by having `PianoProvider` mount the piano. */
const want = () => {
    if (wanted) return
    wanted = true
    announce()
}

/** Whether the piano should be mounted, which is what `PianoProvider` watches. */
export const useSoundWanted = (): boolean =>
    useSyncExternalStore(subscribe, () => wanted, () => false)

/**
 * Publishes what the library's `usePiano` returned, or `null` once the piano is gone, and starts
 * any press waiting for the samples.
 */
// [knowledge] Call after every render of the hook's holder: each render returns a new object
// whose `play` closes over that render's piano and status.
export const publishPiano = (piano: Piano | null) => {
    mounted = piano
    announce()
    if (piano?.status !== 'done' || arrivals.size === 0) return
    const starts = [...arrivals]
    arrivals.clear()
    for (const start of starts) start(piano)
}

/**
 * Starts `start` with the piano once the samples arrive, and returns what cancels it, or `null`
 * when the samples are not on their way.
 *
 * For a transport, which must cancel a press no longer valid for its document. An audition that
 * was refused stays refused.
 */
export const whenSamplesArrive = (start: (piano: Piano) => void): (() => void) | null => {
    const status = mounted?.status ?? (wanted ? 'loading' : undefined)
    if (status !== 'loading') return null
    arrivals.add(start)
    return () => {
        arrivals.delete(start)
    }
}

interface SampleLoading {
    /** Still fetching, so nothing will sound yet */
    loading: boolean
    /** The samples could not be fetched at all */
    failed: boolean
    /** Samples that have arrived, out of the whole set */
    loaded: number
    total: number
    /** How far along the download is, 0 to 1 */
    progress: number
    /** The same as a whole percent */
    percent: number
}

/** How far the piano has got with its samples. */
export const useSampleLoading = (): SampleLoading => {
    const { status } = useMounted()
    const loaded = useSyncExternalStore(subscribe, () => arrived.size, () => 0)

    return useMemo(() => {
        // `done` is the piano's own verdict; the count only measures an unfinished download.
        const progress = status === 'done' ? 1 : Math.min(loaded / TOTAL_SAMPLES, 1)
        return {
            loading: status === 'loading',
            failed: status === 'error',
            loaded: status === 'done' ? TOTAL_SAMPLES : Math.min(loaded, TOTAL_SAMPLES),
            total: TOTAL_SAMPLES,
            progress,
            percent: Math.round(progress * 100),
        }
    }, [status, loaded])
}

/** A transport's hint while the samples load or fail; `pending` adds that a press will play. */
export const sampleLoadingHint = ({ failed, percent }: SampleLoading, pending = false) =>
    failed
        ? 'The piano samples could not be loaded'
        : `Loading piano samples (${String(percent)}%)${pending ? ', then playing' : ''}`

/** How many plays have been refused for want of samples; each refusal can reopen the notice. */
export const useRefusedPlays = (): number =>
    useSyncExternalStore(subscribe, () => refusals, () => 0)

const refuse = () => {
    refusals += 1
    announce()
}

const refusePlay = () => {
    refuse()
    return null
}

const refuseNote = () => {
    refuse()
}

/** The piano before one is mounted: every play is refused, and sends for the samples. */
const silent: Piano = {
    status: undefined,
    play: () => {
        want()
        return refusePlay()
    },
    playSingleNote: () => {
        want()
        refuseNote()
    },
    stop: () => {},
    jumpTo: () => {},
    splice: () => ({ ok: false, reason: 'not-loaded' }),
    getTransportSeconds: () => 0,
    getSchedule: () => null,
    canSplice: false,
    device: 'synthetic',
}

/**
 * The mounted piano, or `silent`, and its status: `loading` once sound was asked for and the
 * piano has not yet reported, `undefined` before.
 */
const useMounted = (): { piano: Piano; status: Piano['status'] } => {
    const piano = useSyncExternalStore(subscribe, () => mounted, () => null) ?? silent
    const asked = useSoundWanted()
    return { piano, status: piano.status ?? (asked ? 'loading' : undefined) }
}

/**
 * The piano, refusing every play while its samples are loading or have failed.
 *
 * Works without a `PianoProvider`, as `silent`.
 */
export const usePiano = (): Piano => {
    const { piano, status } = useMounted()
    if (status !== 'loading' && status !== 'error') return piano
    return { ...piano, status, play: refusePlay, playSingleNote: refuseNote }
}
