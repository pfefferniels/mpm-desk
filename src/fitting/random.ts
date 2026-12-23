/** A deterministic pseudo-random source: the same seed always yields the same sequence. */
// [knowledge] Fits seed from their own inputs, never `Math.random`: the chain re-runs on every
// edit, and a desk's preview has to match what the pipeline inserts.
type Random = () => number;

/** mulberry32: a small, fast 32-bit generator, good enough for annealing. */
export const seededRandom = (seed: number): Random => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** The FNV-1a hash of `text`, for deriving a seed from what describes the search. */
export const hashSeed = (text: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};
