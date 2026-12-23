/**
 * A document's recordings as the as-played-by format has them, without the desk's working
 * records. https://github.com/pfefferniels/as-played-by
 */

import { ornamentSignsOf } from "../../mei/ornamentSigns";
import { readScore } from "./scoreModel";
import { revertTranscription } from "./write";

const MEI_NS = "http://www.music-encoding.org/ns/mei";

/** What the record of a sounded note may carry beside its moment. */
const NOTE_DATA = new Set(["velocity", "duration", "pitch", "onsetTicks", "durationTicks"]);

/** The signs that stand for notes the score does not write out. An arpeggio writes all of its. */
const FIGURE_SIGNS = new Set(["trill", "mordent", "turn", "ornam"]);

const dataOf = (when: Element, type: string): Element | undefined =>
    [...when.children].find(
        (child) => child.localName === "extData" && child.getAttribute("type") === type,
    );

/**
 * Returns `mei` with every recording in the format's form: deletions dropped, insertions kept
 * only as notes of a figure sign, and a pitch only where several records share a note.
 * Leaves a conforming document unchanged.
 */
export function strictRecordings(mei: string): string {
    if (!mei.includes("recording")) return mei;

    const doc = new DOMParser().parseFromString(mei, "application/xml");
    const signs = ornamentSignsOf(mei);

    // [knowledge] Read written pitches off the reverted source: only it holds every note a
    // figure can stand on.
    const source = new DOMParser().parseFromString(mei, "application/xml");
    revertTranscription(source);
    const written = readScore(source).notes;

    const notes = new Set<string>();
    for (const note of doc.getElementsByTagNameNS(MEI_NS, "note")) {
        const id = note.getAttribute("xml:id");
        if (id) notes.add(id);
    }

    /** Whether the score writes this note with a sign that a figure can be the playing of. */
    const signed = (id: string): boolean =>
        (signs.get(id) ?? []).some((sign) => FIGURE_SIGNS.has(sign.name));

    for (const recording of doc.getElementsByTagNameNS(MEI_NS, "recording")) {
        const byNote = new Map<string, Element[]>();

        for (const when of [...recording.children]) {
            if (when.localName !== "when") continue;
            const type = when.getAttribute("type");
            if (type === "sustain" || type === "soft") continue;

            // Nothing points at a note that was not played, which is how the format says so
            if (type === "deletion") {
                when.remove();
                continue;
            }

            if (type === "insertion") {
                // Keep an insertion only as a note of a figure the score writes as a sign,
                // pointing at the sign's note
                const anchor = dataOf(when, "ornamentAnchor")?.textContent?.trim().replace(/^#/, "");
                if (!anchor || !notes.has(anchor) || !signed(anchor) || !when.hasAttribute("absolute")) {
                    when.remove();
                    continue;
                }
                when.setAttribute("data", `#${anchor}`);
            }

            const target = when.getAttribute("data")?.replace(/^#/, "");
            // Neither a pedal nor a note this document holds: not this function's to judge
            if (!target || !when.hasAttribute("absolute")) continue;

            when.setAttribute("type", "match");
            for (const child of [...when.children]) {
                if (child.localName !== "extData") continue;
                if (!NOTE_DATA.has(child.getAttribute("type") ?? "")) child.remove();
            }

            const together = byNote.get(target);
            if (together) together.push(when);
            else byNote.set(target, [when]);
        }

        for (const [id, together] of byNote) {
            // One record on a note is that note, at the pitch the score writes
            if (together.length === 1) {
                dataOf(together[0], "pitch")?.remove();
                continue;
            }

            // Several records are the note played as an ornament: each states what sounded
            const sounds = written.get(id)?.pitch;
            for (const when of together) {
                if (dataOf(when, "pitch") || sounds === undefined) continue;
                const pitch = doc.createElementNS(MEI_NS, "extData");
                pitch.setAttribute("type", "pitch");
                pitch.textContent = String(sounds);
                when.insertBefore(pitch, when.firstChild);
            }
        }
    }

    return new XMLSerializer().serializeToString(doc);
}
