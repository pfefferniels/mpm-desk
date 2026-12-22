/**
 * The played notes with no note in the score, drawn as crosses where they were played.
 *
 * Each is measured from a nearby note verovio placed, by performed onset and diatonic step.
 */

import { staffSpace, unitsPerSecond, type ScoreOptions } from "./toolkit";
import { spellMidi } from "../performance/spellPitch";

const SVG_NS = "http://www.w3.org/2000/svg";
const EXTRA_CLASS = "performanceExtraNote";

/** The colour of a note that was played and is not written anywhere */
export const EXTRA_COLOUR = "#15803d";

/** Where C stands in a diatonic octave, so that a step can be counted from a name */
const STEPS = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 } as const;

export interface ExtraNote {
    /** The performed note's own id, so a click can be traced back to it */
    id: string;
    /** The divergence it belongs to, which is what a click selects */
    divergenceId: string;
    onsetMs: number;
    offsetMs: number;
    pitch: number;
    /** Drawn faintly until the reader has said what it is */
    resolved: boolean;
}

interface ExtraNoteOptions {
    /** The key the extra notes are spelled in, so an F sharp is not drawn as a G flat */
    tonic?: string;
    colour?: string;
}

export function clearExtraNotes(root: Element): void {
    root.querySelectorAll(`.${EXTRA_CLASS}`).forEach((note) => note.remove());
}

/** A note verovio placed at a performed time, to measure from. */
interface Reference {
    x: number;
    y: number;
    onsetMs: number;
    step: number;
    staff: Element;
}

function referencesIn(system: Element): Reference[] {
    const references: Reference[] = [];

    for (const note of system.querySelectorAll(".note")) {
        const onset = note.getAttribute("data-perf-onset");
        const pname = note.getAttribute("data-pname")?.toLowerCase();
        const oct = note.getAttribute("data-oct");
        if (!onset || !pname || !oct || !(pname in STEPS)) continue;

        const translate = note
            .querySelector(".notehead use")
            ?.getAttribute("transform")
            ?.match(/translate\(\s*([-0-9.]+)[\s,]+([-0-9.]+)/);
        if (!translate) continue;

        const staff = note.closest(".staff");
        if (!staff) continue;

        references.push({
            x: Number(translate[1]),
            y: Number(translate[2]),
            onsetMs: Number(onset),
            step: Number(oct) * 7 + STEPS[pname as keyof typeof STEPS],
            staff,
        });
    }

    return references;
}

/** Draws each extra note as a cross on the staff it would have been written on. */
export function drawExtraNotes(
    root: Element,
    notes: readonly ExtraNote[],
    options?: Partial<ScoreOptions> & ExtraNoteOptions
): void {
    clearExtraNotes(root);
    if (notes.length === 0) return;

    const perSecond = unitsPerSecond(options);
    const space = staffSpace(options);
    const tonic = options?.tonic ?? "C";
    const colour = options?.colour ?? EXTRA_COLOUR;

    // Spans overlap, so each note picks one system rather than each system drawing its notes.
    const systems = [...root.querySelectorAll(".system")]
        .map((system) => referencesIn(system))
        .filter((references) => references.length > 0)
        .map((references) => ({ references, span: performedSpanOf(references) }));

    if (systems.length === 0) return;

    for (const note of notes) {
        const step = diatonicStep(note.pitch, tonic);
        if (step === undefined) continue;

        const system = systemFor(systems, note.onsetMs);
        if (!system) continue;

        const reference = nearestReference(system.references, note.onsetMs, step);
        if (!reference) continue;

        const x = reference.x + ((note.onsetMs - reference.onsetMs) / 1000) * perSecond;
        const y = reference.y - (step - reference.step) * (space / 2);

        reference.staff.appendChild(
            cross(reference.staff.ownerDocument, note, x, y, space, colour)
        );
    }
}

interface System {
    references: Reference[];
    span: { from: number; to: number };
}

/** The system whose span holds the onset most centrally. */
function systemFor(systems: System[], onsetMs: number): System | undefined {
    let best: System | undefined;
    let bestCost = Infinity;

    for (const system of systems) {
        if (onsetMs < system.span.from || onsetMs > system.span.to) continue;

        const middle = (system.span.from + system.span.to) / 2;
        const cost = Math.abs(onsetMs - middle);
        if (cost < bestCost) {
            bestCost = cost;
            best = system;
        }
    }

    return best;
}

/** Where a played pitch stands on the staff, in diatonic steps from C0, spelled in `tonic`. */
function diatonicStep(pitch: number, tonic: string): number | undefined {
    const parsed = spellMidi(pitch, tonic).name.match(/^([A-G])([#b]*)(-?\d+)$/);
    if (!parsed) return undefined;

    const letter = parsed[1].toLowerCase() as keyof typeof STEPS;
    return Number(parsed[3]) * 7 + STEPS[letter];
}

/** The stretch of performed time a system covers, from the notes drawn on it. */
function performedSpanOf(references: Reference[]): { from: number; to: number } {
    let from = Infinity;
    let to = -Infinity;
    for (const reference of references) {
        if (reference.onsetMs < from) from = reference.onsetMs;
        if (reference.onsetMs > to) to = reference.onsetMs;
    }

    // Reaches notes played between this system's last written note and the next one's first
    return { from: from - 2000, to: to + 2000 };
}

/** The note to measure from: the nearest in pitch, which decides the staff, then in time. */
function nearestReference(
    references: Reference[],
    onsetMs: number,
    step: number
): Reference | undefined {
    let best: Reference | undefined;
    let bestCost = Infinity;

    for (const reference of references) {
        // Pitch dominates: a whole octave of drift costs less than the wrong staff
        const cost =
            Math.abs(reference.step - step) * 1000 + Math.abs(reference.onsetMs - onsetMs) / 1000;
        if (cost < bestCost) {
            bestCost = cost;
            best = reference;
        }
    }

    return best;
}

function cross(
    doc: Document,
    note: ExtraNote,
    x: number,
    y: number,
    space: number,
    colour: string
): Element {
    const group = doc.createElementNS(SVG_NS, "g");
    group.setAttribute("class", EXTRA_CLASS);
    group.setAttribute("data-perf-id", note.id);
    group.setAttribute("data-divergence", note.divergenceId);
    group.setAttribute("opacity", note.resolved ? "1" : "0.75");
    group.setAttribute("style", "cursor: pointer");

    const arm = space * 0.45;
    const mark = doc.createElementNS(SVG_NS, "path");
    mark.setAttribute(
        "d",
        `M${x - arm} ${y - arm} L${x + arm} ${y + arm} M${x - arm} ${y + arm} L${x + arm} ${y - arm}`
    );
    mark.setAttribute("fill", "none");
    // [knowledge] Inline style: verovio's `#<id> path` rule outranks a presentation attribute.
    mark.setAttribute("stroke", colour);
    (mark as SVGElement).style.setProperty("stroke", colour);
    mark.setAttribute("stroke-width", String(space / 5));
    group.appendChild(mark);

    const title = doc.createElementNS(SVG_NS, "title");
    title.textContent = "Played, with no note in the score";
    group.appendChild(title);

    return group;
}
