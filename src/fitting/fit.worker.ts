/**
 * The fit, off the main thread.
 *
 * `load` keeps the alignment; each `fit` runs over a fresh deep clone of it, so a result depends
 * on the chain alone. Every reply echoes its request's id, so the caller can drop stale replies.
 */
import type { WorkFile } from '../model/Work';
import { runFit, ChainInvalidError, type FitResult } from './fit';
import { Alignment } from './alignment';
import { messageOf } from '../utils/messageOf';

/** The alignment, flattened. */
// [knowledge] Build the alignment on the main thread: `asMSM` needs the platform `DOMParser`,
// which a worker lacks.
export interface AlignmentData {
    allNotes: Alignment['allNotes'];
    pedals: Alignment['pedals'];
    graces: Alignment['graces'];
    tiedPrincipals: Alignment['tiedPrincipals'];
    timeSignatures: Alignment['timeSignatures'];
}

export interface LoadMessage {
    type: 'load';
    requestId: number;
    alignment: AlignmentData;
}

export interface FitMessage {
    type: 'fit';
    requestId: number;
    work: WorkFile;
    /** Whose input to keep as well as the result, see `FitOptions.before`. */
    before?: readonly string[];
}

export type FitRequest = LoadMessage | FitMessage;

export type FitReply =
    | { type: 'loaded'; requestId: number; notes: number; pedals: number }
    | { type: 'fitted'; requestId: number; result: FitResult }
    | { type: 'chain-invalid'; requestId: number; problems: readonly string[] }
    | { type: 'error'; requestId: number; message: string };

/** The alignment as it arrived, never run over: each fit runs over a clone. */
let pristine: Alignment | null = null;

const post = (reply: FitReply) => {
    self.postMessage(reply);
};

self.onmessage = (event: MessageEvent<FitRequest>) => {
    const message = event.data;
    try {
        if (message.type === 'load') {
            pristine = new Alignment(message.alignment.allNotes, message.alignment.timeSignatures);
            pristine.pedals = message.alignment.pedals;
            pristine.graces = message.alignment.graces;
            pristine.tiedPrincipals = message.alignment.tiedPrincipals;
            post({
                type: 'loaded',
                requestId: message.requestId,
                notes: pristine.allNotes.length,
                pedals: pristine.pedals.length,
            });
            return;
        }

        if (message.type === 'fit') {
            if (!pristine) throw new Error('fit requested before the alignment was loaded');
            const result = runFit(message.work, pristine.deepClone(), { before: message.before });
            post({ type: 'fitted', requestId: message.requestId, result });
        }
    } catch (error) {
        if (error instanceof ChainInvalidError) {
            post({
                type: 'chain-invalid',
                requestId: message.requestId,
                problems: error.problems,
            });
            return;
        }
        post({
            type: 'error',
            requestId: message.requestId,
            message: messageOf(error),
        });
    }
};
