import type { DescriptionRun, Step } from '../../fitting/description/client';
import type { DescribedPlace, WrittenAt } from '../../fitting/transformers/description/Describe';
import { serializeWorkFile, type Call } from '../../model/Work';

/** The describe desk's remarks as the document stores them, and the edits that change them. */

// [knowledge] Every edit rewrites all remarks in order, after the hand-made calls: `replaceCalls`
// appends, document order decides which undated remark owns a shared place, and runs write there.

const DESCRIBE = 'Describe';

/** A remark as the document holds it. */
export interface Remark {
    id: string;
    text: string;
    /** Where it was drawn, for the expert; null for a remark said of hand-made calls. */
    about: DescribedPlace | null;
    /** Where a whole-piece remark's words were written on the roll. */
    at: WrittenAt | null;
    /** The model that turned it into steps; null if none has, or a hand did. */
    model: string | null;
    /** When it was made, ISO 8601. */
    date: string | null;
    steps: Step[];
    /** The ids of the calls its steps last resolved to. */
    calls: string[];
    /** The ids of hand-made calls it speaks of but does not own. */
    pointsTo: string[];
}

/** What `replaceCalls` takes. */
interface Edit {
    remove: string[];
    add: Call[];
}

const isDescribe = (call: Call): boolean => call.name === DESCRIBE;

const KINDS: readonly DescribedPlace['kind'][] = ['piece', 'span', 'notes', 'box', 'arrow'];

const placeOf = (value: unknown): DescribedPlace | null => {
    if (typeof value !== 'object' || value === null) return null;
    const stated = value as Partial<DescribedPlace>;
    return {
        kind: KINDS.includes(stated.kind as DescribedPlace['kind']) ? (stated.kind as DescribedPlace['kind']) : 'piece',
        from: typeof stated.from === 'number' ? stated.from : 0,
        to: typeof stated.to === 'number' ? stated.to : 0,
        notes: Array.isArray(stated.notes) ? stated.notes.filter((id): id is string => typeof id === 'string') : [],
    };
};

const atOf = (value: unknown): WrittenAt | null => {
    if (typeof value !== 'object' || value === null) return null;
    const { date, step } = value as Partial<WrittenAt>;
    return Number.isFinite(date) && Number.isFinite(step) ? { date: date as number, step: step as number } : null;
};

const stepsOf = (value: unknown): Step[] =>
    (Array.isArray(value) ? value : []).flatMap((step: Partial<Step> | null) =>
        typeof step?.name === 'string' ? [{ name: step.name, options: step.options ?? {} }] : [],
    );

const idsIn = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

const ownedBy = (call: Call): string[] => idsIn(call.options['calls']);

/** Reads a `Describe` call as a remark, defaulting whatever the file left out. */
const remarkOf = (call: Call): Remark => ({
    id: call.id,
    text: typeof call.options['text'] === 'string' ? call.options['text'] : '',
    about: placeOf(call.options['about']),
    at: atOf(call.options['at']),
    model: typeof call.options['model'] === 'string' ? call.options['model'] : null,
    date: typeof call.options['date'] === 'string' ? call.options['date'] : null,
    steps: stepsOf(call.options['steps']),
    calls: ownedBy(call),
    pointsTo: idsIn(call.options['pointsTo']),
});

/** Returns the hand-made calls: those neither a remark nor owned by one (pointed-to included). */
export const byHand = (calls: readonly Call[]): Call[] => {
    const owned = new Set(calls.filter(isDescribe).flatMap(ownedBy));
    return calls.filter((call) => !isDescribe(call) && !owned.has(call.id));
};

/** The remarks of a document, in its order. */
export const remarksOf = (calls: readonly Call[]): Remark[] => calls.filter(isDescribe).map(remarkOf);

/**
 * Returns the document with each remark that owns calls but has no steps (as DescribeIt files
 * store them) given those calls as steps; returns `calls` itself when none needs it.
 */
export const migrated = (calls: readonly Call[]): readonly Call[] => {
    const byId = new Map(calls.map((call) => [call.id, call]));
    let changed = false;
    const read = calls.map((call) => {
        if (!isDescribe(call) || stepsOf(call.options['steps']).length > 0) return call;
        const owned = ownedBy(call).flatMap((id) => byId.get(id) ?? []);
        if (owned.length === 0) return call;
        changed = true;
        return { ...call, options: { ...call.options, steps: owned.map(({ name, options }) => ({ name, options })) } };
    });
    return changed ? read : calls;
};

/** Returns the document with remark `id`'s steps and model set from `answer`, unresolved. */
export const answered = (calls: readonly Call[], id: string, answer: { steps: readonly Step[]; model: string }): Call[] =>
    calls.map((call) =>
        call.id === id && isDescribe(call)
            ? { ...call, options: { ...call.options, model: answer.model, steps: [...answer.steps] } }
            : call,
    );

/** Returns what a run depends on as one string: hand-made calls, each remark's steps and date. */
export const runKey = (calls: readonly Call[]): string => {
    const owned = new Set(calls.filter(isDescribe).flatMap(ownedBy));
    // [knowledge] Use the work file's writer, not JSON: options hold `Map`s and `Set`s.
    return serializeWorkFile({
        name: '',
        mei: '',
        mpm: '',
        provenance: calls
            .filter((call) => isDescribe(call) || !owned.has(call.id))
            .map(({ id, name, options }) =>
                name === DESCRIBE
                    ? { id, name, options: { date: options['date'] ?? null, steps: options['steps'] ?? [] } }
                    : { id, name, options },
            ),
    });
};

/** Returns a new remark's call, with no steps; `about` is null for a remark said of calls. */
export const remarkCall = (id: string, text: string, about: DescribedPlace | null, date: string, at?: WrittenAt | null): Call => ({
    id,
    name: DESCRIBE,
    options: {
        text,
        // Spans and the piece are given by their range; only sets, boxes and arrows keep notes.
        ...(about && { about: { ...about, notes: about.kind === 'span' || about.kind === 'piece' ? [] : [...about.notes] } }),
        ...(at && about?.kind === 'piece' && { at: { date: at.date, step: at.step } }),
        model: null,
        date,
        steps: [],
        calls: [],
    },
});

/** Returns an edit rewriting every remark, in order, as `each` maps it and its owned calls. */
const standing = (calls: readonly Call[], each: (remark: Call, owned: Call[]) => Call[]): Edit => {
    const byId = new Map(calls.map((call) => [call.id, call]));
    const remarks = calls.filter(isDescribe);
    const ownedOf = (remark: Call) => ownedBy(remark).flatMap((id) => byId.get(id) ?? []);
    return {
        remove: remarks.flatMap((remark) => [remark.id, ...ownedOf(remark).map((call) => call.id)]),
        add: remarks.flatMap((remark) => each(remark, ownedOf(remark))),
    };
};

/** Returns the edit writing a run's result: each reported remark followed by its resolved calls. */
export const resolved = (calls: readonly Call[], run: Pick<DescriptionRun, 'remarks'>): Edit => {
    const reports = new Map(run.remarks.map((report) => [report.id, report]));
    return standing(calls, (remark, owned) => {
        const report = reports.get(remark.id);
        // A remark the run does not report is kept, so a run never loses words.
        if (!report) return [remark, ...owned];
        const { id, name, options } = remark;
        return [{ id, name, options: { ...options, calls: report.concrete.map((call) => call.id) } }, ...report.concrete];
    });
};

/** A hand-made call that an answer on trial displaces, with what is left of it. */
export type Displaced = NonNullable<DescriptionRun['remarks'][number]['displaced']>[number];

/** Returns the hand-made calls that remark `id`'s answer displaces in `run`; empty if none. */
export const displacedBy = (run: Pick<DescriptionRun, 'remarks'>, id: string): readonly Displaced[] =>
    run.remarks.find((report) => report.id === id)?.displaced ?? [];

/**
 * Returns the edit writing an answer from its trial `run` on `calls`: the remark with its steps'
 * calls, and each hand-made call it displaces replaced by what is left of it.
 */
export const replaced = (
    calls: readonly Call[],
    id: string,
    answer: { steps: readonly Step[]; model: string },
    run: Pick<DescriptionRun, 'remarks'>,
): Edit => {
    const displaced = displacedBy(run, id);
    // [knowledge] Keep the order of `fitting/description/run.ts`: leftovers, then the remarks.
    const { remove, add } = resolved(answered(calls, id, answer), run);
    return {
        remove: [...displaced.map(({ call }) => call.id), ...remove],
        add: [...displaced.flatMap(({ left }) => left), ...add],
    };
};

/** Applies an edit as `replaceCalls` does: removes, then appends what it adds. */
export const edited = (calls: readonly Call[], { remove, add }: Edit): Call[] => {
    const gone = new Set(remove);
    return [...calls.filter((call) => !gone.has(call.id)), ...add];
};

/** Returns the edit adding `remark` after the document's remarks. */
export const made = (calls: readonly Call[], remark: Call): Edit => {
    const { remove, add } = standing(calls, (held, owned) => [held, ...owned]);
    return { remove, add: [...add, remark] };
};

/** Returns the edit changing one remark's words, which clears its model, steps and calls. */
export const reworded = (calls: readonly Call[], id: string, change: { text: string; date: string }): Edit =>
    standing(calls, (remark, owned) =>
        remark.id === id
            ? [{ id: remark.id, name: remark.name, options: { ...remark.options, ...change, model: null, steps: [], calls: [] } }]
            : [remark, ...owned],
    );

/** Returns the edit removing one remark with everything it owns. */
export const removed = (calls: readonly Call[], id: string): Edit =>
    standing(calls, (remark, owned) => (remark.id === id ? [] : [remark, ...owned]));

// Remarks said of hand-made calls: at most one remark points to each call.

/** Returns the remark's call with `pointsTo` and, if given, `about` replaced. */
const withPointers = (remark: Call, pointsTo: readonly string[], about?: DescribedPlace): Call => {
    const options = { ...remark.options };
    delete options['pointsTo'];
    return {
        id: remark.id,
        name: remark.name,
        options: { ...options, ...(about && { about }), ...(pointsTo.length > 0 && { pointsTo: [...pointsTo] }) },
    };
};

/**
 * Returns the remark and its owned calls without its pointers to `taken`, or nothing if that
 * leaves it with no pointers, steps or place.
 */
const without = (remark: Call, owned: readonly Call[], taken: ReadonlySet<string>): Call[] => {
    const pointsTo = idsIn(remark.options['pointsTo']);
    if (!pointsTo.some((id) => taken.has(id))) return [remark, ...owned];
    const kept = pointsTo.filter((id) => !taken.has(id));
    const bare = kept.length === 0 && stepsOf(remark.options['steps']).length === 0 && placeOf(remark.options['about']) === null;
    return bare ? [] : [withPointers(remark, kept), ...owned];
};

/** Returns the edit adding `remark` pointing to `ids`, taking them from any other remark. */
export const saidOf = (calls: readonly Call[], remark: Call, ids: readonly string[]): Edit => {
    const taken = new Set(ids);
    const { remove, add } = standing(calls, (held, owned) => without(held, owned, taken));
    return { remove, add: [...add, withPointers(remark, ids)] };
};

/** Returns the edit pointing remark `id` to `ids` as well, taking them from any other remark. */
export const pointed = (calls: readonly Call[], id: string, ids: readonly string[]): Edit => {
    const added = new Set(ids);
    return standing(calls, (remark, owned) => {
        if (remark.id !== id) return without(remark, owned, added);
        const kept = idsIn(remark.options['pointsTo']).filter((each) => !added.has(each));
        return [withPointers(remark, [...kept, ...added]), ...owned];
    });
};

/** Returns the edit removing every remark's pointers to `ids`. */
export const released = (calls: readonly Call[], ids: readonly string[]): Edit => {
    const taken = new Set(ids);
    return standing(calls, (remark, owned) => without(remark, owned, taken));
};
