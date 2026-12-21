import type { MidiFile } from "midifile-ts";
import { asSpans, type PedalSpan } from "../performance/midiSpans";
import { insertMetadata, parseMetadata } from "../mei/insertMetadata";
import { insertPedals } from "../mei/insertPedals";
import {
    insertDeletionWhen,
    insertInsertionWhen,
    insertRecording,
    insertSubstitutionWhen,
    insertWhen,
} from "../mei/when";
import type { MatchedNote } from "./mlign";
import type { Divergence } from "./divergences";

/** What the reader decided about each divergence, keyed by its id. */
type Resolutions = ReadonlyMap<
    string,
    { reading: string; action?: string; resp?: string; certainty?: string }
>;

interface AlignmentExtras {
    // [knowledge] Never default it from the MIDI: an ordinary `.mid` has no source, and without
    // one `insertRecording` replaces the document's first recording.
    /**
     * What this take is called: the `@source` of the `<recording>` written here. It must be unique
     * in the document, since `MakeChoice` and verovio's `performanceRecording` select takes by it.
     */
    source: string;
    /** The disagreements, so that they survive the document rather than the page */
    divergences?: readonly Divergence[];
    /** Readings the reader has confirmed or overruled */
    resolutions?: Resolutions;
}

/**
 * Writes a matching of the score against a MIDI recording into the MEI, as the `<recording>` of
 * its `<performance>`, and returns the document.
 *
 * Divergences go into the same `<recording>` as `<when>`s without `@data` (an added note) or
 * without `@absolute` (an unplayed note), which the layout ignores; a substitution carries both
 * and is laid out where it was struck.
 */
export function applyAlignment(
    mei: string,
    midi: MidiFile,
    pairs: readonly Pick<MatchedNote, "scoreId" | "performanceId">[],
    extras: AlignmentExtras
): string {
    const meiDoc = new DOMParser().parseFromString(mei, "application/xml");
    const { source } = extras;

    insertMetadata({ ...parseMetadata(midi), source }, meiDoc);

    const recording = insertRecording(meiDoc, source);
    if (!recording) {
        throw new Error("Could not create the <recording> element");
    }

    const spans = asSpans(midi, true);
    const spanById = new Map(spans.map((span) => [span.id, span]));
    const unknown: string[] = [];

    for (const pair of pairs) {
        const span = spanById.get(pair.performanceId);
        if (!span) continue;

        // [knowledge] Point only at elements the document holds: Verovio's ids for unfolded
        // material, like "n1-rend2", exist nowhere in the source.
        if (!meiDoc.querySelector(`[*|id="${pair.scoreId}"]`)) {
            unknown.push(pair.scoreId);
            continue;
        }

        insertWhen(meiDoc, recording, span, pair.scoreId);
    }

    if (unknown.length > 0) {
        console.warn(
            `Left out ${unknown.length} match(es) against elements the MEI does not contain, such as '${unknown[0]}'`
        );
    }

    for (const divergence of extras.divergences ?? []) {
        const resolution = extras.resolutions?.get(divergence.id);
        const reading = {
            reading: resolution?.reading ?? divergence.reading,
            resp: resolution?.resp,
            certainty: resolution?.certainty,
        };

        if (divergence.kind === "added") {
            divergence.perfIds.forEach((perfId, slot) => {
                const span = spanById.get(perfId);
                if (!span || span.type !== "note") return;

                insertInsertionWhen(meiDoc, recording, span, {
                    confidence: divergence.confidence,
                    ornamentAnchor: divergence.anchorId,
                    ornamentAnchorFrom: divergence.anchorCorroborated
                        ? "model-and-sign"
                        : divergence.anchorFrom,
                    ornamentAnchorConfidence: divergence.anchorConfidence,
                    ornamentSlot: slot,
                    reading,
                });
            });
        } else if (divergence.kind === "missing") {
            for (const scoreId of divergence.scoreIds) {
                if (!meiDoc.querySelector(`[*|id="${scoreId}"]`)) continue;
                insertDeletionWhen(meiDoc, recording, scoreId, {
                    confidence: divergence.confidence,
                    reading,
                });
            }
        } else {
            const span = spanById.get(divergence.perfId);
            if (!span || span.type !== "note") continue;
            if (!meiDoc.querySelector(`[*|id="${divergence.scoreId}"]`)) continue;

            // A confirmed pair is a plain match, so nothing downstream needs the substitution shape
            if (resolution?.action === "count-as-played") {
                insertWhen(meiDoc, recording, span, divergence.scoreId);
                continue;
            }

            insertSubstitutionWhen(meiDoc, recording, divergence.scoreId, span, {
                writtenPitch: divergence.pitches[0],
                confidence: divergence.confidence,
                reading,
            });
        }
    }

    insertPedals(
        spans.filter((span): span is PedalSpan => span.type !== "note"),
        meiDoc,
        source
    );

    return new XMLSerializer().serializeToString(meiDoc);
}
