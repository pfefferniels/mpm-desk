/**
 * The work file: what a reconstruction is saved as, and read back from.
 *
 * Its `provenance`, the calls in the order they ran, rebuilds the chain that turns the same MEI
 * into the same MPM.
 */

/** What a reconstruction is *of*: a name, and the two documents it moves between. */
interface Work {
    name: string;
    /** Path to the MEI, relative to the file. */
    mei: string;
    /** Path to the MPM the chain writes. */
    mpm: string;
}

/**
 * One transformer call, as the file records it: enough to build it and run it again.
 *
 * In the file, a `Set` option is `{ dataType: 'Set', value: [...] }` and a `Map` option
 * `{ dataType: 'Map', value: [[k, v], ...] }`.
 */
export interface Call {
    id: string;
    /** The name of the transformer that made the call, as the registry knows it. */
    name: string;
    options: Record<string, unknown>;

    /**
     * The `xml:id`s this call is answerable for, as of the run it was last saved from.
     *
     * Recorded because only running the chain can derive it.
     */
    elements?: string[];

    /**
     * The stretch of score it acted on, in ticks: `to` is null where it names a date, and the
     * field is absent where it names no place. Recorded, as an `InsertPedal` takes a run to place.
     */
    range?: { from: number; to: number | null };
}

export interface WorkFile extends Work {
    provenance: Call[];
    /** Desk state the chain does not read; opaque, since only the desks may depend on its shape. */
    secondary?: Record<string, unknown>;
}

// [knowledge] Parse and write work files only through these: `Map` and `Set` options travel in
// envelopes, and a reviver without the matching replacer silently turns each into `{}`.

/** `Map` and `Set` survive the round trip; nothing else needs to. */
function replacer(_: string, value: unknown) {
    if (value instanceof Map) return { dataType: 'Map', value: Array.from(value.entries()) };
    if (value instanceof Set) return { dataType: 'Set', value: Array.from(value.values()) };
    return value;
}

function reviver(_: string, value: unknown) {
    if (typeof value === 'object' && value !== null && 'dataType' in value) {
        const envelope = value as { dataType?: unknown; value?: unknown };
        if (envelope.dataType === 'Map' && Array.isArray(envelope.value))
            return new Map(envelope.value as [unknown, unknown][]);
        if (envelope.dataType === 'Set' && Array.isArray(envelope.value))
            return new Set(envelope.value as unknown[]);
    }
    return value;
}

/** An older work file, which also carries `segments` and a `segment` on each call. */
interface LegacyWorkFile extends WorkFile {
    segments?: unknown;
    provenance: (Call & { segment?: unknown })[];
}

/**
 * Former transformer names, mapped to the current ones. Options carry over, except as
 * {@link nameEveryGrace} rewrites them.
 */
// [knowledge] A `Map`, so that a name like `constructor` cannot read an inherited member.
const RENAMED: ReadonlyMap<string, string> = new Map([
    ['InsertDynamicsInstructions', 'InsertDynamics'],
    ['Align', 'AlignSource'],
    ['Expand', 'Modify'],
    ['InsertGraceNotes', 'InsertTemporalSpread'],
]);

/**
 * Writes out `graces: 'all'` on an `InsertGraceNotes` call that names no `group`, which under
 * its new name would mean the chords instead.
 *
 * Run it before the call is renamed.
 */
function nameEveryGrace(call: Call): void {
    if (call.name !== 'InsertGraceNotes') return;
    if (typeof call.options['group'] === 'string') return;
    call.options = {
        ...Object.fromEntries(Object.entries(call.options).filter(([key]) => key !== 'group')),
        graces: 'all',
    };
}

/**
 * Renames an `InsertDynamics` call's `phantomVelocities` to `guides` in place, keeping its
 * position; a call that already has `guides` keeps them.
 *
 * Run it after the call is renamed.
 */
function renameGuides(call: Call): void {
    if (call.name !== 'InsertDynamics' || !('phantomVelocities' in call.options)) return;
    if ('guides' in call.options) {
        delete call.options['phantomVelocities'];
        return;
    }
    call.options = Object.fromEntries(
        Object.entries(call.options).map(([key, value]) => [
            key === 'phantomVelocities' ? 'guides' : key,
            value,
        ]),
    );
}

/**
 * Reads a work file, reviving the `Map` and `Set` options a chain needs in order to run.
 *
 * Checks only the shape: an unknown transformer is left for the chain builder to report. An
 * older file is brought up to date: its claims dropped, former names and guides renamed.
 */
export function parseWorkFile(json: string): WorkFile {
    const work = JSON.parse(json, reviver) as LegacyWorkFile;
    delete work.segments;
    for (const call of work.provenance) {
        delete call.segment;
        nameEveryGrace(call);
        call.name = RENAMED.get(call.name) ?? call.name;
        renameGuides(call);
    }
    return work;
}

/** Writes a work file, with the `Map` and `Set` options wrapped so they survive. */
export function serializeWorkFile(work: WorkFile): string {
    return JSON.stringify(work, replacer, 2);
}

/** The recording ids `MakeChoice` calls preferred, the ones preferred for timing first. */
export const sourcesOf = (provenance: readonly Call[]): string[] => {
    const options = provenance
        .filter((call) => call.name === 'MakeChoice')
        .map((call) => call.options);
    const timing = options.flatMap((o) =>
        typeof o['prefer'] === 'string'
            ? o['aspect'] === undefined || o['aspect'] === 'timing'
                ? [o['prefer']]
                : []
            : [o['timing']],
    );
    const rest = options.flatMap((o) =>
        typeof o['prefer'] === 'string' ? [o['prefer']] : [o['velocity'], o['pedalling']],
    );
    return Array.from(
        new Set([...timing, ...rest].filter((id): id is string => typeof id === 'string')),
    );
};
