/**
 * The recording as played: the alignment as loaded with the calls that edit the recording run
 * over it, and nothing else. A take's calls are fitted to it, as the other desks' calls are.
 */
// [knowledge] Keep this apart from the roll, so the take's worker, which is handed a roll, does
// not load the chain.
import type { Alignment } from '../alignment';
import { buildChain } from '../chain';
import { createMpm } from '../instructions/index';
import type { Call } from '../../model/Work';

/** The calls that edit the recording itself. */
export const GROUND: ReadonlySet<string> = new Set(['ProcessVoices', 'MakeChoice', 'CorrectPedal', 'Modify']);

/** Runs `work` with the console quiet: the transformers report on the console as they go. */
const silently = <T>(work: () => T): T => {
    const { log, warn, error } = console;
    console.log = console.warn = console.error = () => undefined;
    try {
        return work();
    } finally {
        Object.assign(console, { log, warn, error });
    }
};

/** The recording as played. Needs the transformer registry (`transformers/Order`). */
export function playedOf(pristine: Alignment, calls: readonly Call[]): Alignment {
    const played = pristine.deepClone();
    const mpm = createMpm();
    const ground = buildChain(calls.filter((call) => GROUND.has(call.name))).transformers.filter((transformer) =>
        GROUND.has(transformer.name),
    );
    silently(() => {
        for (const transformer of ground) transformer.run(played, mpm);
    });
    return played;
}
