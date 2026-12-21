/** The map an expansion (a `Modify` that states `points`) draws through them, and the way back. */
// [knowledge] Keep this free of the transformer chain: desks and the work file import it alone.

/** A value as the recording has it, and the value it is to have instead. */
export type ExpansionPoint = [from: number, to: number];

const rising = (values: readonly number[]) => values.every((v, k) => k === 0 || v > values[k - 1]);

/**
 * The map the points draw, or `null` where they draw none: fewer than two, a value that is not a
 * finite number, or recorded values that do not rise.
 *
 * The map is linear between points and extends the outermost lines beyond them.
 */
export const expansion = (points: readonly ExpansionPoint[]): ((value: number) => number) | null => {
    if (points.length < 2) return null;
    if (points.some(([from, to]) => !Number.isFinite(from) || !Number.isFinite(to))) return null;
    if (!rising(points.map(([from]) => from))) return null;

    return (value) => {
        let k = 1;
        while (k < points.length - 1 && value > points[k][0]) k++;
        const [x0, y0] = points[k - 1];
        const [x1, y1] = points[k];
        return y0 + ((value - x0) * (y1 - y0)) / (x1 - x0);
    };
};

/** The map back, from a new value to the recorded one, or `null` unless new values also rise. */
export const inverseExpansion = (
    points: readonly ExpansionPoint[],
): ((value: number) => number) | null => {
    if (!expansion(points) || !rising(points.map(([, to]) => to))) return null;
    return expansion(points.map(([from, to]): ExpansionPoint => [to, from]));
};
