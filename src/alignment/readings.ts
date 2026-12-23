/** What each kind of disagreement is called, and what may be done about it. */

// [knowledge] Keep this free of desk imports: `src/model` reads it, because the work file records
// the `Action` the MEI cannot hold.

import type {
    AddedReading,
    Divergence,
    MissingReading,
    ReplacedReading,
} from "./divergences";
import type { Notation, SignKind } from "./transcription";

/**
 * What the reader wants done about a divergence. Absent means transcribe it as read; an action
 * only corrects that reading.
 */
export type Action =
    /** Keep it in the recording and leave the notation alone */
    | "record"
    /** Write the played notes into the score as measured notes */
    | "write-notes"
    /** Write them as grace notes, leaning on whatever sounds next */
    | "write-graces"
    /** Write the note that was played instead, as a performance reading */
    | "write-variant"
    /** Put an ornament sign on the note that was decorated */
    | "add-sign"
    /** Take the unplayed notes out of the performance reading */
    | "mark-simplification"
    /** Take the played note for the written one: the aligner missed the match */
    | "count-as-played"
    /** Not about the music at all */
    | "ignore";

export interface Resolution {
    reading: string;
    action: Action;
    /** The sign picked for `add-sign`; absent, the transcriber reads it off the figure. */
    sign?: SignKind;
}

/** Returns the notation an action asks for: `auto` for none, or one the transcriber does anyway. */
export const notationOf = (action: Action | undefined): Notation =>
    action === "write-notes"
        ? "measured"
        : action === "write-graces"
          ? "grace"
          : action === "add-sign"
            ? "sign"
            : action === "count-as-played"
              ? "as-written"
              : action === "record" || action === "ignore"
                ? "none"
                : "auto";

/** The action that asks for a notation, which is what the work file keeps. */
export const actionFor = (divergence: Divergence, notation: Notation): Action => {
    if (notation === "none") return "record";
    if (divergence.kind === "missing") return "mark-simplification";
    if (divergence.kind === "replaced") {
        return notation === "as-written" ? "count-as-played" : "write-variant";
    }
    return notation === "grace" ? "write-graces" : notation === "sign" ? "add-sign" : "write-notes";
};

/** Returns the label of the button that writes `divergence` with `notation`. */
export const choiceLabel = (divergence: Divergence, notation: Notation): string => {
    if (divergence.kind === "missing") return "Taken out";
    if (divergence.kind === "replaced") return "Played";
    return notation === "grace" ? "Grace" : notation === "sign" ? "Sign" : "Notes";
};

/** What the row of choices is headed, which for a note left out is not a way of writing it. */
export const choiceHeading = (divergence: Divergence): string =>
    divergence.kind === "missing" ? "In the score as played" : "Written as";

/** The name each family goes by, in the score and in the popover. */
const ADDED_LABELS: Record<AddedReading, string> = {
    "written-ornament": "An ornament the score already writes",
    ornamentation: "Ornamentation the score does not write",
    "added-octave": "An octave doubled",
    "fuller-chord": "The chord filled out",
    "added-note": "A note added",
    "repeat-pass": "Played on a repeat the engraving shows once",
    outside: "Outside the music",
};

const MISSING_LABELS: Record<MissingReading, string> = {
    "thinned-chord": "The chord thinned",
    "omitted-passage": "A passage passed over",
    "omitted-note": "A note not played",
    outside: "Beyond where the recording reaches",
};

const REPLACED_LABELS: Record<ReplacedReading, string> = {
    "unmatched-pair": "Played as written, and matched to nothing",
    "neighbour-slip": "A neighbouring note played instead",
    "octave-displaced": "Played in another octave",
    "different-note": "A different note played instead",
};

export const labelOf = (divergence: Divergence): string =>
    divergence.kind === "added"
        ? ADDED_LABELS[divergence.reading]
        : divergence.kind === "missing"
          ? MISSING_LABELS[divergence.reading]
          : REPLACED_LABELS[divergence.reading];

/** How many notes in a row the recording must pass over before it is a passage. */
const PASSAGE_NOTES = 3;

/**
 * Whether a divergence is a stretch of music the performer went past (which earns a bracket),
 * rather than a note or two missing from something that sounded.
 */
export const isOmittedPassage = (divergence: Divergence): boolean =>
    divergence.kind === "missing" &&
    divergence.reading === "omitted-passage" &&
    divergence.scoreIds.length >= PASSAGE_NOTES;

export function timestamp(ms: number): string {
    const seconds = ms / 1000;
    return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
}
