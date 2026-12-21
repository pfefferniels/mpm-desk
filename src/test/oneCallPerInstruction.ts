import type { CallOutcome } from '../fitting/fit';
import { getInstructions, type Mpm } from '../fitting/instructions/index';
import type { Call } from '../model/Work';

/**
 * A chain for a performance no test has fitted: one call per instruction, answerable for that
 * instruction alone and placed at its date.
 */
export const oneCallPerInstruction = (mpm: Mpm): { calls: Call[]; outcomes: CallOutcome[] } => {
    const named = getInstructions(mpm).filter(
        (instruction): instruction is typeof instruction & { id: string } =>
            instruction.id !== undefined,
    );
    const calls: Call[] = named.map((instruction) => ({
        id: `call:${instruction.id}`,
        name: `Insert:${instruction.kind}`,
        options: {},
        elements: [instruction.id],
        range: { from: instruction.date, to: null },
    }));
    const outcomes: CallOutcome[] = calls.map((call) => ({
        id: call.id,
        elements: call.elements ?? [],
        range: call.range ?? null,
        evidence: [],
    }));
    return { calls, outcomes };
};
