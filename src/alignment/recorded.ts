import type { RecordingInfo } from "../mei/parseRecordings";
import type { NoteSpan } from "../performance/midiSpans";
import type { DeletedNote, InsertedNote, MatchedNote } from "./mlign";

// [knowledge] Do not rebuild the grouping here: it would be a second implementation of
// `divergencesOf`, free to disagree with a fresh run.
/**
 * An alignment read back from the `<recording>` it was written into (the inverse of
 * `applyAlignment`), as the flat lists {@link divergencesOf} groups.
 */
export interface RecordedAlignment {
    matches: MatchedNote[];
    deletions: DeletedNote[];
    insertions: InsertedNote[];
    /** Every note the recording sounded, matched or not, which the grouping measures against. */
    spans: NoteSpan[];
}

// [knowledge] Certainty, not zero: otherwise a re-read alignment looks unusually doubtful.
/** The confidence given to a recorded match, which stores none. */
const MATCHED = 1;

/**
 * Returns the attribution the model gave a recorded ornament anchor, or `undefined` when there
 * is none or the anchor was a timing guess (which `divergencesOf` makes again).
 */
const attributionOf = (
    divergence: RecordingInfo["divergences"][number],
): InsertedNote["ornamentOf"] => {
    const scoreId = divergence.ornamentAnchor;
    if (!scoreId) return undefined;
    if (divergence.ornamentAnchorFrom === "timing") return undefined;

    const posterior = divergence.ornamentAnchorConfidence ?? 1;
    // [knowledge] Restore the posterior as `gate` with `share` 1: `acceptAttribution` thresholds
    // their product.
    return { scoreId, confidence: posterior, gate: posterior, share: 1 };
};

export const recordedAlignment = (recording: RecordingInfo): RecordedAlignment => {
    const matches: MatchedNote[] = [...recording.noteSpans].map(([scoreId, span]) => ({
        scoreId,
        performanceId: span.id,
        confidence: MATCHED,
    }));

    const deletions: DeletedNote[] = [];
    const insertions: InsertedNote[] = [];
    const spans: NoteSpan[] = [...recording.noteSpans.values()];

    for (const divergence of recording.divergences) {
        const confidence = divergence.confidence ?? 0;

        if (divergence.span) spans.push(divergence.span);

        // [knowledge] Hand a substitution back as a deletion and an insertion: `divergencesOf`
        // pairs those and has no rule for an already-paired one.
        if (divergence.kind !== "insertion" && divergence.scoreId) {
            deletions.push({ scoreId: divergence.scoreId, confidence });
        }
        if (divergence.kind !== "deletion" && divergence.span) {
            insertions.push({
                performanceId: divergence.span.id,
                confidence,
                ...(() => {
                    const ornamentOf = attributionOf(divergence);
                    return ornamentOf ? { ornamentOf } : {};
                })(),
            });
        }
    }

    return { matches, deletions, insertions, spans };
};
