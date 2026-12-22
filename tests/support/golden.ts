/** The MLign golden fixtures the ports are checked against, and their binary dumps. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The fixtures this repository holds. */
export const LOCAL_GOLDEN = join(__dirname, '..', 'alignment', 'golden');
/** The MLign tree's `test/golden`, for the 25 MB berceuse fixtures; unset, those cases skip. */
export const MLIGN_GOLDEN = process.env.MLIGN_GOLDEN;

/** A float32 dump, read in place. */
export function readF32(path: string): Float32Array {
  const b = readFileSync(path);
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
}

/** The fixture directory for a slug, or null if it was never generated here. */
export function findFixture(slug: string): string | null {
  for (const root of [LOCAL_GOLDEN, MLIGN_GOLDEN].filter((root) => root !== undefined)) {
    const dir = join(root, slug);
    if (existsSync(join(dir, 'manifest.json'))) return dir;
  }
  return null;
}

/** A fixture's `manifest.json`, in the shape the test reading it declares. */
export function readManifest<Manifest>(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf-8')) as Manifest;
}
