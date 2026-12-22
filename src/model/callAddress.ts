/**
 * A call's address: the shortest start of its id, at least {@link MIN_ADDRESS} long, that no
 * other call shares. The URL hash carries it, and `https://welte225.org/mpm/<address>` forwards it.
 */

/** The minimum address length; a shorter prefix would match too much by chance. */
export const MIN_ADDRESS = 8;

/** The shortest start of `id`, at least {@link MIN_ADDRESS} long, that no other of `ids` shares. */
export const callAddress = (id: string, ids: readonly string[]): string => {
    for (let length = MIN_ADDRESS; length < id.length; length++) {
        const prefix = id.slice(0, length);
        if (!ids.some((other) => other !== id && other.startsWith(prefix))) return prefix;
    }
    return id;
};

/** The hash naming the one call selected, or `''` where none or several are selected. */
export const selectionHash = (selected: ReadonlySet<string>, calls: readonly { id: string }[]): string => {
    const [only] = selected;
    return selected.size === 1 && only !== undefined
        ? '#' + callAddress(only, calls.map((call) => call.id))
        : '';
};

/**
 * The one call an address names, or undefined where it names none or several. A whole id names
 * its call even where another id starts with it.
 */
export const callAt = <T extends { id: string }>(address: string, calls: readonly T[]): T | undefined => {
    if (address.length < MIN_ADDRESS) return undefined;
    const exact = calls.find((call) => call.id === address);
    if (exact) return exact;
    const matches = calls.filter((call) => call.id.startsWith(address));
    return matches.length === 1 ? matches[0] : undefined;
};

/**
 * Why an address opens no call, for the reader who followed it: too short, the start of several
 * ids, or the start of none.
 */
export const missedAddress = (address: string, calls: readonly { id: string }[]): string => {
    if (address.length < MIN_ADDRESS)
        return `#${address} is too short to name a call: an address is at least ${String(MIN_ADDRESS)} characters long.`;
    const starting = calls.filter((call) => call.id.startsWith(address)).length;
    if (starting > 1)
        return `#${address} is the start of ${String(starting)} calls. A longer address names one of them.`;
    return `No call of this reconstruction is at #${address}.`;
};
