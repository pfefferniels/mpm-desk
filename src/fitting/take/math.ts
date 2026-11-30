/** The arithmetic a take is read with. */

export const clip = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** The value at rank `q` (0 to 1) of `values` sorted, rounded to the nearest rank; 0 for none. */
export function percentile(values: ArrayLike<number>, q: number): number {
    if (values.length === 0) return 0;
    const sorted = Float64Array.from(values).sort();
    return sorted[Math.round(q * (sorted.length - 1))];
}

/** The median (the upper one of an even count); 0 for none. */
export const median = (values: ArrayLike<number>): number => percentile(values, 0.5);

/** The value in `values` nearest `target` (the first of two as near); Infinity for none. */
export const nearest = (values: readonly number[], target: number): number =>
    values.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a), Infinity);

/** Group values by a key, keeping their order within each group. */
export function groupBy<T, K>(items: Iterable<T>, key: (item: T) => K): Map<K, T[]> {
    const groups = new Map<K, T[]>();
    for (const item of items) {
        const k = key(item);
        const group = groups.get(k);
        if (group) group.push(item);
        else groups.set(k, [item]);
    }
    return groups;
}
