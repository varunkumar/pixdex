import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Local, uncommitted (agent/.index-state/ is gitignored). */
export const defaultPhotosStateFile = () =>
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.index-state/google-photos.json');

/** The capture date, `YYYY-MM-DD`, through which the favourites are indexed. */
export async function readIndexedThrough(file: string): Promise<string | undefined> {
  try {
    const { indexedThrough } = JSON.parse(await readFile(file, 'utf8'));
    return typeof indexedThrough === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(indexedThrough) ? indexedThrough : undefined;
  } catch {
    return undefined; // No file yet, or not readable: the run only loses the hint.
  }
}

export async function writeIndexedThrough(file: string, indexedThrough: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ indexedThrough })}\n`);
}
