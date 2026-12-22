/** The alignment checkpoints and where they are served. */

// [knowledge] Keep this module import-free: `index.ts` names models without pulling
// `session.ts` and onnxruntime-web into the route's first chunk.

/** A checkpoint that ships, and so can align. */
export type MlignModelId = "v4";

// [knowledge] Never coerce a recorded id to a shipped one: provenance must say what ran.
/** A model a document may record as having run, shipped or not. */
export type RecordedModelId = MlignModelId | "v1" | "v2" | "v3";

/** The checkpoints shipped in `public/`, fetched at run time, never imported. */
const MLIGN_MODELS: Record<MlignModelId, { file: string; note: string }> = {
    v4: {
        file: "mlign-v4-fp16.onnx",
        note:
            "Attribution conditioned on the match head, trained on trills that " +
            "move at the speed real ones do and that re-strike their principal " +
            "the way real ones do, which is what the head had never been shown.",
    },
};

/** The model an alignment uses unless the caller names another. */
export const DEFAULT_MODEL: MlignModelId = "v4";

const RECORDED: readonly string[] = ["v1", "v2", "v3", "v4"];

/** Whether a stored value names a model this build knows of, shipped or not. */
export function isRecordedModelId(value: unknown): value is RecordedModelId {
    return typeof value === "string" && RECORDED.includes(value);
}

/** Where a given checkpoint sits, as a URL the browser can fetch. */
export function modelUrl(model: MlignModelId = DEFAULT_MODEL): string {
        // [knowledge] Use `BASE_URL`, not a leading slash, so a sub-path deploy resolves.
    const base = import.meta.env?.BASE_URL ?? "/";
    return `${base}${MLIGN_MODELS[model].file}`;
}

/** Where the model sits by default. */
export function defaultModelUrl(): string {
    return modelUrl(DEFAULT_MODEL);
}
