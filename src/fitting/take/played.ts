/**
 * The recording as played: the alignment as loaded with the calls that edit the recording run
 * over it, and nothing else. Which voice a note is in, which reading is preferred, and the
 * corrections of velocity, timing and pedalling.
 *
 * That is the recording the other desks fit to, and what a take's calls are fitted to has to be
 * the same, or a tempo read off the voice would be laid on a clock the chain does not have. Apart
 * from the roll, so that the take's worker, which is handed a roll, does not load the chain.
 */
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
