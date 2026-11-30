/**
 * The take's worker: inverts a take with VocalTractLab and reads it against the roll.
 *
 * It keeps the inversions of the last few takes, so that a take can be read again, with other
 * settings or against a roll since corrected, without being inverted again: the inversion is most
 * of the work, some seconds of synthesis for every second of the take.
 */
import { readBody, type Body } from './body';
import { readTake } from './index';
import { invert, type Inversion } from './inversion';
import type { TakeRequest, TakeResponse, TakeSettings } from './protocol';
import type { TakeTiming } from './reading';
import type { Roll } from './roll';
import type { VtlEngine } from './vtl/engine';
import { loadVtl } from './vtl/load';

/** Rounds of synthesis and correction. */
const PASSES = 4;
/** How many takes' inversions are kept. */
const KEPT = 4;

const scope = self as unknown as { postMessage(message: TakeResponse): void };
const post = (message: TakeResponse): void => {
    scope.postMessage(message);
};

/** VocalTractLab with the speaker, and the body's shapes read from it. */
async function load(): Promise<{ engine: VtlEngine; body: Body }> {
    const { engine, speaker } = await loadVtl();
    return { engine, body: readBody(speaker) };
}

let loaded: ReturnType<typeof load> | null = null;
/** The inversions kept, the latest last. */
const inversions = new Map<string, Inversion>();
/** The inversions under way: a take read again meanwhile waits for its own. */
const inverting = new Map<string, Promise<Inversion | null>>();

const keep = (key: string, inversion: Inversion): void => {
    inversions.delete(key);
    inversions.set(key, inversion);
    while (inversions.size > KEPT) {
        const oldest = inversions.keys().next();
        if (oldest.done) break;
        inversions.delete(oldest.value);
    }
};

/** The calls a take makes, named after the take: `<key>.0`, `<key>.1`, … */
const reading = (key: string, settings: TakeSettings) => {
    let count = 0;
    return { ...settings.reading, id: () => `${key}.${String(count++)}` };
};

const read = (key: string, inversion: Inversion, roll: Roll, timing: TakeTiming, settings: TakeSettings) =>
    readTake(inversion, roll, timing, { movements: settings.movements, reading: reading(key, settings) });

async function handle(request: TakeRequest): Promise<void> {
    const { key, roll, timing, settings } = request;
    if (request.type === 'analyse') {
        const under = invertTake(key, request.samples);
        inverting.set(key, under.catch(() => null));
        try {
            const inversion = await under;
            const { tracks, voiced, copy, misfits } = inversion;
            post({
                type: 'done',
                key,
                result: { tracks, voiced, copy, misfits, ...read(key, inversion, roll, timing, settings) },
            });
        } finally {
            inverting.delete(key);
        }
        return;
    }
    const inversion = inversions.get(key) ?? (await inverting.get(key));
    if (!inversion) {
        post({ type: 'unknown', key });
        return;
    }
    keep(key, inversion);
    post({ type: 'reread', key, ...read(key, inversion, roll, timing, settings) });
}

/** A take's voice inverted, and kept. */
async function invertTake(key: string, samples: Float32Array): Promise<Inversion> {
    const { engine, body } = await (loaded ??= load().catch((error: unknown) => {
        loaded = null;
        throw error;
    }));
    const inversion = invert(engine, body, samples, {
        passes: PASSES,
        // a real voice, through a real microphone
        equalize: true,
        onPass: (pass, misfit) => {
            post({ type: 'round', key, pass, passes: PASSES, misfit });
        },
    });
    keep(key, inversion);
    return inversion;
}

self.addEventListener('message', (event: MessageEvent<TakeRequest>) => {
    const { key } = event.data;
    handle(event.data).catch((error: unknown) => {
        post({ type: 'failed', key, message: error instanceof Error ? error.message : String(error) });
    });
});
