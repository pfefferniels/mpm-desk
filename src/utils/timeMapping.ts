/** Sorted [tick, seconds] pairs, for interpolating between symbolic and physical time. */
export type LookupTable = [number, number][];

/**
 * A sorted lookup table from tick/onset pairs, deduplicated by tick and skipping non-finite ones,
 * or null if none is left.
 */
export function buildLookupTable(
    pairs: [number, number][],
    extraPairs?: [number, number][]
): LookupTable | null {
    const seen = new Set<number>();
    const result: [number, number][] = [];

    const add = (tick: number, seconds: number) => {
        if (!Number.isFinite(tick) || !Number.isFinite(seconds)) return;
        if (seen.has(tick)) return;
        seen.add(tick);
        result.push([tick, seconds]);
    };

    for (const [tick, seconds] of pairs) add(tick, seconds);
    for (const [tick, seconds] of extraPairs ?? []) add(tick, seconds);

    if (result.length === 0) return null;

    result.sort((a, b) => a[0] - b[0]);
    return result;
}

/**
 * Seconds at `tick`, interpolated linearly in the table and extrapolated beyond its ends.
 *
 * O(log n) in the table's length.
 */
export function tickToSeconds(table: LookupTable, tick: number): number {
    if (table.length === 0) return 0;
    if (table.length === 1) return table[0][1];

    if (tick <= table[0][0]) {
        const [t0, s0] = table[0];
        const [t1, s1] = table[1];
        const rate = (s1 - s0) / (t1 - t0);
        return s0 + rate * (tick - t0);
    }

    if (tick >= table[table.length - 1][0]) {
        const [t0, s0] = table[table.length - 2];
        const [t1, s1] = table[table.length - 1];
        const rate = (s1 - s0) / (t1 - t0);
        return s1 + rate * (tick - t1);
    }

    let lo = 0;
    let hi = table.length - 1;
    while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (table[mid][0] <= tick) {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    const [t0, s0] = table[lo];
    const [t1, s1] = table[hi];
    if (t1 === t0) return s0;
    const t = (tick - t0) / (t1 - t0);
    return s0 + t * (s1 - s0);
}

/**
 * The tick at `seconds`, interpolated linearly in the table and extrapolated beyond its ends.
 *
 * O(log n) in the table's length.
 */
export function secondsToTick(table: LookupTable, seconds: number): number {
    if (table.length === 0) return 0;
    if (table.length === 1) return table[0][0];

    if (seconds <= table[0][1]) {
        const [t0, s0] = table[0];
        const [t1, s1] = table[1];
        const rate = (t1 - t0) / (s1 - s0);
        return t0 + rate * (seconds - s0);
    }

    if (seconds >= table[table.length - 1][1]) {
        const [t0, s0] = table[table.length - 2];
        const [t1, s1] = table[table.length - 1];
        const rate = (t1 - t0) / (s1 - s0);
        return t1 + rate * (seconds - s1);
    }

    let lo = 0;
    let hi = table.length - 1;
    while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (table[mid][1] <= seconds) {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    const [t0, s0] = table[lo];
    const [t1, s1] = table[hi];
    if (s1 === s0) return t0;
    const t = (seconds - s0) / (s1 - s0);
    return t0 + t * (t1 - t0);
}
