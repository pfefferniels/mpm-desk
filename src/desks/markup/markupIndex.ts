import { prettyXml } from 'espressivo';

/**
 * One line of the document as the desk shows it. `id` and `type` are present together or not
 * at all.
 */
interface MarkupLine {
    /** The line as it will be shown, its indentation included. */
    text: string;
    /** The `xml:id` this line's opening tag carries. */
    id?: string;
    /** The element this line opens: `tempo`, `rubato`, `movement`. */
    type?: string;
}

interface Markup {
    lines: readonly MarkupLine[];
    /** `xml:id` ⇒ the line that opens it, for scrolling to what is selected. */
    lineOf: ReadonlyMap<string, number>;
}

/** An opening tag at the head of a line, after `prettyXml`'s indentation. */
const OPENING_TAG = /^\s*<([A-Za-z_][\w.-]*)/;
const XML_ID = /\bxml:id="([^"]*)"/;

const EMPTY: Markup = { lines: [], lineOf: new Map() };

/**
 * The document, indented by espressivo's `prettyXml` and indexed by `xml:id`.
 *
 * The serializer writes the whole document on one line; indented, each element opens its own
 * line with its attributes, so a line maps to one element. A duplicate id keeps its first line.
 */
export const indexMarkup = (xml: string): Markup => {
    if (!xml) return EMPTY;

    const lines: MarkupLine[] = [];
    const lineOf = new Map<string, number>();

    for (const text of prettyXml(xml).split('\n')) {
        const id = XML_ID.exec(text)?.[1];
        if (id === undefined) {
            lines.push({ text });
            continue;
        }
        if (!lineOf.has(id)) lineOf.set(id, lines.length);
        const type = OPENING_TAG.exec(text)?.[1];
        lines.push({ text, id, ...(type !== undefined && { type }) });
    }

    return { lines, lineOf };
};
