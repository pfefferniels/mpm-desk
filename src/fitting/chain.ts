/** Turning a saved chain back into one that runs. */
// [knowledge] The only module that knows both the work file and the transformers. Keep it out of
// `Work.ts`, so a file can be read without the registry.
import { compareTransformers, validate } from './transformers/Order';
import { createTransformer } from './transformers/TransformerRegistry';
import { InsertMetadata } from './transformers/metadata/InsertMetadata';
import { RoundNumbers } from './transformers/rounding/RoundNumbers';
import { TranslatePhysicalTimeToTicks } from './transformers/tempo/TranslatePhysicalTimeToTicks';
import type { Transformer, TransformationOptions } from './transformers/Transformer';
import type { Call } from '../model/Work';

/** The calls a run makes for itself rather than because a file asked for them. */
// [knowledge] Inject these unconditionally: even a chain of only `InsertTemporalSpread` needs
// ticks, since ornaments share `<ornamentDef>`s by frame value and only tick frames coalesce.
const INJECTED = new Set(['TranslatePhysicalTimeToTicks', 'RoundNumbers']);

/**
 * Calls the chain does not run, because what they decided is already in the document it runs over.
 */
// [knowledge] Keep `AlignSource` out of the registry: re-running it on load would let a later
// model change a reconstruction nobody touched.
const APPLIED_TO_THE_SCORE = new Set(['AlignSource']);

/** Whether the chain leaves this call to the document rather than running it. */
export const isDocumentCall = (name: string): boolean => APPLIED_TO_THE_SCORE.has(name);

/** Whether `name` names a call the run makes for itself. */
export const isInjectedCall = (name: string): boolean => INJECTED.has(name);

interface BuiltChain {
    /** The chain as it will run: metadata substituted, in reduction order. */
    transformers: Transformer[];
    /**
     * The calls naming a transformer this build does not have, by `Call.id`.
     *
     * Reported rather than thrown: the chain runs without them.
     */
    unknown: Call[];
}

/**
 * Builds the chain a work file's provenance describes, in reduction order.
 *
 * The metadata call is rebuilt from the saved one's title and author, the {@link INJECTED} calls
 * are added (a saved one is dropped, not run twice), and {@link APPLIED_TO_THE_SCORE} calls are
 * skipped.
 */
export function buildChain(provenance: readonly Call[]): BuiltChain {
    const transformers: Transformer[] = [];
    const unknown: Call[] = [];

    for (const call of provenance) {
        if (isDocumentCall(call.name)) continue;

        const transformer = createTransformer(call.name);
        if (!transformer) {
            unknown.push(call);
            continue;
        }
        transformer.id = call.id;
        transformer.options = call.options as TransformationOptions;
        transformers.push(transformer);
    }

    const metadata = transformers.find((t): t is InsertMetadata => t.name === 'InsertMetadata');
    const title = metadata?.options.comments?.[0]?.text ?? '';
    const author = metadata?.options.authors?.[0]?.text ?? '';

    const chain = [
        new InsertMetadata({
            authors: author ? [{ number: 0, text: author }] : [],
            comments: title ? [{ text: title }] : [],
        }),
        new TranslatePhysicalTimeToTicks({ translatePhysicalModifiers: true }),
        new RoundNumbers(),
        ...transformers.filter((t) => t.name !== 'InsertMetadata' && !isInjectedCall(t.name)),
    ].sort(compareTransformers);

    return { transformers: chain, unknown };
}

/**
 * Everything wrong with a chain that can be known without a document: a name this build does
 * not have, and a call whose `requires` nothing before it satisfies.
 */
export const validateChain = (chain: readonly Transformer[]) => validate([...chain]);
