/**
 * The take desk's side of `take.worker.ts`.
 *
 * The worker is started by the first request and kept for as long as the page is open: it holds
 * VocalTractLab once loaded, and the inversions of the last takes.
 */
import type { TakeRequest, TakeResponse } from './protocol';

export type { TakeRequest, TakeResponse, TakeResult, TakeSettings } from './protocol';

export interface TakeClient {
    send: (request: TakeRequest) => void;
    /** Hear every answer; the listener sorts them by `key`. */
    subscribe: (listener: (response: TakeResponse) => void) => () => void;
}

type TakeWorker = Pick<Worker, 'postMessage' | 'onmessage' | 'onerror'>;

const startWorker = (): TakeWorker =>
    new Worker(new URL('./take.worker.ts', import.meta.url), { type: 'module', name: 'take' });

export const createTakeClient = (start: () => TakeWorker = startWorker): TakeClient => {
    let worker: TakeWorker | null = null;
    const listeners = new Set<(response: TakeResponse) => void>();
    const tell = (response: TakeResponse) => listeners.forEach((listener) => listener(response));
    return {
        send: (request) => {
            if (!worker) {
                worker = start();
                worker.onmessage = (event: MessageEvent<TakeResponse>) => tell(event.data);
                // A worker that fails to load says so once, about no take in particular.
                worker.onerror = (event: ErrorEvent) => {
                    event.preventDefault();
                    tell({ type: 'failed', key: '', message: event.message || 'the take worker failed' });
                };
            }
            worker.postMessage(request);
        },
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
};
