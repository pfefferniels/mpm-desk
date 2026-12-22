import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { DescriptionRun } from '../../fitting/description/client';
import type { AlignmentData } from '../../fitting/fit.worker';
import { PULSES_PER_QUARTER } from '../../fitting/ppq';
import type { DescribedPlace, WrittenAt } from '../../fitting/transformers/description/Describe';
import { useEditable } from '../../hooks/Editing';
import { useScoreDocument } from '../../hooks/ScoreDocument';
import { useLatest } from '../../hooks/useLatest';
import { useWorkDocument } from '../../hooks/WorkDocument';
import type { Call } from '../../model/Work';
import { barsOf } from './adapter';
import type { Asked, Driver } from './asking';
import {
    answered,
    byHand,
    displacedBy,
    edited,
    made,
    migrated,
    remarkCall,
    remarksOf,
    removed,
    replaced,
    resolved,
    reworded,
    saidOf,
    type Remark,
} from './document';
import type { RemarkInWords } from './expert';
import { drawnAt, groundOf, WHOLE_PIECE, type Reach } from './place';
import type { DescribeServices } from './services';
import { useDescription, type Tried } from './useDescription';

const NO_REMARKS: readonly Remark[] = [];

/** The chain's errors for the remark's steps that did not run, phrased for the expert. */
const errorsOf = (run: DescriptionRun, remark: Remark): string[] =>
    (run.remarks.find((report) => report.id === remark.id)?.steps ?? []).flatMap((step, index) =>
        step.error === undefined ? [] : [`step ${String(index + 1)} (${remark.steps[index]?.name ?? '?'}): ${step.error}`],
    );

/** A remark as the expert is told it, at the place it is drawn. */
const inWords = ({ id, text, about, steps }: Remark, places: ReadonlyMap<string, DescribedPlace>): RemarkInWords => ({
    id,
    text,
    about: places.get(id) ?? about ?? WHOLE_PIECE,
    steps,
});

/** The document's remarks, their run, and the operations on them. */
export interface Remarks {
    alignment: AlignmentData | null;
    /** The document as it was last run; null until its first run is in. */
    run: DescriptionRun | null;
    ran: readonly Call[];
    bare: DescriptionRun | null;
    stale: boolean;
    problem: string | null;
    remarks: readonly Remark[];
    /** Each remark's place by id; for one said of hand-made calls, where they act (`drawnAt`). */
    places: ReadonlyMap<string, DescribedPlace>;
    asked: ReadonlyMap<string, Asked>;
    /** Whether there is a key, and so an expert to ask. */
    canAsk: boolean;
    /** Records a remark and asks the expert about it; `at` places a whole-piece remark. */
    make: (text: string, about: DescribedPlace, at?: WrittenAt | null) => void;
    /** Records a remark on hand-made calls, taking them from any other remark; not asked. */
    sayOf: (text: string, ids: readonly string[]) => void;
    /** Changes a remark's words, clearing what it became; asks again unless it points to calls. */
    reword: (id: string, text: string) => void;
    /** Take a remark out, with everything it became. */
    remove: (id: string) => void;
    ask: (id: string) => void;
    stop: (id: string) => void;
    /** Answer what the expert asked about a remark. */
    reply: (id: string, answer: string) => void;
    /** Writes an answer in place of the hand-made calls it would displace, as one edit. */
    replace: (id: string) => void;
    /** Keeps those calls and writes the answer behind them instead. */
    keep: (id: string) => void;
}

/**
 * The describe desk's view of the document: its remarks, their run, and the expert queue. When
 * not editable, nothing is written or asked.
 */
export const useRemarks = (services: DescribeServices, expertKey: string | null): Remarks => {
    const editable = useEditable();
    const { calls, replaceCalls, metadata } = useWorkDocument();
    const { pristine } = useScoreDocument();
    const { session } = services;
    const { asking, client } = session;

    useEffect(() => {
        session.open();
        return () => session.close();
    }, [session]);

    const alignment = useMemo<AlignmentData | null>(
        () =>
            pristine && {
                allNotes: pristine.allNotes,
                pedals: pristine.pedals,
                graces: pristine.graces,
                tiedPrincipals: pristine.tiedPrincipals,
                timeSignatures: pristine.timeSignatures,
            },
        [pristine],
    );

    const expert = useMemo(() => (expertKey === null ? null : services.createExpert(expertKey)), [expertKey, services]);
    const asked = useSyncExternalStore(asking.subscribe, asking.read);

    /** Writes a run's result as one edit, with any answers kept behind hand-made calls. */
    const write = (document: readonly Call[], run: DescriptionRun) => {
        if (!editable) return;
        const answers = [...asking.read()].flatMap(([id, entry]) => (entry.answer && entry.kept ? [id] : []));
        // A state restored by undo is left as it is.
        if (answers.length === 0 && session.written.has(calls)) return;
        session.written.add(calls);
        const edit = resolved(document, run);
        replaceCalls(edit.remove, edit.add);
        const told = remarksOf(document);
        for (const id of answers) {
            const remark = told.find((each) => each.id === id);
            asking.written(id, remark ? errorsOf(run, remark) : []);
        }
    };

    /** Writes an answer from its trial run as one edit; returns the document as it now stands. */
    const put = (document: readonly Call[], { id, answer, run }: Pick<Tried, 'id' | 'answer' | 'run'>): Call[] => {
        const edit = replaced(document, id, answer, run);
        session.written.add(calls);
        replaceCalls(edit.remove, edit.add);
        const remark = remarksOf(answered(document, id, answer)).find((each) => each.id === id);
        asking.written(id, remark ? errorsOf(run, remark) : []);
        return edited(document, edit);
    };

    /** Writes a tried answer, or asks the reader first if it displaces hand-made calls. */
    const tried = (document: readonly Call[], trial: Tried): Call[] | null => {
        const entry = asking.read().get(trial.id);
        // Asked anew, or gone, while it was tried.
        if (!editable || entry?.answer !== trial.answer || entry.kept) return null;
        if (displacedBy(trial.run, trial.id).length === 0) return put(document, trial);
        // The loaded score stands for the alignment: it is the same object when the desk reopens.
        if (pristine) asking.tried(trial.id, { run: trial.run, key: trial.key, score: pristine });
        return null;
    };
    const description = useDescription({
        alignment,
        calls,
        asked,
        client,
        onRun: write,
        onTried: tried,
        onUntried: (id, answer) => {
            if (asking.read().get(id)?.answer === answer) asking.dropped(id);
        },
    });
    const { run } = description;

    const remarks = useMemo(() => (alignment ? remarksOf(description.made) : NO_REMARKS), [alignment, description.made]);
    const ground = useMemo(() => groundOf(alignment?.allNotes ?? []), [alignment]);
    const reaches = useMemo(() => new Map<string, Reach>(Object.entries(run?.reaches ?? {})), [run]);
    const places = useMemo(
        () => new Map(remarks.map((remark) => [remark.id, drawnAt(remark, reaches, ground)])),
        [remarks, reaches, ground],
    );

    const latest = useLatest({ made: description.made, run, alignment, expert, title: metadata.title, places });

    const hasRun = run !== null;
    useEffect(() => {
        if (!editable || !hasRun) return;
        const driver: Driver = (id, entry, { mend, signal, onProgress }) => {
            const now = latest.current;
            const all = remarksOf(now.made);
            const remark = all.find((each) => each.id === id);
            if (!remark || !now.run || !now.alignment || !now.expert) return null;
            const { alignment: recording, made: document } = now;
            return now.expert.ask(
                {
                    remark: inWords(remark, now.places),
                    thread: entry.thread,
                    ...(mend && { mend }),
                    others: all.filter((each) => each.id !== id).map((each) => inWords(each, now.places)),
                    byHand: byHand(document),
                    run: now.run,
                    piece: { title: now.title, ppq: PULSES_PER_QUARTER, bars: barsOf(now.run.roll) },
                    tryOut: (steps) => client.describe(recording, document, { trial: { remark: id, steps: [...steps] } }),
                },
                { signal, onProgress },
            );
        };
        asking.drive(driver);
        return () => asking.drive(null);
    }, [asking, client, editable, hasRun, latest]);

    // Remarks to ask once the document holds them, since the expert is shown the document.
    const toAsk = useRef(new Set<string>());
    useEffect(() => {
        for (const id of [...toAsk.current]) {
            if (!remarks.some((remark) => remark.id === id)) continue;
            toAsk.current.delete(id);
            asking.enqueue(id);
        }
    }, [remarks, asking]);

    // Ask the next remark once the document holds the last answer.
    useEffect(() => {
        asking.resume();
    }, [asking, description.made]);

    // A waiting answer's trial is retried when the document or score has changed since.
    useEffect(() => {
        for (const [id, { displacing }] of asked) {
            if (displacing !== null && (displacing.key !== description.key || displacing.score !== pristine)) asking.retry(id);
        }
    }, [asked, asking, description.key, pristine]);

    useEffect(() => {
        if (!alignment) return;
        for (const id of asked.keys()) if (!remarks.some((remark) => remark.id === id)) asking.forget(id);
    }, [asked, remarks, asking, alignment]);

    const canAsk = expert !== null;
    return {
        alignment,
        run,
        ran: description.ran,
        bare: description.bare,
        stale: description.stale,
        problem: description.problem,
        remarks,
        places,
        asked,
        canAsk,
        make: (text, about, at) => {
            const id = services.newId();
            const edit = made(migrated(calls), remarkCall(id, text, about, services.now(), at));
            replaceCalls(edit.remove, edit.add);
            if (canAsk) toAsk.current.add(id);
        },
        sayOf: (text, ids) => {
            const edit = saidOf(migrated(calls), remarkCall(services.newId(), text, null, services.now()), ids);
            replaceCalls(edit.remove, edit.add);
        },
        reword: (id, text) => {
            const edit = reworded(migrated(calls), id, { text, date: services.now() });
            // A remark on hand-made calls is not the expert's to turn into calls: not asked anew.
            const pointing = remarks.find((remark) => remark.id === id)?.pointsTo.length ?? 0;
            asking.forget(id);
            replaceCalls(edit.remove, edit.add);
            if (canAsk && pointing === 0) toAsk.current.add(id);
        },
        remove: (id) => {
            const edit = removed(migrated(calls), id);
            asking.forget(id);
            replaceCalls(edit.remove, edit.add);
        },
        ask: (id) => asking.enqueue(id),
        stop: (id) => asking.stop(id),
        reply: (id, answer) => asking.reply(id, answer),
        replace: (id) => {
            const entry = asking.read().get(id);
            const trial = entry?.displacing;
            // Only from a trial of the current document, so what was approved is what is done.
            if (!entry?.answer || !trial || trial.key !== description.key || trial.score !== pristine) return;
            description.adopt(trial.run, put(description.made, { id, answer: entry.answer, run: trial.run }));
        },
        keep: (id) => asking.keep(id),
    };
};
