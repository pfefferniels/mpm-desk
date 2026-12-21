/**
 * The fold at the centre of the editor: a work file in, a performance and its provenance out.
 *
 * One function, called from two places that must not disagree: the worker the editor drives, and
 * `scripts/recordArtefacts.ts`, which checks the result against the shipped reconstruction. Free
 * of React, of the DOM and of the worker protocol, so the thing under test is the thing that runs.
 *
 * {@link FitResult} is plain data. The MPM crosses as espressivo's record, which is plain data
 * itself, so the main thread reads the document the chain wrote without parsing it again, and as
 * the XML the renderer and the saved work file take.
 *
 * It decides nothing. The chain is the reconstruction's, and this runs what it is given in the one
 * order the fitters compose in. A call naming a transformer this build
 * does not have is reported, never skipped silently.
 */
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

/**
 * The recording as the chain left it, flattened enough to cross a worker boundary.
 *
 * `AlignedNote` and `AlignedPedal` are plain records — no methods, no live nodes — so they cross
 * structured clone unchanged. What cannot cross is `Alignment` itself, which is a class; the
 * editor rebuilds one from these on the far side.
 *
 * It is the recording **as the chain left it**, not as it arrived: `MakeChoice` chooses between
 * readings, `Modify` shifts an onset or a velocity by hand, and `InsertTempo` shifts every onset
 * so the first lands on zero. A desk drawing the pristine recording would be drawing something
 * the fit was never measured against.
 *
 * Every field is kept rather than the handful a desk was thought to need: the articulation desk
 * wants `midi.pitch`, the choice desk wants `source`, and a projection that has to be widened
 * every time a desk asks a new question is a projection that should not exist.
 */
export interface Ground {
    notes: AlignedNote[];
    pedals: AlignedPedal[];
    graces: AlignedGrace[];
    /** Not the recording's, but the score the MPM is rendered against needs them; see `Alignment`. */
    tiedPrincipals: ScoreNote[];
    /** Needed to rebuild an `Alignment`; the accentuation and tempo desks read the metre off it. */
    timeSignatures: DatedTimeSignature[];
}

/**
 * The last of the calls that choose between the readings. Everything ranked after it is handed one
 * reading of every note, which the corrections then correct and the fitters read.
 */
const LAST_CHOICE = 'MakeChoice';

/**
 * The last of the calls that edit the recording rather than fit to it. Everything ranked after it
 * reads the recording, and some of what does also writes into it: `InsertDynamicsGradient` sets
 * every note of a rolled chord to the velocity its ramp starts from, `InsertTemporalSpread`
 * collapses the chord's onsets onto one, `InsertTempo` moves every onset to the first.
 */
const LAST_CORRECTION = 'Modify';

/**
 * The copy moved by as much as the chain moved the recording after it was taken, so that an event
 * the chain did not otherwise touch is at the same millisecond in both: `InsertTempo` puts the
 * first onset at zero, and a desk drawing the copy shares its time axis with every other desk.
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
 * The outcomes with each remark said of calls made by hand where those calls are.
 *
 * Such a remark holds no place of its own (`DescribeOptions.pointsTo`): its range runs from the
 * first of them to the last, and its evidence is what they were fitted to. Where none of them
 * names a place, the remark keeps the place it was drawn over, if it was drawn.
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
 *
 * Reported by the run because nothing else can say any of it. A call's elements are the
 * difference the document shows before and after it, and a recorded pedal has no symbolic date
 * until the residual places it. The selection reads all three (`CallSelection`); a save records
 * the first two on the call (`Call.elements`, `Call.range`).
 */
export interface CallOutcome {
    /** The `Call.id` this is reporting for. */
    id: string;
    /** The `xml:id`s of the MPM elements the call is answerable for — written or changed. */
    elements: readonly string[];
    /**
     * The stretch of score the call acted on, in ticks; `null` where it names no place at all.
     *
     * `to` is `null` where the call names a single date rather than a span — a `<tempo>` is
     * placed at a date and reaches to the next one, which is a fact about the map and not about
     * the call.
     */
    range: { from: number; to: number | null } | null;
    /**
     * The `xml:id`s of the aligned notes, or the recorded presses, the call was fitted to or
     * corrected — `Transformer.evidence`. Not recorded on save: it is what a desk marks when the
     * call is selected, and a desk only ever draws a run.
     */
    evidence: readonly string[];
}

export interface FitResult {
    /** The performance the chain wrote, as MPM XML. */
    mpm: string;
    /** The performance the chain wrote, as the document the desks read. */
    document: Mpm;
    /**
     * The performance as it stood just before a call ran, by the name of its
     * transformer — for each name {@link FitOptions.before} asked about and the chain holds a call
     * of. The first such call, where there are several.
     *
     * For the two style desks, which plot what their call was handed rather than what it left:
     * a style call moves what the fitters measured into shared definitions and takes it off the
     * instructions, so the finished document no longer says where any of them was before it was
     * clustered.
     */
    before: Partial<Record<string, Mpm>>;
    /** The recording the chain was fitted to, as the chain left it — every desk's ground. */
    ground: Ground;
    /**
     * The recording as the corrections left it: after `MakeChoice`, `CorrectPedal` and `Modify`,
     * before the first call that reads it.
     *
     * What the corrections desk draws. A correction is a claim about what the roll recorded, so it
     * has to be made on the recording, not on what the fitters left of it — over {@link ground}, a
     * rolled chord shows one velocity, the one `InsertDynamicsGradient` reduced its notes to once
     * it had written their spread into an ornament, and every note of it is corrected from there.
     * A copy, since the chain goes on writing into the alignment after it is taken.
     */
    corrected: Ground;
    /**
     * The recording as the choice left it: after `MakeChoice`, before `CorrectPedal` and `Modify`.
     *
     * What is heard as the roll read it, against the readings on Base Text and against the
     * corrections on theirs. The readings as loaded cannot stand in for it once a choice is made,
     * since a choice takes the velocity of one reading and the timing of another, and
     * {@link corrected} has the corrections in it. A copy, as that is.
     */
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
     * Transformers, by name, to keep the document as it stood just before their call ran — see
     * {@link FitResult.before}.
     *
     * Read off the run rather than made by running the chain again without the call: what the call
     * clustered is the document the calls before it had written, and a second run would only
     * agree with that for as long as nothing downstream wrote back into what it reads. Costs a
     * serialization per name the chain holds, against a fold of seconds.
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
 * Run a work file's chain over an alignment.
 *
 * @param alignment written through as the chain runs — `MakeChoice` and `Modify` edit the
 * observations, and `InsertTempo` shifts every onset to the first — so a caller that also wants
 * the recording as it arrived needs a second one. The editor keeps a pristine copy and clones.
 * @param options what to keep of the run besides its result; nothing by default, and nothing
 * kept changes what the chain writes.
 * @throws {ChainInvalidError} a call requires a transformer the chain does not run before it.
 * That is a statement about the chain rather than about the recording, and running the part of
 * it that happens to be well-ordered would produce a document that looks fitted and is not.
 */
export function runFit(
    work: WorkFile,
    alignment: Alignment,
    { before: wanted = [] }: FitOptions = {},
): FitResult {
    // The caches are module state keyed on a document and an alignment. Both are fresh here, so
    // anything still held is the previous run's and can only be a false hit.
    clearResidualCache();

    const { transformers, unknown } = buildChain(work.provenance);

    const problems = validate(transformers);
    if (problems.length) throw new ChainInvalidError(problems.map((p) => p.message));

    const mpm = createMpm();
    const before: Partial<Record<string, Mpm>> = {};
    // By rank rather than by watching for the last correction to go past: a chain may hold none,
    // and the recording as the corrections left it is then the one the first fitter is handed. A
    // name the registry does not know ranks after everything, as `compareTransformers` has it.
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
    // Two copies even where no correction runs between them: `onTheSameClock` moves the events of
    // the copy it is handed, and one copy handed over twice would be moved twice.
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

    // Read once, after the run. A `<pedal>` has no symbolic date of its own, so placing one is
    // derived from the finished document — which is why the ranges cannot be read as the chain
    // goes. `without: ['movement']` is the probe `InsertPedal` itself fits against.
    //
    // Not read at all where the readings still stand side by side: `deriveResidual` refuses one,
    // and a document waiting for its base text has to keep folding, since choosing one is a call
    // like any other. The only range that wants a residual is a pedal call's, which then reports
    // none; `CorrectPedal` is the one such call that runs before a base text is chosen.
    const residual =
        alignment.unchosenNotes() === 0
            ? deriveResidual(alignment, mpm, { without: ['movement'] })
            : undefined;

    // Every instruction has an `xml:id` by now — the document refuses one without, because an
    // unnamed instruction cannot be attributed to the call that wrote it.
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
