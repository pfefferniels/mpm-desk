/**
 * A passage the performer left out, marked with a bracket.
 *
 * A group too crowded to read in the performed layout is hidden and replaced by a fixed-width
 * bracket holding its note count; a group with room keeps its notes inside the bracket.
 */

import { staffSpace, type ScoreOptions } from "./toolkit";

const SVG_NS = "http://www.w3.org/2000/svg";
const MARK_CLASS = "performanceOmission";
/** Marks the notes this module has taken out, so that it can put them back */
const HIDDEN_ATTRIBUTE = "data-omitted";

/** The colour of a note the performer did not play */
export const OMITTED_COLOUR = "#dc2626";

/** The average room between noteheads, in staff spaces, below which a group is crowded. */
const ROOM_PER_NOTE = 0.9;

export interface OmittedGroup {
    /** The divergence, so that a click on the mark asks about it */
    divergenceId: string;
    /** The written notes that went unplayed, in sounding order */
    scoreIds: readonly string[];
    /** Drawn faintly until the reader has said what it is */
    resolved: boolean;
}

export function clearOmissionMarks(root: Element): void {
    root.querySelectorAll(`.${MARK_CLASS}`).forEach((mark) => mark.remove());
    for (const note of root.querySelectorAll(`[${HIDDEN_ATTRIBUTE}]`)) {
        (note as SVGElement).style.removeProperty("display");
        note.removeAttribute(HIDDEN_ATTRIBUTE);
    }
}

/** A note verovio has drawn, and where on which staff it drew it. */
interface Placed {
    note: Element;
    x: number;
    y: number;
    staff: Element;
}

const escaped = (id: string) =>
    typeof CSS?.escape === "function" ? CSS.escape(id) : id;

function placed(root: Element, id: string): Placed | undefined {
    const note = root.querySelector(`[data-id="${escaped(id)}"]`);
    if (!note) return undefined;

    const translate = note
        .querySelector(".notehead use")
        ?.getAttribute("transform")
        ?.match(/translate\(\s*([-0-9.]+)[\s,]+([-0-9.]+)/);
    const staff = note.closest(".staff");
    if (!translate || !staff) return undefined;

    return { note, x: Number(translate[1]), y: Number(translate[2]), staff };
}

export function drawOmissionMarks(
    root: Element,
    groups: readonly OmittedGroup[],
    options?: Partial<ScoreOptions> & { colour?: string }
): void {
    clearOmissionMarks(root);
    if (groups.length === 0) return;

    const space = staffSpace(options);
    const colour = options?.colour ?? OMITTED_COLOUR;
    /** Staves that lost notes, swept once at the end for what those notes held up */
    const emptied = new Set<Element>();

    for (const group of groups) {
        const notes = group.scoreIds
            .map((id) => placed(root, id))
            .filter((note): note is Placed => note !== undefined);
        if (notes.length < 2) continue;

        // Crowding is judged for the group as a whole, across staves
        const xs = notes.map((note) => note.x);
        const extent = Math.max(...xs) - Math.min(...xs);
        const crowded = extent < (notes.length - 1) * space * ROOM_PER_NOTE;

        const staves = new Map<Element, Placed[]>();
        for (const note of notes) {
            const on = staves.get(note.staff) ?? [];
            on.push(note);
            staves.set(note.staff, on);
        }

        for (const [staff, on] of staves) {
            if (crowded) {
                for (const note of on) {
                    (note.note as SVGElement).style.display = "none";
                    note.note.setAttribute(HIDDEN_ATTRIBUTE, group.divergenceId);
                }
                emptied.add(staff);
            }

            staff.appendChild(
                bracket(staff, on, {
                    group,
                    space,
                    colour,
                    // Counted only where the notes are hidden
                    count: crowded ? notes.length : undefined,
                })
            );
        }
    }

    // After every group: a beam is orphaned only once all its notes are hidden
    for (const staff of emptied) hideOrphans(staff);
}

/** Hides the stems, beams, tuplets and ledger lines whose notes have all been hidden. */
function hideOrphans(staff: Element): void {
    const gone = (note: Element) => note.hasAttribute(HIDDEN_ATTRIBUTE);

    for (const group of staff.querySelectorAll(".chord, .beam, .tuplet")) {
        const notes = [...group.querySelectorAll(".note")];
        if (notes.length > 0 && notes.every(gone)) {
            (group as SVGElement).style.display = "none";
            group.setAttribute(HIDDEN_ATTRIBUTE, "");
        }
    }

    for (const line of staff.querySelectorAll("[data-related]")) {
        const related = line.getAttribute("data-related")?.replace(/^#/, "");
        const note = related && staff.querySelector(`[data-id="${escaped(related)}"]`);
        if (note && gone(note)) {
            (line as SVGElement).style.display = "none";
            line.setAttribute(HIDDEN_ATTRIBUTE, "");
        }
    }
}

/** Where the staff's own lines run, which is what a bracket is sized against. */
function staffExtent(staff: Element): { top: number; bottom: number } | undefined {
    const ys = [...staff.children]
        .filter((child) => child.tagName === "path")
        .map((line) => Number(line.getAttribute("d")?.match(/^M[\s]*[-0-9.]+\s+([-0-9.]+)/)?.[1]))
        .filter((y) => Number.isFinite(y));

    if (ys.length === 0) return undefined;
    return { top: Math.min(...ys), bottom: Math.max(...ys) };
}

function bracket(
    staff: Element,
    on: Placed[],
    {
        group,
        space,
        colour,
        count,
    }: { group: OmittedGroup; space: number; colour: string; count?: number }
): Element {
    const doc = staff.ownerDocument;
    const xs = on.map((note) => note.x);
    const ys = on.map((note) => note.y);

    // Reaches past both the staff and the notes it holds
    const lines = staffExtent(staff);
    const top = Math.min(lines?.top ?? Infinity, Math.min(...ys)) - space * 0.5;
    const bottom = Math.max(lines?.bottom ?? -Infinity, Math.max(...ys)) + space * 0.5;

    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    // A notehead sits right of its point, so a bracket holding notes opens wider on the right.
    const left = count === undefined ? Math.min(...xs) - space * 0.7 : middle - space * 0.8;
    const right = count === undefined ? Math.max(...xs) + space * 1.7 : middle + space * 0.8;
    const serif = space * 0.35;

    const mark = doc.createElementNS(SVG_NS, "g");
    mark.setAttribute("class", MARK_CLASS);
    mark.setAttribute("data-divergence", group.divergenceId);
    mark.setAttribute("opacity", group.resolved ? "1" : "0.8");
    mark.setAttribute("style", "cursor: pointer");

    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute(
        "d",
        `M${left + serif} ${top} L${left} ${top} L${left} ${bottom} L${left + serif} ${bottom} ` +
            `M${right - serif} ${top} L${right} ${top} L${right} ${bottom} L${right - serif} ${bottom}`
    );
    path.setAttribute("fill", "none");
    // [knowledge] `fill: none !important`: a rule painting the whole mark would fill the bracket.
    (path as SVGElement).style.setProperty("fill", "none", "important");
    // [knowledge] Inline style: verovio's `#<id> path` rule outranks a presentation attribute.
    path.setAttribute("stroke", colour);
    (path as SVGElement).style.setProperty("stroke", colour);
    path.setAttribute("stroke-width", String(space / 5));
    mark.appendChild(path);

    if (count !== undefined) {
        const label = doc.createElementNS(SVG_NS, "text");
        label.setAttribute("x", String(middle));
        label.setAttribute("y", String(top - space * 0.4));
        label.setAttribute("text-anchor", "middle");
        label.setAttribute("fill", colour);
        label.setAttribute("font-size", String(space));
        label.setAttribute("font-family", "sans-serif");
        label.textContent = String(count);
        mark.appendChild(label);
    }

    const title = doc.createElementNS(SVG_NS, "title");
    title.textContent = `${count ?? on.length} notes the recording does not play`;
    mark.appendChild(title);

    return mark;
}
