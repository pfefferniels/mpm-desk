import type { AnySpan, NoteSpan, PedalSpan } from "../performance/midiSpans";
import { formatTravel, sparseTravel } from "../performance/pedalTravel";

const MEI_NS = "http://www.music-encoding.org/ns/mei";

/**
 * An empty `<recording>` for `source`, replacing the one the document already had under that
 * name, or `undefined` where the document has no `<music>`.
 */
export const insertRecording = (newMEI: Document, source: string) => {
    const recording = newMEI.createElementNS(MEI_NS, 'recording');
    recording.setAttribute('source', source);

    // [knowledge] Replace in place: verovio's `performanceRecording` can name one by its index.
    const existing = newMEI.querySelector(`recording[source="${source}"]`);
    if (existing) {
        existing.replaceWith(recording);
        return recording;
    }

    let performance = newMEI.querySelector('performance');
    if (!performance) {
        performance = newMEI.createElementNS(MEI_NS, 'performance');

        const music = newMEI.querySelector('music');
        if (!music) {
            console.log('No <music> element found. Aborting.');
            return;
        }
        music.appendChild(performance);
    }
    performance.appendChild(recording);

    return recording
}

/** A `<when>` appended to `recording`, with these attributes in this order. */
const whenElement = (doc: Document, recording: Element, attributes: [string, string][]): Element => {
    const when = doc.createElementNS(MEI_NS, "when");
    recording.appendChild(when);
    for (const [name, value] of attributes) when.setAttribute(name, value);
    return when;
};

/** `<extData>` children, in order; an entry without a value is left out. */
const extData = (doc: Document, when: Element, entries: [string, string | undefined][]) => {
    for (const [type, value] of entries) {
        if (value === undefined) continue;
        const element = doc.createElementNS(MEI_NS, "extData");
        element.setAttribute("type", type);
        element.textContent = value;
        when.appendChild(element);
    }
};

/** Where a played span sounded: `@absolute`, `@abstype` and `@corresp`. */
const sounded = (span: AnySpan): [string, string][] => [
    ["absolute", span.onsetMs.toFixed(0) + "ms"],
    ["abstype", "smil"],
    ["corresp", span.link || span.id],
];

/** How long a span sounded, and where it lies in ticks. */
const timing = (span: AnySpan): [string, string][] => [
    ["duration", (span.offsetMs - span.onsetMs).toFixed(0) + "ms"],
    ["onsetTicks", span.onset.toString()],
    ["durationTicks", (span.offset - span.onset).toString()],
];

/** What the reader made of a divergence: a judgement, with who made it and how sure. */
interface WhenReading {
    reading: string;
    resp?: string;
    certainty?: string;
}

const readingData = (reading?: WhenReading): [string, string | undefined][] =>
    reading
        ? [["reading", reading.reading], ["resp", reading.resp || undefined], ["certainty", reading.certainty || undefined]]
        : [];

const fixed3 = (value?: number) => value?.toFixed(3);

/** A written note played as recorded: `@data`, the span's timing and, for a note, its velocity. */
export const insertWhen = (doc: Document, recording: Element, span: AnySpan, scoreNote: string) => {
    const when = whenElement(doc, recording, [...sounded(span), ["data", "#" + scoreNote]]);
    extData(doc, when, [["velocity", span.type === "note" ? span.velocity.toString() : undefined], ...timing(span)]);
};

/**
 * A played note with no note in the score: no `@data`, and everything needed to find or draw it
 * in `<extData>`.
 *
 * The ornament fields use espressivo's names for the same facts (`ornament.anchor`,
 * `ornament.slot`, `ornament.pass`).
 */
export const insertInsertionWhen = (
    doc: Document,
    recording: Element,
    span: NoteSpan,
    extra: {
        confidence?: number;
        ornamentAnchor?: string | null;
        ornamentAnchorFrom?: "model" | "model-and-sign" | "timing" | null;
        ornamentAnchorConfidence?: number;
        ornamentSlot?: number;
        reading?: WhenReading;
    } = {}
) => {
    const when = whenElement(doc, recording, [...sounded(span), ["type", "insertion"]]);
    const anchor = extra.ornamentAnchor || undefined;
    extData(doc, when, [
        ["pitch", span.pitch.toString()],
        ["velocity", span.velocity.toString()],
        ...timing(span),
        ["confidence", fixed3(extra.confidence)],
        ["ornamentAnchor", anchor && "#" + anchor],
        // The anchor's source: the model, the timing, or the model settled by a sign on that note.
        ["ornamentAnchorFrom", (anchor && extra.ornamentAnchorFrom) || undefined],
        // [knowledge] Never write the confidence without the token naming its quantity.
        ["ornamentAnchorConfidence", fixed3(extra.ornamentAnchorConfidence)],
        ["ornamentSlot", extra.ornamentSlot?.toString()],
        ...readingData(extra.reading),
    ]);
};

/**
 * A written note the recording never played: `@data` and no `@absolute`. The fork leaves it
 * where it was engraved.
 */
export const insertDeletionWhen = (
    doc: Document,
    recording: Element,
    scoreId: string,
    extra: { confidence?: number; reading?: WhenReading } = {}
) => {
    const when = whenElement(doc, recording, [["data", "#" + scoreId], ["type", "deletion"]]);
    extData(doc, when, [["confidence", fixed3(extra.confidence)], ...readingData(extra.reading)]);
};

/**
 * A written note the recording played as a different note: `@data` and `@absolute`, with the
 * sounded pitch in `<extData type="pitch">`. The fork lays it out as a match.
 */
export const insertSubstitutionWhen = (
    doc: Document,
    recording: Element,
    scoreId: string,
    span: NoteSpan,
    extra: { writtenPitch?: number; confidence?: number; reading?: WhenReading } = {}
) => {
    const when = whenElement(doc, recording, [...sounded(span), ["data", "#" + scoreId], ["type", "substitution"]]);
    extData(doc, when, [
        ["pitch", span.pitch.toString()],
        ["writtenPitch", extra.writtenPitch?.toString()],
        ["velocity", span.velocity.toString()],
        ...timing(span),
        ["confidence", fixed3(extra.confidence)],
        ...readingData(extra.reading),
    ]);
};

/** A recorded press of a pedal: its span, and the line the pedal drew. */
export const insertPedalWhen = (doc: Document, recording: Element, pedal: PedalSpan) => {
    const when = whenElement(doc, recording, [...sounded(pedal), ["type", pedal.type]]);
    const [duration, ...ticks] = timing(pedal);
    extData(doc, when, [duration, ["travel", formatTravel(sparseTravel(pedal.travel))], ...ticks]);
};
