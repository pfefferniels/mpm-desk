/**
 * Bar numbers, and where they begin on the tick grid, read out of the MEI.
 *
 * A bar's tick is the earliest date of any note in it; a bar holding only rests is absent.
 */
export const measureTicks = (
    mei: string,
    dates: ReadonlyMap<string, number>,
): Map<number, number> => {
    const doc = new DOMParser().parseFromString(mei, 'application/xml');
    const ticks = new Map<number, number>();

    for (const measure of doc.querySelectorAll('measure')) {
        const n = Number(measure.getAttribute('n'));
        if (!Number.isFinite(n)) continue;

        let earliest: number | undefined;
        for (const note of measure.querySelectorAll('note')) {
            const id = note.getAttribute('xml:id');
            const date = id === null ? undefined : dates.get(id);
            if (date === undefined) continue;
            if (earliest === undefined || date < earliest) earliest = date;
        }

        if (earliest !== undefined) ticks.set(n, earliest);
    }

    return ticks;
};

/**
 * The stretch of the tick grid two bar numbers cover, ends included: `to` reaches to the start
 * of the next bar, or to `Infinity` where none follows.
 */
export const tickRange = (
    ticks: ReadonlyMap<number, number>,
    from: number,
    to: number,
): { from: number; to: number } | undefined => {
    const start = ticks.get(Math.min(from, to));
    if (start === undefined) return undefined;

    const last = Math.max(from, to);
    const after = ticks.get(last + 1);
    if (after !== undefined) return { from: start, to: after };

    const end = ticks.get(last);
    if (end === undefined) return undefined;
    return { from: start, to: Infinity };
};
