/**
 * VocalTractLab loaded in the take's worker, with the speaker the take's voice is read back into.
 *
 * `vtl.cjs` is Emscripten's output as one CommonJS file, the WebAssembly inlined: no module a
 * bundler could take apart, so it is fetched as an asset and run as the function body it is, with
 * a `module` to set its export on. Neither file is fetched before a take is analysed.
 */
import scriptUrl from '../../../../vendor/vocaltractlab/vtl.cjs?url';
import speakerUrl from '../../../../vendor/vocaltractlab/hummer.speaker.xml?url';
import { VtlEngine } from './engine';
import type { CreateVtl } from './module';

const text = async (url: string): Promise<string> => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${String(response.status)}`);
    return response.text();
};

/** VocalTractLab with the speaker, and the speaker's text. */
export async function loadVtl(): Promise<{ readonly engine: VtlEngine; readonly speaker: string }> {
    const [script, speaker] = await Promise.all([text(scriptUrl), text(speakerUrl)]);
    const module: { exports: unknown } = { exports: {} };
    new Function('module', 'exports', script)(module, module.exports);
    const createVtl = module.exports as CreateVtl;
    const vtl = await createVtl({ print: () => undefined, printErr: () => undefined });
    return { engine: new VtlEngine(vtl, speaker), speaker };
}
