import type { DescriptionClient, DescriptionRun, Step } from '../../fitting/description/client';
import type { ExpertAnswer, ExpertFailure } from './expert';

/** The queue of remarks asked of the expert, kept outside the desk so it outlasts unmount. */

// [knowledge] Ask one remark at a time: each answer is tried on the document as it stands, and two
// at once would each be tried on a document the other is about to change.

export type Failure = ExpertFailure;

/** An answer's trial run where it would displace hand-made calls; "replace" is written from it. */
export interface Trial {
    /** The document as it would stand; the remark's report in it says what it displaces. */
    run: DescriptionRun;
    /** The tried document's `runKey`, and the score it was run against. */
    key: string;
    score: object;
}

/** What is known of one remark's way through the expert. */
export interface Asked {
    turn: 'waiting' | 'asking' | null;
    /** What the expert says it is doing, while it is being read. */
    progress: string | null;
    /** What the expert asked earlier and what the reader answered, oldest first. */
    thread: readonly { question: string; answer: string }[];
    /** What the expert has to know first. */
    question: string | null;
    failure: Failure | null;
    /** An answer that has come and is not written into the document yet. */
    answer: { steps: Step[]; model: string } | null;
    /** The answer's trial while it waits for the reader's word on displacing hand-made calls. */
    displacing: Trial | null;
    /** The reader chose to keep the displaced calls: the answer is written behind them. */
    kept: boolean;
    /** Whether its steps were already sent back once to mend the chain's errors. */
    mended: boolean;
}

const UNASKED: Asked = {
    turn: null,
    progress: null,
    thread: [],
    question: null,
    failure: null,
    answer: null,
    displacing: null,
    kept: false,
    mended: false,
};

/** Clears a pending answer: applied when one is written, dropped or asked for anew. */
const NO_ANSWER = { answer: null, displacing: null, kept: false } as const;

/** Asks the expert about one remark; returns null if the remark is gone or no one can be asked. */
export type Driver = (
    id: string,
    asked: Asked,
    options: { mend?: readonly string[]; signal: AbortSignal; onProgress: (line: string) => void },
) => Promise<ExpertAnswer> | null;

export interface Asking {
    subscribe: (listener: () => void) => () => void;
    /** Every remark something is known of. A new map whenever anything changed. */
    read: () => ReadonlyMap<string, Asked>;
    /** Queues a remark to be asked afresh, dropping any pending answer. */
    enqueue: (id: string) => void;
    /** Removes a remark from the queue, or aborts its asking. */
    stop: (id: string) => void;
    /** Adds the reader's answer to the thread and queues the remark again. */
    reply: (id: string, answer: string) => void;
    /** Records that the answer would displace hand-made calls; the queue goes on meanwhile. */
    tried: (id: string, trial: Trial) => void;
    /** Clears a stale trial, so the answer is tried again on the current document. */
    retry: (id: string) => void;
    /** Records the reader's choice to keep the displaced calls and write the answer behind them. */
    keep: (id: string) => void;
    /** Marks the answer written; non-empty `errors` queue the remark once for mending. */
    written: (id: string, errors: readonly string[]) => void;
    /** Drops an answer that could not be tried, recording a failure. */
    dropped: (id: string) => void;
    /** Discards all state of a removed or reworded remark, aborting its asking. */
    forget: (id: string) => void;
    /** Sets how to ask, or null while no desk is open; the queue waits for a driver. */
    drive: (driver: Driver | null) => void;
    /** Asks the next remark; call once the document holds what was last written. */
    resume: () => void;
    busy: () => boolean;
}

/** The reason a thrown `ExpertError` gives; 'failed' for anything else. */
const reasonOf = (thrown: unknown): ExpertFailure => {
    // [knowledge] Duck-typed rather than `instanceof`, so this store does not load the expert.
    const reason = (thrown as { reason?: unknown } | null)?.reason;
    const known: readonly ExpertFailure[] = ['key', 'busy', 'declined', 'unreadable', 'stopped', 'failed'];
    return known.includes(reason as ExpertFailure) ? (reason as ExpertFailure) : 'failed';
};

/** Creates the queue; `idle` is called whenever an asking ends and none has begun. */
const createAsking = (idle: () => void): Asking => {
    let entries: ReadonlyMap<string, Asked> = new Map();
    const listeners = new Set<() => void>();
    let line: { id: string; mend?: readonly string[] }[] = [];
    let working: { id: string; abort: AbortController } | null = null;
    let driver: Driver | null = null;

    const of = (id: string): Asked => entries.get(id) ?? UNASKED;
    const set = (id: string, change: Partial<Asked> | null) => {
        const next = new Map(entries);
        if (change === null) next.delete(id);
        else next.set(id, { ...of(id), ...change });
        entries = next;
        for (const listener of [...listeners]) listener();
    };

    /** Whether an answer is being tried or written, which the next asking waits for. */
    const unwritten = () => [...entries.values()].some((entry) => entry.answer !== null && entry.displacing === null);

    const pump = () => {
        if (working || !driver || unwritten()) return;
        const next = line.shift();
        if (!next) return;
        const { id, mend } = next;
        const abort = new AbortController();
        // `question` stays set until an answer comes.
        const before = of(id);
        set(id, { turn: 'asking', progress: null, failure: null });
        const asking = driver(id, before, {
            ...(mend && { mend }),
            signal: abort.signal,
            onProgress: (progress) => {
                if (working?.abort === abort) set(id, { progress });
            },
        });
        if (!asking) {
            set(id, { turn: null });
            pump();
            return;
        }
        working = { id, abort };
        const ended = (change: Partial<Asked>) => {
            // A remark forgotten meanwhile gets no entry back.
            const mine = working?.abort === abort;
            if (mine) working = null;
            if (mine && entries.has(id)) set(id, { turn: null, progress: null, ...change });
            pump();
            if (!working) idle();
        };
        asking.then(
            (answer) =>
                ended(
                    answer.question !== null && answer.question.trim() !== ''
                        ? { question: answer.question }
                        : { question: null, ...NO_ANSWER, answer: { steps: answer.steps, model: answer.model }, mended: mend !== undefined },
                ),
            (thrown: unknown) => ended({ failure: abort.signal.aborted ? 'stopped' : reasonOf(thrown) }),
        );
    };

    const unqueue = (id: string) => {
        line = line.filter((waiting) => waiting.id !== id);
    };

    return {
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        read: () => entries,
        enqueue: (id) => {
            if (working?.id === id || line.some((waiting) => waiting.id === id)) return;
            line.push({ id });
            set(id, { turn: 'waiting', failure: null, mended: false, ...NO_ANSWER });
            pump();
        },
        stop: (id) => {
            if (working?.id === id) {
                working.abort.abort();
                return;
            }
            if (!line.some((waiting) => waiting.id === id)) return;
            unqueue(id);
            set(id, { turn: null, failure: 'stopped' });
        },
        reply: (id, answer) => {
            const { question, thread } = of(id);
            if (question === null) return;
            set(id, { thread: [...thread, { question, answer }], question: null });
            unqueue(id);
            line.push({ id });
            set(id, { turn: 'waiting', failure: null });
            pump();
        },
        tried: (id, trial) => {
            const { answer, kept } = of(id);
            if (answer === null || kept) return;
            set(id, { displacing: trial });
            pump();
        },
        retry: (id) => {
            if (of(id).displacing !== null) set(id, { displacing: null });
        },
        keep: (id) => {
            if (of(id).displacing !== null) set(id, { displacing: null, kept: true });
        },
        written: (id, errors) => {
            const { answer, mended } = of(id);
            if (answer === null) return;
            set(id, NO_ANSWER);
            if (errors.length === 0 || mended) return;
            // Marked now, so a mended answer that never comes is not asked for twice.
            unqueue(id);
            line.push({ id, mend: errors });
            set(id, { turn: 'waiting', mended: true });
        },
        dropped: (id) => {
            if (of(id).answer === null) return;
            set(id, { ...NO_ANSWER, failure: 'failed' });
            pump();
        },
        forget: (id) => {
            unqueue(id);
            const mine = working?.id === id ? working : null;
            if (entries.has(id)) set(id, null);
            mine?.abort.abort();
        },
        drive: (next) => {
            driver = next;
            pump();
        },
        resume: pump,
        busy: () => working !== null,
    };
};

/**
 * The describe state that outlasts the desk: the expert queue and the description client. The
 * client is disposed once the desk has closed and nothing is being asked, whichever is later.
 */
export interface DescribeSession {
    asking: Asking;
    /** The client, started on first use. */
    client: DescriptionClient;
    /** Call when the desk opens or closes. */
    open: () => void;
    close: () => void;
    /**
     * Document states a run's result has been written over. Undo restores such a state as the
     * same array, which is then not written over again, so undo can reach past it.
     */
    written: WeakSet<readonly unknown[]>;
}

export const createSession = (createClient: () => DescriptionClient): DescribeSession => {
    let client: DescriptionClient | null = null;
    let desks = 0;
    const rest = () => {
        if (desks > 0 || asking.busy()) return;
        client?.dispose();
        client = null;
    };
    const asking = createAsking(rest);
    const held = () => (client ??= createClient());
    return {
        asking,
        written: new WeakSet(),
        // A proxy, so a disposed client restarts on the next call; its `dispose` does nothing.
        client: {
            describe: (...request) => held().describe(...request),
            bringOut: (...request) => held().bringOut(...request),
            dispose: () => undefined,
        },
        open: () => {
            desks += 1;
        },
        close: () => {
            desks = Math.max(0, desks - 1);
            rest();
        },
    };
};
