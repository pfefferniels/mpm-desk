import { TAKE_TRANSFORMERS } from '../../fitting/take/calls';
import type { TakeOptions, TakeSection } from '../../fitting/transformers/take/Take';
import type { Call } from '../../model/Work';

/**
 * The takes as the document holds them, and every way the take desk changes it.
 *
 * A take is one `Take` call: what was hummed and tapped, how it was read, and the ids of the
 * plain calls it was read as, which stand in the document after it. Those are *derived*: a take
 * read again with other settings writes what it comes to in their place.
 *
 * Everything here is a function from the calls to an edit, `{ remove, add }`, which is what
 * `useWorkDocument().replaceCalls` takes: one step of undo for a take and all its calls.
 */

const TAKE = 'Take';
const DESCRIBE = 'Describe';
const WRITTEN: ReadonlySet<string> = new Set(TAKE_TRANSFORMERS);

/** A take as the document holds it. */
export interface HeldTake extends TakeOptions {
    /** The id of its `Take` call. */
    id: string;
}

/** What `replaceCalls` takes. */
interface Edit {
    remove: string[];
    add: Call[];
}

const isTake = (call: Call): boolean => call.name === TAKE;

const numberOr = (value: unknown, otherwise: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : otherwise;

const idsOf = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

const sectionOf = (value: unknown): TakeSection => {
    const stated = (value ?? {}) as Partial<TakeSection>;
    return {
        firstBar: numberOr(stated.firstBar, 1),
        lastBar: numberOr(stated.lastBar, 1),
        from: numberOr(stated.from, 0),
        to: numberOr(stated.to, 0),
    };
};

/** A `Take` call read as a take, whatever a file left out of it. */
const takeOf = (call: Call): HeldTake => {
    const o = call.options;
    return {
        id: call.id,
        section: sectionOf(o['section']),
        start: numberOr(o['start'], 0),
        taps: Array.isArray(o['taps']) ? o['taps'].filter((t): t is number => typeof t === 'number') : [],
        pulse: numberOr(o['pulse'], 720),
        sound: typeof o['sound'] === 'string' ? o['sound'] : '',
        smoothing: numberOr(o['smoothing'], 0.6),
        prominence: numberOr(o['prominence'], 2),
        between: numberOr(o['between'], 1),
        tapLead: typeof o['tapLead'] === 'number' ? o['tapLead'] : null,
        date: typeof o['date'] === 'string' ? o['date'] : null,
        calls: idsOf(o['calls']),
    };
};

/** The takes of a document, in its order. */
export const takesOf = (calls: readonly Call[]): HeldTake[] => calls.filter(isTake).map(takeOf);

/** A take as the document is to hold it. */
const takeCall = ({ id, ...options }: HeldTake): Call => ({
    id,
    name: TAKE,
    options: { ...options, section: { ...options.section }, taps: [...options.taps], calls: [...options.calls] },
});

/** The stretch of score a call of a transformer a take writes acts on; null for one about no date. */
const spanOf = (call: Call): { from: number; to: number } | null => {
    const o = call.options;
    const from = o['from'];
    const to = o['to'];
    const date = o['date'];
    if (typeof from === 'number' && typeof to === 'number') return { from, to };
    if (typeof date === 'number') {
        const length = o['length'];
        return { from: date, to: typeof length === 'number' ? date + length : date };
    }
    return null;
};

/** What stands where a take is to be written. */
export interface Standing {
    /** Calls made on the other desks, or by another take, wholly inside the bars: a take can take their place. */
    within: Call[];
    /** Those that reach into the bars from outside them, and stay. */
    across: Call[];
}

/**
 * The calls of the five transformers a take writes that stand in the bars it was hummed over,
 * other than its own. A remark's calls are not among them: the describe desk resolves those
 * anew against whatever stands, a take's calls included.
 */
export const standingIn = (calls: readonly Call[], section: TakeSection, take?: string): Standing => {
    const own = new Set(take === undefined ? [] : (calls.filter((c) => c.id === take).flatMap((c) => idsOf(c.options['calls']))));
    const remarks = new Set(calls.filter((c) => c.name === DESCRIBE).flatMap((c) => idsOf(c.options['calls'])));
    const within: Call[] = [];
    const across: Call[] = [];
    for (const call of calls) {
        if (!WRITTEN.has(call.name) || own.has(call.id) || remarks.has(call.id)) continue;
        const span = spanOf(call);
        if (!span) continue;
        const point = span.to === span.from;
        const inside = point
            ? span.from >= section.from && span.from < section.to
            : span.from >= section.from && span.to <= section.to;
        const overlaps = point ? inside : span.from < section.to && span.to > section.from;
        if (inside) within.push(call);
        else if (overlaps) across.push(call);
    }
    return { within, across };
};

/**
 * A take written with the calls it was read as, after every other call: in place of what it was
 * read as before, where the document already holds it, and of `replace`, the calls made by hand it
 * is to take the place of.
 */
export const written = (calls: readonly Call[], take: HeldTake, read: readonly Call[], replace: readonly string[] = []): Edit => {
    const before = calls.find((call) => call.id === take.id);
    const owned = before ? idsOf(before.options['calls']) : [];
    return {
        remove: [...(before ? [before.id] : []), ...owned, ...replace],
        add: [takeCall({ ...take, calls: read.map((call) => call.id) }), ...read],
    };
};

/** One take taken out, with every call it was read as. */
export const removed = (calls: readonly Call[], id: string): Edit => {
    const take = calls.find((call) => call.id === id && isTake(call));
    return take ? { remove: [take.id, ...idsOf(take.options['calls'])], add: [] } : { remove: [], add: [] };
};

/** Of the calls a take was read as, those the document still holds. */
export const standingOf = (calls: readonly Call[], take: HeldTake): Call[] => {
    const owned = new Set(take.calls);
    return calls.filter((call) => owned.has(call.id));
};

/** The sound files the takes of a document name: what of the voices a project keeps. */
export const soundsNamed = (calls: readonly Call[]): Set<string> =>
    new Set(takesOf(calls).flatMap((take) => (take.sound ? [take.sound] : [])));
