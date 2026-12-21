/** Whether the reference is an absolute http(s) IRI. */
const isIri = (reference: string): boolean => {
    if (!URL.canParse(reference)) return false;
    const { protocol } = new URL(reference);
    return protocol === 'https:' || protocol === 'http:';
};

/**
 * The symbol of the roll a `<when>` performs: the first absolute http(s) IRI in its `@corresp`,
 * or nothing. Bare ids, as older takes and unlabelled files carry, are not symbols of the roll.
 */
export const symbolOf = (when: Element): string | undefined =>
    when.getAttribute('corresp')?.split(/\s+/).find(isIri);
