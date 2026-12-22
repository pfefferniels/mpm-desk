/**
 * The ornament signs a score already writes, keyed by the note each one decorates.
 *
 * Verovio's timemap never realises an ornament, so a trill reaches the aligner as one note and
 * its other played notes as insertions; these signs explain them.
 */

const MEI_NS = "http://www.music-encoding.org/ns/mei";

/** The signs worth telling apart when reading extra notes. */
export type OrnamentSignName = "trill" | "mordent" | "turn" | "ornam" | "arpeg";

const SIGN_NAMES: OrnamentSignName[] = ["trill", "mordent", "turn", "ornam", "arpeg"];

export interface OrnamentSign {
    name: OrnamentSignName;
    /** The element's own id, so a reading can point back at the sign it explains */
    id: string | null;
    /** @form, @place and the like, kept for display rather than interpreted */
    form: string | null;
}

/** Every sign, by each note it points at through `@startid`, `@plist` or `@staff`/`@tstamp`. */
function ornamentSigns(doc: Document): Map<string, OrnamentSign[]> {
    const signs = new Map<string, OrnamentSign[]>();

    const add = (noteId: string, sign: OrnamentSign) => {
        const existing = signs.get(noteId);
        if (existing) existing.push(sign);
        else signs.set(noteId, [sign]);
    };

    for (const name of SIGN_NAMES) {
        for (const element of doc.getElementsByTagNameNS(MEI_NS, name)) {
            const sign: OrnamentSign = {
                name,
                id: element.getAttribute("xml:id"),
                form: element.getAttribute("form") ?? element.getAttribute("place"),
            };

            for (const noteId of targetsOf(element, doc)) add(noteId, sign);
        }
    }

    return signs;
}

/** Reads the signs straight out of an MEI string. */
export function ornamentSignsOf(mei: string): Map<string, OrnamentSign[]> {
    return ornamentSigns(new DOMParser().parseFromString(mei, "application/xml"));
}

/** The notes one sign decorates, every note of a chord it names included. */
function targetsOf(sign: Element, doc: Document): string[] {
    const startid = sign.getAttribute("startid")?.replace(/^#/, "");
    if (startid) {
        const target = doc.querySelector(`[*|id="${cssEscape(startid)}"]`);
        if (!target) return [];
        return target.localName === "note" ? [startid] : noteIdsUnder(target);
    }

    // An <arpeg> names one or more chords in @plist
    const plist = sign.getAttribute("plist");
    if (plist) {
        return plist
            .trim()
            .split(/\s+/)
            .flatMap((reference) => {
                const target = doc.querySelector(
                    `[*|id="${cssEscape(reference.replace(/^#/, ""))}"]`
                );
                if (!target) return [];
                return target.localName === "note"
                    ? [reference.replace(/^#/, "")]
                    : noteIdsUnder(target);
            });
    }

    const tstamp = sign.getAttribute("tstamp");
    const staff = sign.getAttribute("staff");
    if (!tstamp || !staff) return [];

    return notesAtTimestamp(sign, Number(tstamp), staff.trim().split(/\s+/));
}

/** Every <note> id at or under an element, itself included when it is one. */
function noteIdsUnder(element: Element): string[] {
    const ids: string[] = [];
    for (const note of element.getElementsByTagNameNS(MEI_NS, "note")) {
        const id = note.getAttribute("xml:id");
        if (id) ids.push(id);
    }
    return ids;
}

/**
 * The notes a `@staff`/`@tstamp` sign lands on: those within half a beat of the timestamp, by
 * the onsets the notation gives.
 */
function notesAtTimestamp(sign: Element, tstamp: number, staves: string[]): string[] {
    const measure = sign.closest("measure");
    if (!measure) return [];

    const ids: string[] = [];

    for (const staffEl of measure.getElementsByTagNameNS(MEI_NS, "staff")) {
        const n = staffEl.getAttribute("n");
        if (n !== null && !staves.includes(n)) continue;

        for (const layer of staffEl.getElementsByTagNameNS(MEI_NS, "layer")) {
            let beat = 1;
            for (const event of layer.children) {
                const beats = beatsOf(event);
                if (Math.abs(beat - tstamp) < 0.5) {
                    if (event.localName === "note") {
                        const id = event.getAttribute("xml:id");
                        if (id) ids.push(id);
                    } else if (event.localName === "chord") {
                        ids.push(...noteIdsUnder(event));
                    }
                }
                beat += beats;
            }
        }
    }

    return ids;
}

/**
 * How many quarter-note beats an event occupies, from `@dur` and `@dots`.
 *
 * In a compound metre this drifts from `@tstamp`, and a sign is then not recognised.
 */
function beatsOf(event: Element): number {
    if (event.localName === "beam" || event.localName === "tuplet") {
        let total = 0;
        for (const child of event.children) total += beatsOf(child);
        return total;
    }

    if (!["note", "chord", "rest", "space"].includes(event.localName)) return 0;
    // A grace note takes its time from the note it leans on, not from the bar
    if (event.hasAttribute("grace")) return 0;

    const dur = Number(event.getAttribute("dur"));
    if (!Number.isFinite(dur) || dur <= 0) return 0;

    const plain = 4 / dur;
    const dots = Number(event.getAttribute("dots")) || 0;
    return plain * (2 - Math.pow(2, -dots));
}

/** `CSS.escape` where the environment has it, which jsdom and every browser do. */
function cssEscape(value: string): string {
    return typeof CSS?.escape === "function" ? CSS.escape(value) : value;
}
