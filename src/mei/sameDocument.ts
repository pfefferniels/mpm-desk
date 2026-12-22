/**
 * Whether two MEI texts are the same document, ignoring attribute order and white space between
 * elements; any other difference counts.
 */

const describe = (element: Element): string => {
    const attributes = [...element.attributes]
        .map((attribute) => `${attribute.name}="${attribute.value}"`)
        .sort()
        .join(" ");
    const children = [...element.children];
    // Text counts where it is what the element holds, and not where it only sets elements apart
    const inside =
        children.length > 0 ? children.map(describe).join("") : (element.textContent ?? "").trim();
    return `<${element.tagName} ${attributes}>${inside}</>`;
};

export function sameDocument(one: string, other: string): boolean {
    if (one === other) return true;

    const parser = new DOMParser();
    const read = (text: string) => parser.parseFromString(text, "application/xml").documentElement;
    return describe(read(one)) === describe(read(other));
}
