import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { extractExifData } from '../exif';
import { sha256ContentHash } from '../hashing';
import { processFile, type ProcessFileDeps } from '../processFile';
import type { PickedItem, PickerClient } from './picker';
import { STAGING_PREFIX } from './staging';

/** A baseUrl lasts 60 minutes. The session is listed again before that. */
const URL_REFRESH_MS = 45 * 60 * 1000;

export interface ImportResult {
  total: number;
  indexed: number;
  skipped: number;
  failed: number;
}

export interface ImportDeps extends ProcessFileDeps {
  picker: PickerClient;
  stagingDir: string;
  maxBytes: number;
  onProgress: (message: string) => void;
  /** Tells the caller which file is on disk now, so it can remove it on Ctrl-C. */
  onStaged?: (file: string | undefined) => void;
  now?: () => number;
  process?: typeof processFile;
  readExif?: typeof extractExifData;
}

/** The year of the capture date, as text from EXIF. Without a date, the current year. */
export function googlePhotosAlbum(dateTime: string | undefined, now: Date): string {
  return `Google Photos ${dateTime?.slice(0, 4) ?? now.getFullYear()}`;
}

/** Indexes the selected photos one at a time. No downloaded photo stays on disk. */
export async function importGooglePhotos(sessionId: string, deps: ImportDeps): Promise<ImportResult> {
  const {
    picker,
    stagingDir,
    maxBytes,
    onProgress,
    onStaged,
    now = Date.now,
    process: index = processFile,
    readExif = extractExifData,
    ...processDeps
  } = deps;

  await mkdir(stagingDir, { recursive: true });
  let listedAt = now();
  const items = await picker.listItems(sessionId);
  const urls = new Map(items.map((item) => [item.id, item.baseUrl]));
  const result: ImportResult = { total: items.length, indexed: 0, skipped: 0, failed: 0 };
  const seenThisRun = new Set<string>();

  const indexOne = async (item: PickedItem): Promise<'indexed' | 'skipped'> => {
    if (item.type !== 'PHOTO') return 'skipped';
    if (now() - listedAt >= URL_REFRESH_MS) {
      for (const fresh of await picker.listItems(sessionId)) urls.set(fresh.id, fresh.baseUrl);
      listedAt = now();
    }
    // The Google file name is untrusted and its extension is wrong (HEIC names hold JPEG bytes).
    const file = path.join(stagingDir, `${STAGING_PREFIX}gphotos-${randomUUID()}.jpg`);
    onStaged?.(file);
    try {
      await picker.download(urls.get(item.id)!, file, maxBytes);
      const contentHash = await sha256ContentHash(file);
      if (seenThisRun.has(contentHash)) return 'skipped';
      seenThisRun.add(contentHash);
      if ((await processDeps.cloudflareClient.checkHashes([contentHash])).has(contentHash)) return 'skipped';
      const { dateTime } = await readExif(file);
      await index(
        {
          localPath: file,
          contentHash,
          source: 'google_photos',
          sourcePath: `gphotos://${item.id}`,
          filename: item.filename,
          album: googlePhotosAlbum(dateTime, new Date(now())),
        },
        processDeps
      );
      return 'indexed';
    } finally {
      await rm(file, { force: true }).catch((error) => onProgress(`Cleanup failed for ${file} (${error})`));
      onStaged?.(undefined);
    }
  };

  for (const [position, item] of items.entries()) {
    const label = `${position + 1}/${items.length} ${item.filename}`;
    try {
      const outcome = await indexOne(item);
      result[outcome]++;
      onProgress(`${outcome === 'indexed' ? 'Indexed' : 'Skipped'}: ${label}`);
    } catch (error) {
      result.failed++;
      onProgress(`Failed: ${label} (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  return result;
}
