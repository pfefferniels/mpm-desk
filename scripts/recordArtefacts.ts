/**
 * Produces the three files welte225.org publishes beside the MEI, from the MEI and the published
 * work file.
 */
// [knowledge] Keep this module free of writes: `recordArtefacts.test.ts` imports it.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

// `asMSM` reads the MEI with the platform `DOMParser`, which node has not got.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).DOMParser ??= new JSDOM().window.DOMParser;

import { convertMeiToMsm } from 'espressivo';
import { runFit } from '../src/fitting/fit';
import { asMSM } from '../src/fitting/asMSM';
import { parseWorkFile, serializeWorkFile } from '../src/model/Work';
import { publishedPath } from '../src/test/published';

export interface Recorded {
    /** The work file with each call's outcome recorded on it. */
    work: string;
    /** The performance the chain wrote. */
    performance: string;
    /** The score, converted from the MEI. */
    score: string;
    calls: number;
    withElements: number;
    withRange: number;
}

export const recordArtefacts = (): Recorded => {
    const mei = readFileSync(publishedPath('mei'), 'utf-8');
    const work = parseWorkFile(readFileSync(publishedPath('work'), 'utf-8'));
    const movement = convertMeiToMsm(mei)[0];
    const score = movement.msm;

    // The chain is noisy about MSM parts it cannot match; that is a property of the fixture.
    const say = console.log;
    console.log = () => undefined;
    const result = runFit(work, asMSM(mei, score, movement.graces));
    console.log = say;

    const outcomeById = new Map(result.outcomes.map((outcome) => [outcome.id, outcome]));
    let withElements = 0;
    let withRange = 0;

    const provenance = work.provenance.map((call) => {
        const outcome = outcomeById.get(call.id);
        if (!outcome) return call;
        if (outcome.elements.length) withElements++;
        if (outcome.range) withRange++;
        return {
            ...call,
            ...(outcome.elements.length > 0 && { elements: [...outcome.elements] }),
            ...(outcome.range !== null && { range: outcome.range }),
        };
    });

    return {
        work: serializeWorkFile({ ...work, provenance }),
        performance: result.mpm,
        score,
        calls: work.provenance.length,
        withElements,
        withRange,
    };
};
