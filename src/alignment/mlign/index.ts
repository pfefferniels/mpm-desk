/** MLign as the rest of the app sees it: score notes and note spans in, pairs of ids out. */

// [knowledge] Reach onnxruntime-web only through a dynamic `import()`: a static import pulls the
// runtime into the route's first chunk.

import { accumulateLogits } from "./accumulate";
import { attributionsOf } from "./attribution";
import { decode } from "./decode";
import { tablesToRow } from "./featurize";
import { modelUrl as urlOfModel } from "./models";
import { planWindows } from "./windows";
import { MARKER_PITCH, MAX_SINGLE_TOKENS } from "./types";
import type { PerfNote, ScoreNote as ModelNote, SimBundle } from "./types";
import type { MlignModelId } from "./models";
import type { MlignSession } from "./session";
import type { Match } from "../types";
import type { ScoreNote } from "../../score/scoreNotes";
import type { NoteSpan } from "../../performance/midiSpans";

// [knowledge] A longer window exhausts ORT's 32-bit heap and hangs rather than throws.
/** The largest window the WASM build can forward. */
const MAX_WINDOW_TOKENS = 12000;

/** The largest similarity matrix worth allocating, in cells: about what a desktop tab survives. */
export const MAX_CELLS = 12_000_000;

/** Pitches the model has an embedding for. `MARKER_PITCH` (128) is the marker's. */
const MIN_PITCH = 0;
const MAX_PITCH = MARKER_PITCH;

/**
 * Thrown when the performance does not look like a recording of the score. The alignment would
 * run, slowly, to a meaningless result; `AlignOptions.allowMismatch` runs it anyway.
 */
export class MismatchedPairError extends Error {
    readonly code = "mlign/mismatched-pair";
    constructor(
        message: string,
        /** Windows the piece was cut into, and how many found nothing to line up on. */
        readonly windows: number,
        readonly unanchored: number
    ) {
        super(message);
        this.name = "MismatchedPairError";
    }
}

/** Which part of the alignment is running. */
export type AlignStage = "loading" | "featurizing" | "running" | "decoding";

/** Where the alignment has got to, for a progress display. */
export interface AlignProgress {
    stage: AlignStage;
    /** Windows finished and windows planned. Only the "running" stage has them. */
    done?: number;
    total?: number;
}

/** A score note and the performed note it was matched to. */
export interface MatchedNote {
    scoreId: string;
    performanceId: string;
    /** The model's confidence in this pair, in [0, 1]. */
    confidence: number;
}

/** A score note nothing in the performance was matched to: a deletion. */
export interface DeletedNote {
    scoreId: string;
    /** How sure the model is that this note went unplayed, in [0, 1]. */
    confidence: number;
}

/** A performed note nothing in the score was matched to: an insertion. */
export interface InsertedNote {
    performanceId: string;
    confidence: number;
    /**
     * The written note the model says this one ornaments; absent without an attribution head or
     * when no window covered the note. `confidence` is that it ornaments that note; `gate`, the
     * half that survives the decode calling it an insertion; `share`, that if it ornaments
     * anything it is that note. See `./attribution`.
     */
    ornamentOf?: { scoreId: string; confidence: number; share: number; gate: number };
}

/** What the alignment cost, for a status line and for reporting. */
export interface AlignStats {
    scoreNotes: number;
    performedNotes: number;
    /** Notes left out because nothing readable could be made of them. */
    skippedScoreNotes: number;
    skippedPerformedNotes: number;
    /** Windows the piece was cut into; 1 means it went through whole. */
    windows: number;
    /** The largest `2 + n + m` any single window carried. */
    maxTokens: number;
    /** Wall clock per stage, in milliseconds. */
    timings: Record<AlignStage, number>;
}

export interface AlignResult {
    matches: MatchedNote[];
    deletions: DeletedNote[];
    insertions: InsertedNote[];
    stats: AlignStats;
}

interface AlignOptions {
    /** The checkpoint to align with; `DEFAULT_MODEL` when unset, ignored given `modelUrl`. */
    model?: MlignModelId;
    /** Overrides where the weights are fetched from, `model` included. */
    modelUrl?: string;
    /** Called as the alignment moves from stage to stage. */
    onProgress?: (progress: AlignProgress) => void;
    /** Align even a pair that otherwise raises `MismatchedPairError`. */
    allowMismatch?: boolean;
    /** A session to run in instead of loading one, as a worker or a test supplies. */
    session?: MlignSession;
    /** Ask which written note each played note ornaments; on by default, moot without the head. */
    attribution?: boolean;
}

/**
 * Aligns a score against a performance. Spans that are not notes are ignored, and notes that
 * cannot be read are dropped (see `orderScore`).
 *
 * Throws, with a message meant for a person, when the input is empty, too large for the runtime,
 * or not the same music (`MismatchedPairError`).
 */
export async function alignScoreToPerformance(
    scoreNotes: readonly ScoreNote[],
    perfSpans: readonly NoteSpan[],
    options: AlignOptions = {}
): Promise<AlignResult> {
    const score = orderScore(scoreNotes);
    const perf = orderPerformance(perfSpans);
    const skippedScoreNotes = scoreNotes.length - score.length;
    const skippedPerformedNotes =
        perfSpans.filter((span) => span.type === "note").length - perf.length;

    if (score.length === 0) {
        throw new Error(
            skippedScoreNotes > 0
                ? `None of the ${skippedScoreNotes} notes in the score have a pitch and a time ` +
                  `that could be read.`
                : "No notes could be read from the score."
        );
    }
    if (perf.length === 0) {
        throw new Error(
            skippedPerformedNotes > 0
                ? `None of the ${skippedPerformedNotes} notes in the MIDI file have a pitch and ` +
                  `a time that could be read.`
                : "No notes could be read from the MIDI file."
        );
    }
    if (score.length * perf.length > MAX_CELLS) {
        throw new Error(
            `This pair is too large to align in the browser: ${score.length} score notes ` +
                `against ${perf.length} performed notes. Try a movement at a time.`
        );
    }

    const timings: Record<AlignStage, number> = {
        loading: 0,
        featurizing: 0,
        running: 0,
        decoding: 0,
    };
    const since = (start: number) => performance.now() - start;

    let started = performance.now();
    await announce(options, { stage: "featurizing" });
    const row = tablesToRow(score, perf);
    const windows = planWindows(row);

    let maxTokens = 0;
    for (const [s0, s1, p0, p1] of windows) {
        maxTokens = Math.max(maxTokens, 2 + (s1 - s0) + (p1 - p0));
    }
    if (maxTokens > MAX_WINDOW_TOKENS) {
        throw new Error(
            `A window of this alignment would be ${maxTokens} notes long, past what the ` +
                `browser runtime can hold (${MAX_WINDOW_TOKENS}). This usually means the ` +
                `MIDI file and the score are not the same piece.`
        );
    }

    // A window with fewer than two baseline anchors spans the whole performance. Most windows
    // like that means the files do not line up, and running on would make every window maximal.
    const unanchored = windows.filter(([, , p0, p1]) => p0 === 0 && p1 === perf.length).length;
    const wasWindowed = 2 + score.length + perf.length > MAX_SINGLE_TOKENS;
    if (!options.allowMismatch && wasWindowed && unanchored * 2 > windows.length) {
        throw new MismatchedPairError(
            "This performance does not look like a recording of this score: most of the score " +
                "has nothing in it that lines up. Check the MIDI file belongs to this score. " +
                "If it is a recording of one passage only, aligning anyway will work, but it " +
                "will be slow.",
            windows.length,
            unanchored
        );
    }
    timings.featurizing = since(started);

    started = performance.now();
    await announce(options, { stage: "loading" });
    const session =
        options.session ?? (await loadSession(options.modelUrl ?? urlOfModel(options.model)));
    timings.loading = since(started);

    started = performance.now();
    await announce(options, { stage: "running", done: 0, total: windows.length });
    let bundle: SimBundle;
    try {
        bundle = await accumulateLogits(
            session,
            row,
            windows,
            (done, total) => options.onProgress?.({ stage: "running", done, total }),
            { attribution: options.attribution ?? true }
        );
    } catch (cause) {
        // [knowledge] Do not blame the size here: `session.ts` names it when size is the cause.
        throw new Error(`The model could not run this alignment. ${messageOf(cause)}`, {
            cause,
        });
    }
    timings.running = since(started);

    started = performance.now();
    await announce(options, { stage: "decoding" });
    const triples = decode(row, bundle);
    const attributions = attributionsOf(bundle);
    timings.decoding = since(started);

    const matches: MatchedNote[] = [];
    const deletions: DeletedNote[] = [];
    const insertions: InsertedNote[] = [];
    for (const triple of triples) {
        if (triple.label === "match") {
            matches.push({
                scoreId: score[triple.scoreIdx].id,
                performanceId: perf[triple.perfIdx].id,
                confidence: triple.confidence,
            });
        } else if (triple.label === "deletion") {
            deletions.push({
                scoreId: score[triple.scoreIdx].id,
                confidence: triple.confidence,
            });
        } else {
            const attributed = attributions.get(triple.perfIdx);
            insertions.push({
                performanceId: perf[triple.perfIdx].id,
                confidence: triple.confidence,
                ...(attributed
                    ? {
                          ornamentOf: {
                              scoreId: score[attributed.scoreIdx].id,
                              confidence: attributed.confidence,
                              share: attributed.share,
                              gate: attributed.gate,
                          },
                      }
                    : {}),
            });
        }
    }

    return {
        matches,
        deletions,
        insertions,
        stats: {
            scoreNotes: score.length,
            performedNotes: perf.length,
            skippedScoreNotes,
            skippedPerformedNotes,
            windows: windows.length,
            maxTokens,
            timings,
        },
    };
}

// [knowledge] The order must be `np.lexsort((pitch, onset))` (`tables.py::_sorted`): it fixes the
// position ids and which chord note the per-pitch assignment takes first.
// [knowledge] Drop, never repair, a non-finite note: one NaN in `sim` sends the decode where the
// Python does not go (`Math.min(1, NaN)` is NaN here and 1.0 there).
/**
 * Returns the score table in the model's `(onset, pitch)` order, without notes whose time is not
 * finite or whose pitch the model has no embedding for.
 */
export function orderScore(scoreNotes: readonly ScoreNote[]): ModelNote[] {
    return scoreNotes
        .filter(
            (note) =>
                Number.isFinite(note.onset) &&
                Number.isFinite(note.duration) &&
                isModelPitch(note.pitch)
        )
        .map((note) => ({
            id: note.note,
            onset: note.onset,
            duration: note.duration,
            pitch: note.pitch,
            // The browser cannot supply a voice; a constant teaches the encoder nothing.
            voice: 0,
        }))
        .sort((a, b) => a.onset - b.onset || a.pitch - b.pitch);
}

/** The performance table in the same order, in seconds, minus what it cannot read. */
export function orderPerformance(perfSpans: readonly NoteSpan[]): PerfNote[] {
    return perfSpans
        .filter(
            (span) =>
                span.type === "note" &&
                Number.isFinite(span.onsetMs) &&
                Number.isFinite(span.offsetMs) &&
                Number.isFinite(span.velocity) &&
                isModelPitch(span.pitch)
        )
        .map((span) => ({
            id: span.id,
            onset: span.onsetMs / 1000,
            duration: Math.max(0, span.offsetMs - span.onsetMs) / 1000,
            pitch: span.pitch,
            velocity: span.velocity,
        }))
        .sort((a, b) => a.onset - b.onset || a.pitch - b.pitch);
}

function isModelPitch(pitch: number): boolean {
    return Number.isInteger(pitch) && pitch >= MIN_PITCH && pitch <= MAX_PITCH;
}

// [knowledge] Run this before verovio sees the file: a non-MEI input can abort its WASM so that
// the promise never settles.
/** Returns what is wrong with this file as a score, in words for a person, or `undefined`. */
export function checkScore(mei: string): string | undefined {
    if (mei.trim().length === 0) {
        return "That score file is empty. Choose an MEI file with music in it.";
    }

    const doc = new DOMParser().parseFromString(mei, "application/xml");
    if (doc.querySelector("parsererror")) {
        return "That score file could not be read as MEI: it is not valid XML.";
    }
    if (doc.documentElement.localName !== "mei") {
        return (
            `That score file is XML, but its outermost element is <${doc.documentElement.localName}> ` +
            `rather than <mei>. Choose an MEI file and try again.`
        );
    }
    if (!doc.querySelector("note")) {
        return "That score has no notes in it. Choose an MEI file with music in it.";
    }
    return undefined;
}

/**
 * Whether this score writes grace notes but no `@dur.ppq`, so a grace keeps verovio's playback
 * position a little before its beat, which changes what it can match.
 */
export function hasUntimedGraceNotes(mei: string): boolean {
    const doc = new DOMParser().parseFromString(mei, "application/xml");
    return doc.querySelector("[grace]") !== null && doc.querySelector("[dur\\.ppq]") === null;
}

/**
 * Returns what is wrong with these bytes as a MIDI performance, or `undefined`: no `MThd`, or a
 * SMPTE-timed division, which `MidiSpans` would turn into infinite onsets.
 */
export function checkPerformance(bytes: ArrayBuffer): string | undefined {
    if (bytes.byteLength < 14) {
        return "That performance file is too short to be a MIDI file. Choose a .mid file and try again.";
    }

    const view = new DataView(bytes);
    const magic = String.fromCharCode(
        view.getUint8(0),
        view.getUint8(1),
        view.getUint8(2),
        view.getUint8(3)
    );
    if (magic !== "MThd") {
        return "That performance file could not be read as MIDI. Check it is a .mid file and try again.";
    }
    if (view.getInt16(12) <= 0) {
        return (
            "That MIDI file is timed in SMPTE frames rather than in beats, which this " +
            "aligner cannot read. Export it again with a tempo-based (PPQ) division."
        );
    }
    return undefined;
}

/** The matches as `applyAlignment` wants them, without those below `minConfidence`. */
export function toMatches(
    matches: readonly MatchedNote[],
    minConfidence = 0
): Match[] {
    return matches
        .filter((match) => match.confidence >= minConfidence)
        .map((match) => ({
            score_id: match.scoreId,
            performance_id: match.performanceId,
        }));
}

// [knowledge] Ask the document, never the id's shape: a written-out repeat has real `-rend2` ids.
/**
 * Returns the matched score ids the document does not hold, such as verovio's `n1-rend2` for a
 * repeat's second pass, which no `<when>` may point at.
 */
export function unshowableScoreIds(
    mei: string,
    matches: readonly MatchedNote[]
): Set<string> {
    const doc = new DOMParser().parseFromString(mei, "application/xml");
    const known = new Set<string>();
    for (const element of doc.querySelectorAll("[*|id]")) {
        const id = element.getAttribute("xml:id");
        if (id) known.add(id);
    }

    return new Set(
        matches.map((match) => match.scoreId).filter((id) => !known.has(id))
    );
}

/** Whether the score writes a repeat with repeat signs rather than writing it out. */
export function hasRepeatSigns(mei: string): boolean {
    const doc = new DOMParser().parseFromString(mei, "application/xml");
    return (
        doc.querySelector(
            'measure[left*="rpt"], measure[right*="rpt"], barLine[form*="rpt"]'
        ) !== null
    );
}

/** The one session, kept across alignments; a rejected load is dropped, so aligning retries it. */
let loaded: { url: string | undefined; session: Promise<MlignSession> } | undefined;

function loadSession(modelUrl?: string): Promise<MlignSession> {
    if (loaded && loaded.url === modelUrl) return loaded.session;

    const session = import("./session")
        .then(({ createMlignSession }) => createMlignSession({ modelUrl }))
        .catch((cause: unknown) => {
            if (loaded?.session === session) loaded = undefined;
            throw new Error(
                `The alignment model could not be loaded. ${messageOf(cause)}`,
                { cause }
            );
        });

    loaded = { url: modelUrl, session };
    return session;
}

/**
 * Reports a stage, then yields one event-loop turn so its progress line paints before the
 * synchronous stage blocks the thread.
 */
function announce(options: AlignOptions, progress: AlignProgress): Promise<void> {
    if (!options.onProgress) return Promise.resolve();

    options.onProgress(progress);
    return new Promise((resolve) => setTimeout(resolve, 0));
}

function messageOf(reason: unknown): string {
    return reason instanceof Error ? reason.message : String(reason);
}
