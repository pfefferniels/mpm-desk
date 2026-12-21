import { useEffect, useMemo, useRef, useState } from 'react';
import { Alignment } from '../fitting/alignment';
import type { Mpm } from '../fitting/instructions/index';
import type { InstructionType } from '../fitting/instructions/index';
import { deriveResidual, type Residual } from '../fitting/residual';
import type { FitResult, Ground } from '../fitting/fit';
import { isDocumentCall } from '../fitting/chain';
import type { FitReply, FitRequest } from '../fitting/fit.worker';
import type { WorkFile } from '../model/Work';
import { useLatest } from './useLatest';

/**
 * The chain's last finished fit for the editor, rebuilt into what the desks draw against.
 *
 * A reply to an overtaken request is dropped, and the last finished fit stays while a newer one
 * runs (`pending`). The residual holds the open desk's own dimension out (`holdOut`).
 */
interface EditorFit {
    result: FitResult | null;
    /** The performance the chain wrote, parsed once. */
    mpm: Mpm | null;
    /** The performance as the open desk's own call found it, where it plots that; see `input`. */
    found: Mpm | null;
    /** The recording as the chain left it, rebuilt as an `Alignment`. */
    alignment: Alignment | null;
    /** The recording as the corrections left it; see `FitResult.corrected`. */
    corrected: Alignment | null;
    /** The recording as the choice left it; see `FitResult.chosen`. */
    chosen: Alignment | null;
    /** What the MPM does not explain, with the open desk's own dimension held out. */
    residual: Residual | null;
    /** A newer fit is running; what is on screen is the one before it. */
    pending: boolean;
    problems: readonly string[] | null;
    error: string | null;
}

interface UseEditorFitParams {
    work: WorkFile;
    /** The alignment as loaded, never run over. Null until an MEI is open. */
    pristine: Alignment | null;
    holdOut: readonly InstructionType[] | undefined;
    /** The transformers whose input any desk plots, kept on every fit: `PLOTTED_INPUTS`. */
    keep: readonly string[];
    /** The one of them the open desk plots, if it plots one. */
    input: string | undefined;
}

export const useEditorFit = ({
    work,
    pristine,
    holdOut,
    keep,
    input,
}: UseEditorFitParams): EditorFit => {
    const [result, setResult] = useState<FitResult | null>(null);
    const [pending, setPending] = useState(false);
    const [ready, setReady] = useState(false);
    const [problems, setProblems] = useState<readonly string[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    const workerRef = useRef<Worker | null>(null);
    const nextRequestId = useRef(0);
    const awaiting = useRef(-1);

    useEffect(() => {
        if (!pristine) return;

        const worker = new Worker(new URL('../fitting/fit.worker.ts', import.meta.url), {
            type: 'module',
        });
        workerRef.current = worker;

        worker.onmessage = (event: MessageEvent<FitReply>) => {
            const reply = event.data;
            if (reply.type === 'loaded') {
                setReady(true);
                return;
            }
            if (reply.requestId !== awaiting.current) return;

            setPending(false);
            if (reply.type === 'fitted') {
                setResult(reply.result);
                setProblems(null);
                setError(null);
            } else if (reply.type === 'chain-invalid') {
                setProblems(reply.problems);
            } else {
                setError(reply.message);
            }
        };

        worker.postMessage({
            type: 'load',
            requestId: nextRequestId.current++,
            alignment: {
                allNotes: pristine.allNotes,
                pedals: pristine.pedals,
                graces: pristine.graces,
                tiedPrincipals: pristine.tiedPrincipals,
                timeSignatures: pristine.timeSignatures,
            },
        } satisfies FitRequest);

        return () => {
            worker.terminate();
            workerRef.current = null;
            // A fresh worker holds no alignment to fit against yet.
            setReady(false);
        };
    }, [pristine]);

    /**
     * The part of the document the chain is a function of: the calls it runs.
     *
     * Leaves out `secondary`, and the document calls, whose decisions reach the fit through the
     * MEI as a new `pristine`.
     */
    const chainKey = useMemo(
        () => JSON.stringify(work.provenance.filter((call) => !isDocumentCall(call.name))),
        [work.provenance],
    );

    const workRef = useLatest(work);

    useEffect(() => {
        const worker = workerRef.current;
        if (!worker || !ready) return;
        const requestId = nextRequestId.current++;
        awaiting.current = requestId;
        setPending(true);
        worker.postMessage({
            type: 'fit',
            requestId,
            work: workRef.current,
            before: keep,
        } satisfies FitRequest);
    }, [chainKey, ready, workRef, keep]);

    const mpm = result?.document ?? null;

    // Only for an open desk that plots its call's input.
    const found = (input === undefined ? undefined : result?.before[input]) ?? null;

    const alignment = useMemo(() => (result ? alignmentOf(result.ground) : null), [result]);
    const corrected = useMemo(() => (result ? alignmentOf(result.corrected) : null), [result]);
    const chosen = useMemo(() => (result ? alignmentOf(result.chosen) : null), [result]);

    /** The hold-out, with an identity that changes only with its content. */
    // [knowledge] Rebuilt from the key, not via an `exhaustive-deps` disable: a disabled React
    // lint rule opts the whole file out of the React Compiler.
    const holdOutKey = holdOut?.join(',') ?? '';
    const without = useMemo(
        () => (holdOutKey ? (holdOutKey.split(',') as InstructionType[]) : undefined),
        [holdOutKey],
    );

    const residual = useMemo(() => {
        if (!alignment || !mpm) return null;
        // None while the readings stand side by side; desks that need it are disabled until then.
        if (alignment.unchosenNotes() > 0) return null;
        return deriveResidual(alignment, mpm, without ? { without } : {});
    }, [alignment, mpm, without]);

    return { result, mpm, found, alignment, corrected, chosen, residual, pending, problems, error };
};

const alignmentOf = (ground: Ground): Alignment => {
    const rebuilt = new Alignment(ground.notes, ground.timeSignatures);
    rebuilt.pedals = ground.pedals;
    rebuilt.graces = ground.graces;
    rebuilt.tiedPrincipals = ground.tiedPrincipals;
    return rebuilt;
};
