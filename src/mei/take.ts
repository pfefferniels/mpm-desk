/** What a take is named after: the id an IRI ends in, or else the name as it stands. */
const idOf = (name: string): string => {
    if (!URL.canParse(name)) return name;
    const { protocol, pathname } = new URL(name);
    if (protocol !== 'https:' && protocol !== 'http:') return name;
    const last = pathname.split('/').filter(Boolean).at(-1);
    return last ? decodeURIComponent(last) : name;
};

/**
 * The name a take goes by: `#take-` and what it was read from, as the `@source` of its
 * `<recording>` and everything that refers to the take.
 *
 * Characters an `xml:id` cannot hold become hyphens; `take-` keeps a leading digit legal.
 *
 * https://github.com/pfefferniels/as-played-by
 */
export const takeSource = (name: string): string =>
    `#take-${idOf(name).replace(/[^\p{L}\p{M}\p{N}._-]/gu, '-')}`;

/** The `xml:id` of the `<manifestation>` a take's `@source` points at, with or without `#`. */
export const manifestationIdOf = (source: string): string => source.replace(/^#/, '');
