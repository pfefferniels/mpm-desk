/**
 * The accidentals a note takes from its key signature and measure, which verovio does not apply.
 *
 * Verovio's `Note::GetChromaticAlteration` reads only the note's own `<accid>`, so a score that
 * leaves alterations to the key signature sounds a semitone off wherever it meets a MIDI
 * recording.
 */

/** Semitones per accidental, as verovio reads them; it reads quarter tones as zero. */
export const ALTERATION: Record<string, number> = {
    tf: -3,
    ff: -2,
    f: -1,
    nf: -1,
    n: 0,
    ns: 1,
    s: 1,
    ss: 2,
    x: 2,
    xs: 3,
    sx: 3,
    ts: 3,
};

/** The pitch names a signature takes, in the order signatures add them. */
const FLAT_ORDER = ["b", "e", "a", "d", "g", "c", "f"];
const SHARP_ORDER = ["f", "c", "g", "d", "a", "e", "b"];

/**
 * The alteration each note is missing, in semitones, by `@xml:id`.
 *
 * Holds only notes that need one, so `alterations.get(id) ?? 0` corrects verovio's pitch. A
 * note that states what it sounds as (`@accid`, `@accid.ges`, `<accid>`, `@pnum`, `@pname.ges`)
 * is never in it.
 *
 * `onsets`, from verovio's timemap by `@xml:id`, orders each measure by sounding time, so an
 * accidental in one layer does not reach back over another. Without it, written order is used.
 */
export function impliedAlterations(
    meiDoc: Document,
    onsets: Map<string, number> = new Map()
): Map<string, number> {
    const alterations = new Map<string, number>();

    /** The signature for a staff that states none of its own. */
    let scoreKey = new Map<string, string>();
    /** The signature in force per `@n`, for the staves that state one. */
    const staffKeys = new Map<string, Map<string, string>>();

    const visit = (element: Element): void => {
        switch (element.localName) {
            case "scoreDef": {
                const key = keySignatureOf(element);
                if (key) {
                    // A score key resets the staves'. This scoreDef's staffDefs are
                    // visited next and may restate their own.
                    scoreKey = key;
                    staffKeys.clear();
                }
                break;
            }
            case "staffDef": {
                const key = keySignatureOf(element);
                const n = element.getAttribute("n");
                if (key && n) staffKeys.set(n, key);
                break;
            }
            case "measure":
                visitMeasure(element);
                return;
        }

        for (const child of readableChildren(element)) visit(child);
    };

    /**
     * Resolves one measure, which is as far as an accidental reaches.
     *
     * Notes are resolved per staff in sounding order, and a key change inside a measure holds
     * for all of it.
     */
    const visitMeasure = (measure: Element): void => {
        const perStaff = new Map<string, Element[]>();

        const gather = (element: Element, staffN: string | undefined): void => {
            switch (element.localName) {
                case "staff":
                    staffN = element.getAttribute("n") ?? "";
                    break;
                case "keySig":
                    if (staffN !== undefined) staffKeys.set(staffN, accidentalsOf(element));
                    return;
                case "note":
                    if (staffN !== undefined) {
                        const notes = perStaff.get(staffN);
                        if (notes) notes.push(element);
                        else perStaff.set(staffN, [element]);
                    }
                    return;
            }

            for (const child of readableChildren(element)) gather(child, staffN);
        };

        gather(measure, undefined);

        for (const [staffN, notes] of perStaff) {
            /** What a pitch was last altered to in this measure, by name and octave. */
            const carried = new Map<string, string>();
            for (const note of inSoundingOrder(notes, onsets)) resolve(note, staffN, carried);
        }
    };

    const resolve = (note: Element, staffN: string, carried: Map<string, string>): void => {
        const pname = note.getAttribute("pname");
        const id = note.getAttribute("xml:id");
        if (!pname || !id) return;

        // `@pnum` and `@pname.ges` already say what the note sounds as.
        if (note.hasAttribute("pnum") || note.hasAttribute("pname.ges")) return;

        // An accidental applies to the pitch it stands on, in that octave only
        const written = `${pname}${note.getAttribute("oct") ?? ""}`;

        const own = ownAccidental(note);
        if (own !== undefined) {
            carried.set(written, own);
            return;
        }

        const signature = staffKeys.get(staffN) ?? scoreKey;
        const accid = carried.get(written) ?? signature.get(pname);
        if (accid === undefined) return;

        const alteration = ALTERATION[accid] ?? 0;
        if (alteration !== 0) alterations.set(id, alteration);
    };

    // From <music>, so a <score> quoted in the header (an <incip>) cannot change the key
    const music = meiDoc.querySelector("music") ?? meiDoc.documentElement;
    if (music) visit(music);

    return alterations;
}

/** The notes in sounding order, keeping written order where the timemap says nothing. */
function inSoundingOrder(notes: Element[], onsets: Map<string, number>): Element[] {
    if (onsets.size === 0) return notes;

    return notes
        .map((note, index) => ({
            note,
            index,
            onset: onsets.get(note.getAttribute("xml:id") ?? ""),
        }))
        .sort((a, b) => {
            // Untimed notes go last, in written order; `Infinity - Infinity` is NaN.
            const byOnset = (a.onset ?? Infinity) - (b.onset ?? Infinity);
            return Number.isNaN(byOnset) || byOnset === 0 ? a.index - b.index : byOnset;
        })
        .map((entry) => entry.note);
}

/**
 * The accidental the note states for itself, or nothing.
 *
 * Tries `@accid.ges`, `@accid`, then a descendant `<accid>`, as verovio does. An `<accid>`
 * with neither attribute answers `n`, since verovio then alters the note by nothing.
 */
export function ownAccidental(note: Element): string | undefined {
    const stated = note.getAttribute("accid.ges") ?? note.getAttribute("accid");
    if (stated !== null) return stated;

    const accid = note.querySelector("accid");
    if (!accid) return undefined;

    return accid.getAttribute("accid.ges") ?? accid.getAttribute("accid") ?? "n";
}

/**
 * The signature this scoreDef or staffDef states, or nothing if it states none.
 *
 * An empty map, as from `<keySig sig="0"/>`, cancels the signature in force; nothing leaves it.
 */
export function keySignatureOf(element: Element): Map<string, string> | undefined {
    for (const child of element.children) {
        if (child.localName === "keySig") return accidentalsOf(child);
    }

    // The older attribute form
    const attribute = element.getAttribute("key.sig") ?? element.getAttribute("keysig");
    return attribute === null ? undefined : signatureAccidentals(attribute);
}

/** What a `<keySig>` alters, by pitch name. */
export function accidentalsOf(keySig: Element): Map<string, string> {
    // A signature that is not one of the ordinary ones writes itself out
    const written = [...keySig.children].filter((child) => child.localName === "keyAccid");
    if (written.length > 0) {
        return new Map(
            written.flatMap((accid) => {
                const pname = accid.getAttribute("pname");
                const value = accid.getAttribute("accid");
                return pname && value ? ([[pname, value]] as [string, string][]) : [];
            })
        );
    }

    return signatureAccidentals(keySig.getAttribute("sig") ?? "");
}

/** The pitch names `5f`, `3s` and the like alter, and what to. */
function signatureAccidentals(sig: string): Map<string, string> {
    const match = /^(\d+)([fs])$/.exec(sig.trim());
    // "0", "mixed" and anything unreadable alter nothing
    if (!match) return new Map();

    const order = match[2] === "f" ? FLAT_ORDER : SHARP_ORDER;
    return new Map(order.slice(0, Number(match[1])).map((pname) => [pname, match[2]]));
}

/**
 * The children verovio reads: of an `<app>` or `<choice>`, only the branch it plays.
 *
 * That is the first `<rdg>` whose `@source` contains `performance`, as the toolkit's
 * `appXPathQuery` asks, else the first child.
 */
export function readableChildren(element: Element): Element[] {
    if (element.localName !== "app" && element.localName !== "choice") {
        return [...element.children];
    }

    const branches = [...element.children];
    const performance = branches.find(
        (branch) =>
            branch.localName === "rdg" &&
            (branch.getAttribute("source") ?? "").includes("performance")
    );

    const chosen = performance ?? branches[0];
    return chosen ? [chosen] : [];
}
