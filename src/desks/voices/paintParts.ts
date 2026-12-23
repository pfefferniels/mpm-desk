import { colorForPart, PART_COLORS, UNASSIGNED } from './partColors';

/**
 * Colours a rendered score by the part each note is in.
 *
 * Writes an attribute per note for the stylesheet to read, not an inline style, so selection
 * and fading stay class toggles. Adds and removes no nodes, so `Score` can re-run it from a
 * `MutationObserver`.
 */
export const paintParts = (
    root: ParentNode,
    partOf: ReadonlyMap<string, number>,
    selected: ReadonlySet<string>,
    isolated: number | undefined,
): void => {
    for (const note of root.querySelectorAll('g.note')) {
        const id = note.getAttribute('data-id');
        if (!id) continue;

        const part = partOf.get(id);
        if (part === undefined) note.removeAttribute('data-part');
        else note.setAttribute('data-part', String(part));

        note.classList.toggle('voice-selected', selected.has(id));
        note.classList.toggle('voice-faded', isolated !== undefined && part !== isolated);
    }
};

/**
 * The stylesheet the attributes above are read by. Each rule sets both `fill` (noteheads) and
 * `color` (stems and beams, which verovio strokes with `currentColor`).
 *
 * @param haloWidth the selection outline's width in SVG units, a fraction of `staffSpace`
 */
export const partStyles = (haloWidth: number): string =>
    [
        ...PART_COLORS.map(
            (_, index) =>
                `g.note[data-part="${String(index + 1)}"] { fill: ${colorForPart(index + 1)}; color: ${colorForPart(index + 1)}; }`,
        ),
        `g.note:not([data-part]) { fill: ${UNASSIGNED}; color: ${UNASSIGNED}; }`,
        `g.note.voice-selected .notehead use { stroke: #111827; stroke-width: ${String(haloWidth)}; paint-order: stroke; }`,
        `g.note.voice-faded { opacity: .18; }`,
    ].join('\n');
