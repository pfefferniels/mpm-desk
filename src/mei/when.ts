import { AnySpan, NoteSpan } from "../performance/midiSpans";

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

export const insertWhen = (newMEI: Document, recording: Element, midiSpan: AnySpan, scoreNote: string) => {
    const when = newMEI.createElementNS('http://www.music-encoding.org/ns/mei', 'when');
    recording.appendChild(when);

    when.setAttribute('absolute', midiSpan.onsetMs.toFixed(0) + 'ms');
    when.setAttribute('abstype', 'smil');
    when.setAttribute('corresp', midiSpan.link || midiSpan.id);
    when.setAttribute('data', '#' + scoreNote);

    if (midiSpan.type === 'note') {
        const velocity = newMEI.createElementNS('http://www.music-encoding.org/ns/mei', 'extData');
        velocity.setAttribute('type', 'velocity');
        velocity.textContent = midiSpan.velocity.toString();
        when.appendChild(velocity);
    }

    const durationMs = newMEI.createElementNS('http://www.music-encoding.org/ns/mei', 'extData');
    durationMs.setAttribute('type', 'duration');
    durationMs.textContent = (midiSpan.offsetMs - midiSpan.onsetMs).toFixed(0) + 'ms';

    const onsetTicks = newMEI.createElementNS('http://www.music-encoding.org/ns/mei', 'extData');
    onsetTicks.setAttribute('type', 'onsetTicks');
    onsetTicks.textContent = midiSpan.onset.toString();

    const durationTicks = newMEI.createElementNS('http://www.music-encoding.org/ns/mei', 'extData');
    durationTicks.setAttribute('type', 'durationTicks');
    durationTicks.textContent = (midiSpan.offset - midiSpan.onset).toString();

    when.appendChild(durationMs);
    when.appendChild(onsetTicks);
    when.appendChild(durationTicks);
};

/** One <extData type="..."> child, which is how a <when> carries anything extra. */
const extData = (doc: Document, when: Element, type: string, value: string) => {
    const element = doc.createElementNS(MEI_NS, "extData");
    element.setAttribute("type", type);
    element.textContent = value;
    when.appendChild(element);
};

/** What the reader made of a divergence: a judgement, with who made it and how sure. */
interface WhenReading {
    reading: string;
    resp?: string;
    certainty?: string;
}

/**
 * Names the quantity `ornamentAnchorConfidence` holds, written beside it.
 *
 * A file without it holds the attribution head's whole-row mass.
 */
export const ORNAMENT_ANCHOR_CONFIDENCE_OF = "anchor-given-insertion";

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
    const when = doc.createElementNS(MEI_NS, "when");
    recording.appendChild(when);

    when.setAttribute("absolute", span.onsetMs.toFixed(0) + "ms");
    when.setAttribute("abstype", "smil");
    when.setAttribute("corresp", span.link || span.id);
    when.setAttribute("type", "insertion");

    extData(doc, when, "pitch", span.pitch.toString());
    extData(doc, when, "velocity", span.velocity.toString());
    extData(doc, when, "duration", (span.offsetMs - span.onsetMs).toFixed(0) + "ms");
    extData(doc, when, "onsetTicks", span.onset.toString());
    extData(doc, when, "durationTicks", (span.offset - span.onset).toString());

    if (extra.confidence !== undefined) {
        extData(doc, when, "confidence", extra.confidence.toFixed(3));
    }
    if (extra.ornamentAnchor) {
        extData(doc, when, "ornamentAnchor", "#" + extra.ornamentAnchor);
    }
    // The anchor's source: the model, the timing, or the model settled by a sign on that note.
    if (extra.ornamentAnchor && extra.ornamentAnchorFrom) {
        extData(doc, when, "ornamentAnchorFrom", extra.ornamentAnchorFrom);
    }
    // [knowledge] Never write the confidence without the token naming its quantity.
    if (extra.ornamentAnchorConfidence !== undefined) {
        extData(doc, when, "ornamentAnchorConfidence", extra.ornamentAnchorConfidence.toFixed(3));
        extData(doc, when, "ornamentAnchorConfidenceOf", ORNAMENT_ANCHOR_CONFIDENCE_OF);
    }
    if (extra.ornamentSlot !== undefined) {
        extData(doc, when, "ornamentSlot", extra.ornamentSlot.toString());
    }

    applyReading(doc, when, extra.reading);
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
    const when = doc.createElementNS(MEI_NS, "when");
    recording.appendChild(when);

    when.setAttribute("data", "#" + scoreId);
    when.setAttribute("type", "deletion");

    if (extra.confidence !== undefined) {
        extData(doc, when, "confidence", extra.confidence.toFixed(3));
    }

    applyReading(doc, when, extra.reading);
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
    const when = doc.createElementNS(MEI_NS, "when");
    recording.appendChild(when);

    when.setAttribute("absolute", span.onsetMs.toFixed(0) + "ms");
    when.setAttribute("abstype", "smil");
    when.setAttribute("corresp", span.link || span.id);
    when.setAttribute("data", "#" + scoreId);
    when.setAttribute("type", "substitution");

    extData(doc, when, "pitch", span.pitch.toString());
    if (extra.writtenPitch !== undefined) {
        extData(doc, when, "writtenPitch", extra.writtenPitch.toString());
    }
    extData(doc, when, "velocity", span.velocity.toString());
    extData(doc, when, "duration", (span.offsetMs - span.onsetMs).toFixed(0) + "ms");
    extData(doc, when, "onsetTicks", span.onset.toString());
    extData(doc, when, "durationTicks", (span.offset - span.onset).toString());

    if (extra.confidence !== undefined) {
        extData(doc, when, "confidence", extra.confidence.toFixed(3));
    }

    applyReading(doc, when, extra.reading);
};

function applyReading(doc: Document, when: Element, reading?: WhenReading) {
    if (!reading) return;

    extData(doc, when, "reading", reading.reading);
    if (reading.resp) extData(doc, when, "resp", reading.resp);
    if (reading.certainty) extData(doc, when, "certainty", reading.certainty);
}
