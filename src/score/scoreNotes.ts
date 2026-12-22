import { loadVerovio } from "../verovio/toolkit";
import { applyNotatedOnsets } from "./notatedOnsets";
import { impliedAlterations, readableChildren } from "./accidentals";

/** Every tie of the document, by the note it ends on and by the note it starts from */
const readTies = (meiDoc: Document) => {
    const tieInto = new Map<string, Element>();
    const tiedOn = new Map<string, string>();

    for (const tie of meiDoc.querySelectorAll("tie")) {
        const from = tie.getAttribute("startid")?.replace(/^#/, "");
        const to = tie.getAttribute("endid")?.replace(/^#/, "");

        if (to) tieInto.set(to, tie);
        // A tie in an unplayed reading holds nothing
        if (from && to && isRead(tie)) tiedOn.set(from, to);
    }

    return { tieInto, tiedOn };
};

/**
 * The ties a score holds, as it is read: from the note each starts on to the note it runs into.
 *
 * A note a tie runs into is not struck, so no recording or alignment has it.
 */
export const heldTiesOf = (mei: string): Map<string, string> =>
    readTies(new DOMParser().parseFromString(mei, "application/xml")).tiedOn;

/** Whether verovio reads this element: no ancestor is a reading it passed over. */
const isRead = (element: Element): boolean => {
    for (let child = element, parent = element.parentElement; parent; child = parent, parent = parent.parentElement) {
        if (parent.localName !== "app" && parent.localName !== "choice") continue;
        if (!readableChildren(parent).includes(child)) return false;
    }
    return true;
};

/** The last note of the tie chain this note starts, i.e. the one released */
const lastOfTie = (id: string, tiedOn: Map<string, string>): string => {
    const seen = new Set([id]);

    let last = id;
    for (;;) {
        const next = tiedOn.get(last);
        if (!next || seen.has(next)) return last;

        seen.add(next);
        last = next;
    }
};

/**
 * What to add to verovio's pitch for this note. A note verovio unfolded from a repeat
 * (`n1-rend2`) takes the alteration of the note it came from (`n1`).
 */
const alterationOf = (id: string, alterations: Map<string, number>): number =>
    alterations.get(id) ?? alterations.get(id.replace(/-rend\d+$/, "")) ?? 0;

export type ScoreNote = {
    onset: number; // in quarter notes
    duration: number; // in quarter notes
    pitch: number; // MIDI pitch
    note: string; // MEI note ID
}

type ScoreNoteOptions = {
    /** Whether a unison written in two voices is read as one note. */
    collapseUnisons?: boolean;

    /** Whether notes take their written onset, not verovio's (rolled arpeggios, leaning graces). */
    notatedOnsets?: boolean;
}

/**
 * The notes of the score in the order they sound, as verovio reads them.
 *
 * A tied group is one note lasting to the end of the tie, and the performance reading of an
 * editorial choice is taken.
 */
export const getNotesFromMEI = async (
    mei: string,
    { collapseUnisons = true, notatedOnsets = false }: ScoreNoteOptions = {}
): Promise<ScoreNote[]> => {
    const meiDoc = new DOMParser().parseFromString(mei, 'text/xml');
    const vrvToolkit = await loadVerovio();
    vrvToolkit.setOptions({
        appXPathQuery: ["./rdg[contains(@source, 'performance')]"],
    });
    vrvToolkit.loadData(mei);
    vrvToolkit.renderToMIDI();

    const timemap = vrvToolkit.renderToTimemap()

    // Indexed once, rather than scanning per note
    const { tieInto, tiedOn } = readTies(meiDoc);
    const releasedAt = new Map<string, number>();
    const struckAt = new Map<string, number>();
    for (const entry of timemap) {
        for (const note of entry.off ?? []) {
            if (!releasedAt.has(note)) releasedAt.set(note, entry.qstamp);
        }
        for (const note of entry.on ?? []) {
            if (!struckAt.has(note)) struckAt.set(note, entry.qstamp);
        }
    }

    // Needs the onsets: layers are written one after another, not in sounding order
    const alterations = impliedAlterations(meiDoc, struckAt);

    const notes = timemap
        .map(entry => {
            return (entry.on || []).map(note => {
                return {
                    qstamp: entry.qstamp,
                    note
                }
            })
        })
        .flat()
        .filter(entry => {
            const possibleTie = tieInto.get(entry.note);
            if (possibleTie) {
                if (possibleTie.closest('rdg')?.getAttribute('source') === 'original') {
                    return true;
                }
                return false;
            }
            return true;
        })
        .map(entry => {
            // A tied chain sounds as its first note, lasting until its last is released
            const released = lastOfTie(entry.note, tiedOn);
            const offset = releasedAt.get(released) ?? entry.qstamp;
            const duration = offset - entry.qstamp;
            const { pitch } = vrvToolkit.getMIDIValuesForElement(entry.note);
            return {
                onset: entry.qstamp,
                duration,
                // Verovio never reads the key signature
                pitch: pitch + alterationOf(entry.note, alterations),
                note: entry.note
            }
        })

    // Before unisons are compared, so a spread chord compares at its written onset
    if (notatedOnsets) applyNotatedOnsets(notes, meiDoc);

    if (!collapseUnisons) return notes;

    return notes.filter((entry, index, arr) =>
        arr.findIndex(e => e.onset === entry.onset && e.pitch === entry.pitch) === index)
}
