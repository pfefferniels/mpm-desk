/**
 * The recording as played: the alignment as loaded with the calls that edit the recording run
 * over it, and nothing else. A take's calls are fitted to it, as the other desks' calls are.
 */
// [knowledge] Keep this apart from the roll, so the take's worker, which is handed a roll, does
// not load the chain.
import type { Alignment } from '../alignment';
import { silently } from '../description/perform';
import { createMpm } from '../instructions/index';
import { compareCalls, transformerOf } from '../transformers/Order';
import { runCall } from '../transformers/Transformer';
import type { Call } from '../../model/Work';

/** The calls that edit the recording itself. */
export const GROUND: ReadonlySet<string> = new Set(['ProcessVoices', 'MakeChoice', 'CorrectPedal', 'Modify']);

/** Those of `calls` that edit the recording, in the order a chain runs them. */
export const groundOf = (calls: readonly Call[]): Call[] =>
    calls.filter((call) => GROUND.has(call.name)).sort(compareCalls);

/** The recording as played. */
export function playedOf(pristine: Alignment, calls: readonly Call[]): Alignment {
    const played = pristine.deepClone();
    const mpm = createMpm();
    silently(() => {
        for (const call of groundOf(calls)) runCall(transformerOf(call), call, played, mpm);
    });
    return played;
}
