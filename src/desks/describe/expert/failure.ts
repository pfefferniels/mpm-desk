import type { ExpertFailure } from './types';

/**
 * Why the expert gave no answer. Its message is the bare reason, nothing of the request, so the
 * key never travels in an error.
 */
export class ExpertError extends Error {
    readonly reason: ExpertFailure;

    constructor(reason: ExpertFailure, options?: ErrorOptions) {
        super(`The expert gave no answer: ${reason}`, options);
        this.name = 'ExpertError';
        this.reason = reason;
    }
}
