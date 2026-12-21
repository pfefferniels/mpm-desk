/** The fold at the centre of the editor: a work file in, a performance and its provenance out. */
// [knowledge] Keep this free of React, the DOM and the worker protocol: `recordArtefacts.ts`
// runs it too, so the thing under test is the thing that runs.
import { buildChain } from './chain';
import { validate } from './transformers/Order';
import { getTransformerOrder } from './transformers/TransformerRegistry';
import { createMpm, exportMPM, type Mpm, snapshotOf } from './instructions/index';
import { clearResidualCache, deriveResidual, residualStats } from './residual';
import { Describe } from './transformers/description/Describe';
import type { Transformer } from './transformers/Transformer';
import { Alignment, type AlignedGrace, type AlignedNote, type AlignedPedal, type ScoreNote } from './alignment';
import type { DatedTimeSignature } from './timeSignature';
import type { Call, WorkFile } from '../model/Work';

/** The recording as the chain left it, flattened enough to cross a worker boundary. */
export interface Ground {
    notes: AlignedNote[];
    pedals: AlignedPedal[];
    graces: AlignedGrace[];
    /** Not the recording's: the score the MPM is rendered against needs them. */
    tiedPrincipals: ScoreNote[];
    /** The metre, needed to rebuild an `Alignment`. */
    timeSignatures: DatedTimeSignature[];
}

/** The last of the calls that choose between the readings. */
const LAST_CHOICE = 'MakeChoice';

/** The last of the calls that edit the recording rather than fit to it. */
const LAST_CORRECTION = 'Modify';

/**
 * The copy moved by as much as the chain moved the recording after it was taken, so it shares
 * the time axis of every other desk. Moves the events of the copy it is handed.
 */
const onTheSameClock = (ground: Ground, shifted: number): Ground => {
    if (!shifted) return ground;
    const moved = new Alignment(ground.notes, ground.timeSignatures);
    moved.pedals = ground.pedals;
    moved.graces = ground.graces;
    moved.shiftBy(shifted);
    return { ...ground, pedals: moved.pedals, graces: moved.graces };
};

type Placed = NonNullable<CallOutcome['range']>;

/** From the first of some ranges to the last; a date alone stays one. */
const spanOf = ([first, ...rest]: readonly [Placed, ...Placed[]]): Placed =>
    rest.reduce(
        (span, range) => ({
            from: Math.min(span.from, range.from),
            to: Math.max(span.to ?? span.from, range.to ?? range.from),
        }),
        first,
    );

/**
 * The outcomes with each remark said of calls made by hand placed where those calls are, with
 * their evidence; where none of them has a place, the remark keeps its own.
 */
const placedByPointers = (
    outcomes: readonly CallOutcome[],
    transformers: readonly Transformer[],
): CallOutcome[] => {
    const byId = new Map(outcomes.map((outcome) => [outcome.id, outcome]));
    return outcomes.map((outcome, index) => {
        const transformer = transformers[index];
        if (!(transformer instanceof Describe)) return outcome;
        const pointed = (transformer.options.pointsTo ?? []).flatMap((id) => byId.get(id) ?? []);
        if (pointed.length === 0) return outcome;
        const [first, ...rest] = pointed.flatMap((each) => each.range ?? []);
        return {
            ...outcome,
            range: first ? spanOf([first, ...rest]) : outcome.range,
            evidence: [...new Set(pointed.flatMap((each) => each.evidence))],
        };
    });
};

const groundOf = (alignment: Alignment): Ground =>
    structuredClone({
        notes: alignment.allNotes,
        pedals: alignment.pedals,
        graces: alignment.graces,
        tiedPrincipals: alignment.tiedPrincipals,
        timeSignatures: alignment.timeSignatures,
    });

/**
 * What one call of the run is answerable for: the elements it wrote, where it acted, and what of
 * the recording it was fitted to.
 */
export interface CallOutcome {
    /** The `Call.id` this is reporting for. */
    id: string;
    /** The `xml:id`s of the MPM elements the call is answerable for (written or changed). */
    elements: readonly string[];
    /**
     * The stretch of score the call acted on, in ticks; `null` where it names no place at all.
     * `to` is `null` where the call names a single date rather than a span.
     */
    range: { from: number; to: number | null } | null;
    /**
     * The `xml:id`s of the aligned notes, or the recorded presses, the call was fitted to or
     * corrected (`Transformer.evidence`). Not recorded on save.
     */
    evidence: readonly string[];
}

export interface FitResult {
    /** The performance the chain wrote, as MPM XML. */
    mpm: string;
    /** The performance the chain wrote, as the document the desks read. */
    document: Mpm;
    /**
     * The performance just before the first call of each transformer {@link FitOptions.before}
     * names, by transformer name. Names the chain holds no call of are absent.
     */
    before: Partial<Record<string, Mpm>>;
    /** The recording the chain was fitted to, as the chain left it. */
    ground: Ground;
    /**
     * The recording as the corrections left it: after `MakeChoice`, `CorrectPedal` and `Modify`,
     * before the first call that reads it.
     */
    corrected: Ground;
    /** The recording as the choice left it: after `MakeChoice`, before the corrections. */
    chosen: Ground;
    /** Per call: the elements it is answerable for, and where it acted. */
    outcomes: CallOutcome[];
    /** Calls naming a transformer this build does not have. Reported, never dropped in silence. */
    unknown: Call[];
    timing: {
        /** Milliseconds spent running the chain. */
        chainMs: number;
        /** How much of that went on residuals, and how much the caches saved. */
        residual: typeof residualStats;
    };
}

interface FitOptions {
    /**
     * Transformers, by name, to keep the document as it stood just before their call ran (see
     * {@link FitResult.before}). Costs a serialization per name the chain holds.
     */
    before?: readonly string[];
}

export class ChainInvalidError extends Error {
    constructor(readonly problems: readonly string[]) {
        super(problems.join('\n'));
        this.name = 'ChainInvalidError';
    }
}

/**
 * Runs a work file's chain over an alignment.
 *
 * @param alignment written through as the chain runs; a caller that also wants the recording as
 * it arrived needs a copy.
 * @param options what to keep of the run besides its result; nothing kept changes what the chain
 * writes.
 * @throws {ChainInvalidError} a call requires a transformer the chain does not run before it.
 */
export function runFit(
    work: WorkFile,
    alignment: Alignment,
    { before: wanted = [] }: FitOptions = {},
): FitResult {
    // [knowledge] Clear first: caches keyed on a fresh document and alignment can only hit falsely.
    clearResidualCache();

    const { transformers, unknown } = buildChain(work.provenance);

    const problems = validate(transformers);
    if (problems.length) throw new ChainInvalidError(problems.map((p) => p.message));

    const mpm = createMpm();
    const before: Partial<Record<string, Mpm>> = {};
    // By rank, since a chain may hold no correction. An unknown name ranks after everything.
    const order = getTransformerOrder();
    const upTo = (last: string) => {
        const bound = order.indexOf(last);
        return (name: string) => {
            const rank = order.indexOf(name);
            return rank !== -1 && rank <= bound;
        };
    };
    const choosing = upTo(LAST_CHOICE);
    const correcting = upTo(LAST_CORRECTION);
    // [knowledge] Keep two copies: `onTheSameClock` moves the events of the copy it is handed, so
    // one copy handed over twice would be moved twice.
    let chosen: Ground | undefined;
    let corrected: Ground | undefined;
    const startedAt = Date.now();
    for (const transformer of transformers) {
        if (wanted.includes(transformer.name) && before[transformer.name] === undefined) {
            // A snapshot shares the document, which no later write changes.
            before[transformer.name] = snapshotOf(mpm);
        }
        if (chosen === undefined && !choosing(transformer.name)) chosen = groundOf(alignment);
        if (corrected === undefined && !correcting(transformer.name)) corrected = groundOf(alignment);
        transformer.run(alignment, mpm);
    }
    chosen ??= groundOf(alignment);
    chosen = onTheSameClock(chosen, alignment.shifted);
    corrected ??= groundOf(alignment);
    corrected = onTheSameClock(corrected, alignment.shifted);
    const chainMs = Date.now() - startedAt;

    // After the run: a `<pedal>` is placed from the finished document. Skipped while the readings
    // still stand side by side, which `deriveResidual` refuses.
    const residual =
        alignment.unchosenNotes() === 0
            ? deriveResidual(alignment, mpm, { without: ['movement'] })
            : undefined;

    const outcomes: CallOutcome[] = placedByPointers(
        transformers.map((transformer) => {
            const range = transformer.range(alignment, residual);
            return {
                id: transformer.id,
                elements: [...transformer.created],
                range: range ? { from: range.from, to: range.to ?? null } : null,
                evidence: transformer.evidence(alignment, residual),
            };
        }),
        transformers,
    );

    return {
        mpm: exportMPM(mpm),
        document: snapshotOf(mpm),
        before,
        ground: {
            notes: alignment.allNotes,
            pedals: alignment.pedals,
            graces: alignment.graces,
            tiedPrincipals: alignment.tiedPrincipals,
            timeSignatures: alignment.timeSignatures,
        },
        corrected,
        chosen,
        outcomes,
        unknown,
        timing: { chainMs, residual: { ...residualStats } },
    };
}
