import { readScore } from "../alignment/transcription/scoreModel";
import { NoteSpan } from "../performance/midiSpans";
import { parseTravel, type Travel } from "../performance/pedalTravel";
import { midiPitch } from "../performance/pitch";
import { ALTERATION, impliedAlterations, ownAccidental } from "../score/accidentals";

export interface PedalEvent {
    type: "sustain" | "soft";
    onsetMs: number;
    durationMs: number;
    /** The line the pedal drew, where recorded; otherwise a switch held for `durationMs`. */
    travel?: Travel;
}

/** A disagreement read back out of a <recording>, as `applyAlignment` writes it. */
export interface RecordedDivergence {
    kind: "insertion" | "deletion" | "substitution";
    /** The played note, for an insertion or a substitution */
    span?: NoteSpan;
    /** The written note, for a deletion or a substitution */
    scoreId?: string;
    /** What the score writes, where the recording played something else */
    writtenPitch?: number;
    confidence?: number;
    reading?: string;
    resp?: string;
    certainty?: string;
    ornamentAnchor?: string;
    /** Whether the model named that anchor or the timing was guessed from */
    ornamentAnchorFrom?: string;
    ornamentAnchorConfidence?: number;
    /** Which quantity `ornamentAnchorConfidence` holds; absent means the whole-row mass. */
    ornamentAnchorConfidenceOf?: string;
    ornamentSlot?: number;
}

export interface RecordingInfo {
    source: string;
    label: string;
    noteSpans: Map<string, NoteSpan>;
    pedalEvents: PedalEvent[];
    divergences: RecordedDivergence[];
}

/**
 * What every written note sounds as, by `@xml:id`, with key signature, bar and ottava applied.
 *
 * A note of the reading the score model reads takes its pitch; one of another reading is read
 * for itself.
 */
function soundingPitches(doc: Document, ns: string): Map<string, number> {
    const pitches = new Map<string, number>();
    for (const note of readScore(doc).notes.values()) pitches.set(note.id, note.pitch);

    const implied = impliedAlterations(doc);
    for (const noteEl of doc.getElementsByTagNameNS(ns, "note")) {
        const id = noteEl.getAttribute("xml:id");
        if (!id || pitches.has(id)) continue;

        const natural = midiPitch(noteEl.getAttribute("pname"), noteEl.getAttribute("oct"));
        if (natural === undefined) continue;

        const own = ownAccidental(noteEl);
        const alter = own !== undefined ? (ALTERATION[own] ?? 0) : (implied.get(id) ?? 0);
        pitches.set(id, natural + alter);
    }
    return pitches;
}

export function parseRecordings(mei: string): {
    recordings: RecordingInfo[];
    pitchMap: Map<string, number>;
} {
    const doc = new DOMParser().parseFromString(mei, "application/xml");
    const ns = "http://www.music-encoding.org/ns/mei";

    const pitchMap = soundingPitches(doc, ns);

    const recordings: RecordingInfo[] = [];
    const recordingEls = doc.getElementsByTagNameNS(ns, "recording");

    for (let ri = 0; ri < recordingEls.length; ri++) {
        const recEl = recordingEls[ri];
        const source = recEl.getAttribute("source") || "";
        const label = `Recording ${ri + 1}`;

        const noteSpans = new Map<string, NoteSpan>();
        const pedalEvents: PedalEvent[] = [];
        const divergences: RecordedDivergence[] = [];

        for (const when of recEl.getElementsByTagNameNS(ns, "when")) {
            const absoluteAttr = when.getAttribute("absolute");
            const dataAttr = when.getAttribute("data");
            const type = when.getAttribute("type");

            const extDatas = when.getElementsByTagNameNS(ns, "extData");
            let velocity = 64;
            let durationMs = 0;
            let onsetTicks = 0;
            let durationTicks = 0;
            let pitch: number | undefined;
            let confidence: number | undefined;
            let reading: string | undefined;
            let resp: string | undefined;
            let certainty: string | undefined;
            let ornamentAnchor: string | undefined;
            let ornamentSlot: number | undefined;
            let writtenPitch: number | undefined;
            let ornamentAnchorFrom: string | undefined;
            let ornamentAnchorConfidence: number | undefined;
            let ornamentAnchorConfidenceOf: string | undefined;
            let travel: Travel | undefined;

            for (let i = 0; i < extDatas.length; i++) {
                const ext = extDatas[i];
                const etype = ext.getAttribute("type");
                const text = ext.textContent || "";
                if (etype === "velocity") velocity = parseInt(text, 10);
                else if (etype === "duration") durationMs = parseInt(text, 10);
                else if (etype === "travel") travel = parseTravel(text);
                else if (etype === "onsetTicks") onsetTicks = parseInt(text, 10);
                else if (etype === "durationTicks") durationTicks = parseInt(text, 10);
                else if (etype === "pitch") pitch = parseInt(text, 10);
                else if (etype === "confidence") confidence = parseFloat(text);
                else if (etype === "reading") reading = text;
                else if (etype === "resp") resp = text;
                else if (etype === "certainty") certainty = text;
                else if (etype === "ornamentAnchor") ornamentAnchor = text.replace(/^#/, "");
                else if (etype === "ornamentSlot") ornamentSlot = parseInt(text, 10);
                else if (etype === "writtenPitch") writtenPitch = parseInt(text, 10);
                else if (etype === "ornamentAnchorFrom") ornamentAnchorFrom = text;
                else if (etype === "ornamentAnchorConfidence")
                    ornamentAnchorConfidence = parseFloat(text);
                else if (etype === "ornamentAnchorConfidenceOf")
                    ornamentAnchorConfidenceOf = text;
            }

            // A written note that was never played: a note and no moment.
            if (type === "deletion" && dataAttr) {
                divergences.push({
                    kind: "deletion",
                    scoreId: dataAttr.replace(/^#/, ""),
                    confidence,
                    reading,
                    resp,
                    certainty,
                });
                continue;
            }

            if (!absoluteAttr) continue;
            const onsetMs = parseInt(absoluteAttr, 10);

            // A played note with no note in the score: a moment and no note.
            if (type === "insertion") {
                const id = when.getAttribute("corresp") || "";
                divergences.push({
                    kind: "insertion",
                    span: {
                        type: "note",
                        id,
                        onset: onsetTicks,
                        offset: onsetTicks + durationTicks,
                        onsetMs,
                        offsetMs: onsetMs + durationMs,
                        pitch: pitch ?? 0,
                        velocity,
                        channel: 0,
                    },
                    confidence,
                    reading,
                    resp,
                    certainty,
                    ornamentAnchor,
                    ornamentAnchorFrom,
                    ornamentAnchorConfidence,
                    ornamentAnchorConfidenceOf,
                    ornamentSlot,
                });
                continue;
            }

            // A written note played as a different note. It sounded, so it joins the spans
            // at the pitch heard.
            if (type === "substitution" && dataAttr) {
                const noteId = dataAttr.replace(/^#/, "");
                const span: NoteSpan = {
                    type: "note",
                    id: when.getAttribute("corresp") || noteId,
                    onset: onsetTicks,
                    offset: onsetTicks + durationTicks,
                    onsetMs,
                    offsetMs: onsetMs + durationMs,
                    pitch: pitch ?? pitchMap.get(noteId) ?? 0,
                    velocity,
                    channel: 0,
                };

                noteSpans.set(noteId, span);
                divergences.push({
                    kind: "substitution",
                    scoreId: noteId,
                    span,
                    writtenPitch: writtenPitch ?? pitchMap.get(noteId),
                    confidence,
                    reading,
                    resp,
                    certainty,
                });
                continue;
            }

            if (dataAttr) {
                const noteId = dataAttr.replace(/^#/, "");
                const corresp = when.getAttribute("corresp") || noteId;

                noteSpans.set(noteId, {
                    type: "note",
                    id: corresp,
                    onset: onsetTicks,
                    offset: onsetTicks + durationTicks,
                    onsetMs,
                    offsetMs: onsetMs + durationMs,
                    pitch: pitchMap.get(noteId) || 0,
                    velocity,
                    channel: 0,
                });
            } else if (type === "sustain" || type === "soft") {
                pedalEvents.push({ type, onsetMs, durationMs, ...(travel && { travel }) });
            }
        }

        recordings.push({ source, label, noteSpans, pedalEvents, divergences });
    }

    return { recordings, pitchMap };
}
