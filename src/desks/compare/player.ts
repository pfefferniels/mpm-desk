/**
 * Comparative listening: a passage played in one version, and the version changed while it plays.
 *
 * Changing it does not start the passage again. The other version is glued in at the next note
 * both have, as the app bar's transport glues in another rendering when the exaggeration moves, so
 * what is sounding is neither damped nor struck again and the passage carries on from where it was
 * in the score. That holds across two clocks: the versions are joined at a note, never at a time.
 * With the loop on, the passage starts again when it is over, and a difference can be listened for
 * as often as it takes, switching back and forth.
 *
 * What plays is held while it plays. A passage selected meanwhile is played from the next turn of
 * the loop; a selection given up meanwhile leaves the loop where it is, so that applying a
 * correction, which gives up the selection, does not send the loop off to the whole piece.
 *
 * Where the version heard changes under it — a correction drafted by a drag, a fit that comes back —
 * its new notes are glued in the same way, so a drag is heard as it is made.
 *
 * No part of React: the hook hands it what the desk has after every render and shows what it shows.
 * The Desk has one piano, which the app bar's transport plays as well. Whoever plays last has it:
 * this one sees by the schedule the piano holds that it is no longer its own, and lets go without
 * stopping what the other started.
 */
import type { AnyEvent } from 'midifile-ts';
import { addAbsoluteTime, type Schedule } from 'react-pianosound';
import { whenSamplesArrive, type Piano } from '../../performance/piano';
import { indexNoteIds, pickAnchor } from '../../utils/anchor';
import { fileOf, stretchOf, type Passage, type Version } from './versions';

/** How long the transport runs on after the last release, and between two turns of the loop. */
const TAIL_MS = 600;
/**
 * How far the piano's transport is ahead of what is heard: it reports how far it has dispatched,
 * which Tone keeps a tenth of a second ahead of the sound.
 */
const AHEAD_MS = 100;
/** How far past what is dispatched another version is glued in: anything later has not been sent. */
const SEAM_S = 0.02;
/** How often a version that keeps changing, as under a drag, is glued in again at most. */
const REGLUE_MS = 120;

export interface CompareInput {
    /** Every version the desk offers, in the order of its buttons. */
    versions: readonly Version[];
    /** What is selected, as a passage; null for the whole piece. */
    passage: Passage | null;
    /** The version heard until one is chosen; the first that can be heard where it is absent. */
    initial?: string;
    /** Each note as it sounds, and the version it sounds in: for the desk to light it. */
    onNote?: (id: string, version: string) => void;
    /**
     * Stops whatever else plays on the Desk's one piano, the app bar's transport above all. Called
     * before this plays, so that the other does not go on believing that it does.
     */
    silence?: () => void;
}

export interface CompareShown {
    readonly playing: boolean;
    /** Play was pressed while the samples were still coming, and starts by itself. */
    readonly pending: boolean;
    /** The version heard, or to be heard; null where none can be. */
    readonly heard: string | null;
    readonly looping: boolean;
    /** The passage that is playing, which can be another than the one selected; see above. */
    readonly playingPassage: Passage | null;
}

export interface CompareControls {
    /** Plays the passage selected from its start, or stops. */
    toggle: () => void;
    stop: () => void;
    /** Hears this version from now on: at once, where it plays; from the next press of play else. */
    hear: (key: string) => void;
    setLooping: (looping: boolean) => void;
}

/** What the piano is playing. */
interface Flight {
    key: string;
    schedule: Schedule;
    /** When the last note has been released, in ms of the schedule's own file. */
    endFileMs: number;
}

interface ComparePlayer {
    controls: CompareControls;
    subscribe: (listener: () => void) => () => void;
    shown: () => CompareShown;
    /** What the desk has now. */
    update: (input: CompareInput, piano: Piano) => void;
    /** Stops, and drops whatever is still to come. The player can be used again. */
    dispose: () => void;
}

export const createComparePlayer = (): ComparePlayer => {
    let input: CompareInput = { versions: [], passage: null };
    let piano: Piano | null = null;

    let shown: CompareShown = {
        playing: false,
        pending: false,
        heard: null,
        looping: false,
        playingPassage: null,
    };
    const watching = new Set<() => void>();
    const show = (change: Partial<CompareShown>) => {
        const next = { ...shown, ...change };
        if ((Object.keys(next) as (keyof CompareShown)[]).every((key) => next[key] === shown[key])) return;
        shown = next;
        watching.forEach((listener) => listener());
    };

    let flight: Flight | null = null;
    /** The passage that plays, or that a press waiting for the samples will play. */
    let held: Passage | null = null;
    let frame = 0;
    /** Cancels a press that is waiting for the samples. */
    let waiting: (() => void) | null = null;
    let reglue: ReturnType<typeof setTimeout> | undefined;

    const usable = (key: string | null): Version | undefined =>
        key === null ? undefined : input.versions.find((version) => version.key === key && !version.unavailable);

    /** The version to hear in place of `key`: itself, or the nearest before it that can be heard. */
    const settle = (key: string | null): string | null => {
        const { versions } = input;
        const index = versions.findIndex((version) => version.key === key);
        const nearest = versions
            .slice(0, index + 1)
            .reverse()
            .find((version) => !version.unavailable);
        return (nearest ?? versions.find((version) => !version.unavailable))?.key ?? null;
    };

    const listener = (key: string) => (event: AnyEvent) => {
        if (event.type !== 'meta' || event.subtype !== 'text') return;
        input.onNote?.(event.text, key);
    };

    const position = ({ schedule }: Flight) =>
        ((piano?.getTransportSeconds() ?? 0) - schedule.offset) * 1000 - AHEAD_MS;

    const land = () => {
        cancelAnimationFrame(frame);
        clearTimeout(reglue);
        reglue = undefined;
        flight = null;
        show({ playing: false, playingPassage: null });
    };

    /** Stops what plays, and drops a press still waiting to. */
    const halt = () => {
        waiting?.();
        waiting = null;
        show({ pending: false });
        if (!flight) return;
        // A piano someone else has started since is theirs.
        if (piano?.getSchedule() === flight.schedule) piano.stop();
        land();
    };

    /**
     * Plays the passage held in the version heard: from its start, or from `fromMs` of the
     * version's clock where one is taken up half-way. Now, or once the samples are here.
     */
    const fly = (fromMs?: number) => {
        waiting?.();
        waiting = null;
        cancelAnimationFrame(frame);
        const version = usable(shown.heard);
        const stretch = version && stretchOf(version, held);
        if (!version || !stretch) {
            halt();
            return;
        }
        const start = fromMs ?? stretch.fromMs;
        // Whatever else was sounding is damped first: `play` takes the transport, not the keys.
        input.silence?.();
        piano?.stop();
        const schedule = piano?.play(fileOf(version, stretch, start), listener(version.key));
        if (schedule) {
            flight = { key: version.key, schedule, endFileMs: stretch.endMs - start };
            show({ playing: true, pending: false, playingPassage: held });
            frame = requestAnimationFrame(follow);
            return;
        }
        flight = null;
        show({ playing: false });
        const cancel = whenSamplesArrive((arrived) => {
            // The piano that arrived is the one to play on; the one held here refused.
            piano = arrived;
            waiting = null;
            show({ pending: false });
            fly();
        });
        if (!cancel) return;
        waiting = cancel;
        show({ pending: true });
    };

    /** The next turn of the loop: the passage selected now, or the one played where none is. */
    const again = () => {
        held = input.passage ?? held;
        fly();
    };

    function follow() {
        if (!flight || !piano) return;
        if (piano.getSchedule() !== flight.schedule) {
            land();
            return;
        }
        if (position(flight) >= flight.endFileMs + TAIL_MS) {
            if (shown.looping) again();
            else {
                piano.stop();
                land();
            }
            return;
        }
        frame = requestAnimationFrame(follow);
    }

    /**
     * Hands the piano the version heard from the next note it shares with what plays, without
     * stopping it. Past the last such note what plays is left to play out, and the next turn of
     * the loop is in the version heard.
     */
    const glue = () => {
        clearTimeout(reglue);
        reglue = undefined;
        if (!flight || !piano || piano.getSchedule() !== flight.schedule) return;
        const version = usable(shown.heard);
        const stretch = version && stretchOf(version, held);
        if (!version || !stretch) return;
        const events = addAbsoluteTime(fileOf(version, stretch));
        const at = Math.max(piano.getTransportSeconds() + SEAM_S, flight.schedule.from);
        const anchor = pickAnchor(flight.schedule, indexNoteIds(events), at);
        if (!anchor) return;
        const glued = piano.canSplice ? piano.splice({ events, anchor, cb: listener(version.key) }) : null;
        if (glued?.ok) {
            flight = { key: version.key, schedule: glued.schedule, endFileMs: stretch.endMs - stretch.fromMs };
            return;
        }
        // A piano that cannot be glued into, as a hardware output: begun again at that note.
        const note = stretch.notes.find((candidate) => candidate.id === anchor.noteId);
        fly(note ? Math.min(note.onsetMs, stretch.lastOnsetMs) : undefined);
    };

    const regather = () => {
        if (reglue !== undefined) return;
        reglue = setTimeout(glue, REGLUE_MS);
    };

    const controls: CompareControls = {
        toggle: () => {
            if (shown.playing || shown.pending) {
                halt();
                return;
            }
            held = input.passage;
            fly();
        },
        stop: halt,
        hear: (key) => {
            if (key === shown.heard || !usable(key)) return;
            show({ heard: key });
            // A press waiting for the samples plays it when they come: `fly` reads `heard` then.
            if (flight) glue();
        },
        setLooping: (looping) => show({ looping }),
    };

    return {
        controls,
        subscribe: (listener) => {
            watching.add(listener);
            return () => watching.delete(listener);
        },
        shown: () => shown,
        update: (next, nextPiano) => {
            const before = input.versions.find((version) => version.key === shown.heard);
            input = next;
            piano = nextPiano;
            if (!flight && !waiting) held = next.passage;

            const heard = settle(shown.heard ?? next.initial ?? null);
            if (heard !== shown.heard) {
                show({ heard });
                if (heard === null) halt();
                else if (flight) glue();
                return;
            }
            const now = usable(heard);
            if (flight && now && before && (now.notes !== before.notes || now.pedals !== before.pedals)) regather();
        },
        dispose: halt,
    };
};
