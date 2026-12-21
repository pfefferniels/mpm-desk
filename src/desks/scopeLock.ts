/**
 * Which scopes the open desk may not write into, and which scope is set instead.
 *
 * MPM does not merge a part's map with the global map of the same type (espressivo's
 * `Performance.resolvePartMaps` takes one or the other), so a scope is locked while it holds
 * nothing of what the desk writes and the other kind of scope does. Only the editor asks.
 */
import { getInstructions } from '../fitting/instructions/index';
import type { InstructionType, Mpm, Scope } from '../fitting/instructions/index';

/** A part the scope picker offers. */
export interface PartOption {
    /** The part's index, as the alignment numbers them (`Part 1` is `0`). */
    scope: number;
    /** What the voice layout calls it, or `Part n` where nothing has named it. */
    label: string;
}

/** What the exclusivity rule says about the document in hand. */
export interface ScopeLock {
    /** Scope ⇒ the note against it, naming the scope set in its place; empty while all are free. */
    readonly locked: ReadonlyMap<Scope, string>;
    /**
     * The scopes already holding what the desk writes, `<global>` first: the first is where a
     * picker left on a locked scope belongs. Never empty while `locked` is not.
     */
    readonly holding: readonly Scope[];
}

/** Nothing locked: no desk that writes a map is open, or no document is loaded yet. */
export const NO_SCOPE_LOCK: ScopeLock = { locked: new Map(), holding: [] };

/** `Part 1`, `Part 1 and Part 2`, `Part 1, Part 2 and Part 3`. */
const listed = (names: readonly string[]): string => {
    const last = names.at(-1);
    if (last === undefined) return '';
    return names.length === 1 ? last : `${names.slice(0, -1).join(', ')} and ${last}`;
};

const agree = (count: number, one: string, several: string): string => (count === 1 ? one : several);

/** What the picker may do, for the document in hand and the types the open desk writes. */
export const lockedScopes = (
    mpm: Mpm,
    writes: readonly InstructionType[],
    parts: readonly PartOption[],
): ScopeLock => {
    if (writes.length === 0) return NO_SCOPE_LOCK;

    const typesIn = (scope: Scope) =>
        writes.filter((type) => getInstructions(mpm, type, scope).length > 0);

    const inGlobal = typesIn('global');
    const inParts = parts.map((part) => ({ ...part, types: typesIn(part.scope) }));
    const setParts = inParts.filter((part) => part.types.length > 0);

    const locked = new Map<Scope, string>();

    if (inGlobal.length === 0 && setParts.length > 0) {
        const labels = setParts.map((part) => part.label);
        locked.set('global', `${listed(labels)} ${agree(labels.length, 'is', 'are')} already set`);
    }

    if (inGlobal.length > 0)
        for (const part of inParts)
            if (part.types.length === 0) locked.set(part.scope, 'global is already set');

    const holding: Scope[] = inGlobal.length > 0 ? ['global'] : [];
    holding.push(...setParts.map((part) => part.scope));

    return { locked, holding };
};
