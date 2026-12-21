import { useEffect, useMemo, useRef, useState } from 'react';
import type { DescriptionClient, DescriptionRun } from '../../fitting/description/client';
import type { AlignmentData } from '../../fitting/fit.worker';
import { useLatest } from '../../hooks/useLatest';
import type { Call } from '../../model/Work';
import type { Asked } from './asking';
import { answered, migrated, runKey } from './document';

/** The hand-made recording edits: all a document with nothing described keeps. */
const GROUND = new Set(['ProcessVoices', 'MakeChoice', 'CorrectPedal', 'Modify']);

/** A step-less trial of a remark no document holds, which the client runs by itself. */
const NOTHING_SAID = { remark: 'describe-desk:nothing-described', steps: [] };

const NOTHING_RAN: readonly Call[] = [];

interface Ran {
    run: DescriptionRun;
    key: string;
    alignment: AlignmentData;
    /** The document the run was made of. */
    of: readonly Call[];
}

interface DescriptionOptions {
    /** The alignment as loaded; null until a score is open. */
    alignment: AlignmentData | null;
    calls: readonly Call[];
    /** The expert queue's state; its answers are run before they are written. */
    asked: ReadonlyMap<string, Asked>;
    client: DescriptionClient;
    /** Writes what a run of `made` came to; called again while the same run still answers. */
    onRun: (made: readonly Call[], run: DescriptionRun) => void;
    /** Handles an answer tried on `made`; returns the document if it was written, else null. */
    onTried: (made: readonly Call[], tried: Tried) => readonly Call[] | null;
    /** An answer could not be tried at all. */
    onUntried: (id: string, answer: Answer) => void;
}

type Answer = NonNullable<Asked['answer']>;

/** An answer tried on the document. */
export interface Tried {
    id: string;
    answer: Answer;
    run: DescriptionRun;
    /** The `runKey` of the document it was tried on. */
    key: string;
}

interface Description {
    /** The last run that came in; null until the first has. */
    run: DescriptionRun | null;
    /** The document `run` was made of, whose hand-made calls are still the document's. */
    ran: readonly Call[];
    /** The same document with nothing described: what the match is measured against. */
    bare: DescriptionRun | null;
    /** The document as `run` was made of it or the next will be: remarks read, answers in place. */
    made: readonly Call[];
    /** What a run of `made` is a function of, as one string; see `runKey`. */
    key: string;
    /** A run is under way, and `run` is of a document since changed. */
    stale: boolean;
    /** Why the document as it stands could not be run. */
    problem: string | null;
    /** Takes a trial's run as the run of `of`, about to be written, so it is not run again. */
    adopt: (run: DescriptionRun, of: readonly Call[]) => void;
}

/**
 * Runs the document whenever its calls or the alignment change, and tries each new answer on
 * trial (`onTried`) before it is written. While `runKey` is unchanged, `onRun` gets the same run.
 */
export const useDescription = ({ alignment, calls, asked, client, onRun, onTried, onUntried }: DescriptionOptions): Description => {
    const [ran, setRan] = useState<Ran | null>(null);
    const [bare, setBare] = useState<Omit<Ran, 'of'> | null>(null);
    const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);

    const made = useMemo(() => {
        let next = migrated(calls);
        asked.forEach(({ answer, kept }, id) => {
            if (answer && kept) next = answered(next, id, answer);
        });
        return next;
    }, [calls, asked]);
    // [knowledge] Owned calls stay out of the key: writing a run's result must not start a new run.
    const key = useMemo(() => runKey(made), [made]);
    /**
     * The remarks whose kept answer awaits writing; a dependency of the run, since an answer equal
     * to what its remark holds leaves `key` unchanged but must still be written.
     */
    const awaited = useMemo(
        () =>
            [...asked]
                .flatMap(([id, { answer, kept }]) => (answer && kept ? [id] : []))
                .sort()
                .join(' '),
        [asked],
    );
    /** The next answer to try: one not kept and not yet tried on the current document. */
    const untried = useMemo(() => [...asked].find(([, entry]) => entry.answer !== null && !entry.kept && entry.displacing === null), [asked]);
    const tryId = untried?.[0] ?? null;
    const tryAnswer = untried?.[1].answer ?? null;

    const madeRef = useLatest(made);
    const onRunRef = useLatest(onRun);
    const onTriedRef = useLatest(onTried);
    const onUntriedRef = useLatest(onUntried);
    /** The last run, read by the effect without depending on it. */
    const last = useRef<Ran | null>(null);

    const adopt = (run: DescriptionRun, of: readonly Call[]) => {
        if (!alignment) return;
        last.current = { run, key: runKey(of), alignment, of };
        setRan(last.current);
        setFailed(null);
    };
    const adoptRef = useLatest(adopt);

    useEffect(() => {
        if (!alignment) return;
        const known = last.current;
        if (known && known.key === key && known.alignment === alignment) {
            onRunRef.current(madeRef.current, known.run);
            return;
        }
        let overtaken = false;
        const of = madeRef.current;
        client.describe(alignment, of).then(
            (run) => {
                if (overtaken) return;
                last.current = { run, key, alignment, of };
                setRan(last.current);
                setFailed(null);
                onRunRef.current(madeRef.current, run);
            },
            (thrown: unknown) => {
                if (overtaken) return;
                setFailed({ key, message: thrown instanceof Error ? thrown.message : String(thrown) });
            },
        );
        return () => {
            overtaken = true;
        };
        // `made` and `onRun` through refs: what a run depends on of them is in `key`.
    }, [alignment, key, awaited, client, madeRef, onRunRef]);

    // One answer at a time; the answer's identity stands for its content in the deps.
    useEffect(() => {
        if (!alignment || tryId === null || tryAnswer === null) return;
        let overtaken = false;
        client.describe(alignment, madeRef.current, { trial: { remark: tryId, steps: tryAnswer.steps } }).then(
            (run) => {
                if (overtaken) return;
                const written = onTriedRef.current(madeRef.current, { id: tryId, answer: tryAnswer, run, key });
                if (written) adoptRef.current(run, written);
            },
            () => {
                if (!overtaken) onUntriedRef.current(tryId, tryAnswer);
            },
        );
        return () => {
            overtaken = true;
        };
        // `made` through a ref: what a trial depends on of it is in `key`.
    }, [alignment, key, tryId, tryAnswer, client, madeRef, onTriedRef, onUntriedRef, adoptRef]);

    // [knowledge] The bare run is asked as a trial, which the client runs alone; a plain request
    // beside the main run would be answered with that run.
    const ground = useMemo(() => calls.filter((call) => GROUND.has(call.name)), [calls]);
    const groundKey = useMemo(() => runKey(ground), [ground]);
    const groundRef = useLatest(ground);
    useEffect(() => {
        if (!alignment) return;
        let overtaken = false;
        client.describe(alignment, groundRef.current, { trial: NOTHING_SAID }).then(
            (run) => {
                if (!overtaken) setBare({ run, key: groundKey, alignment });
            },
            () => {
                // The main run reports the same failure.
            },
        );
        return () => {
            overtaken = true;
        };
    }, [alignment, groundKey, client, groundRef]);

    const current = ran !== null && ran.alignment === alignment;
    return {
        run: current ? ran.run : null,
        ran: current ? ran.of : NOTHING_RAN,
        bare: bare !== null && bare.alignment === alignment && bare.key === groundKey ? bare.run : null,
        made,
        key,
        stale: !current || ran.key !== key,
        problem: failed !== null && failed.key === key ? failed.message : null,
        adopt,
    };
};
