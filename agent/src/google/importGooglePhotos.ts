import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { extractExifData } from '../exif';
import { sha256ContentHash } from '../hashing';
import { processFile, type ProcessFileDeps } from '../processFile';
import type { PickedItem, PickerClient } from './picker';
import { repairJpeg } from './repairJpeg';
import { formatDuration, formatMB, formatStages, ROLLING_WINDOW, SUMMARY_LOG_INTERVAL_MS } from './progress';
import { STAGING_PREFIX } from './staging';

/** A baseUrl lasts 60 minutes. The session is listed again before that. */
const URL_REFRESH_MS = 45 * 60 * 1000;

export interface ImportResult {
  total: number;
  indexed: number;
  skipped: number;
  failed: number;
  /** The newest capture date, `YYYY-MM-DD`, of the handled photos. It stays before the oldest failed one. */
  indexedThrough?: string;
}

export interface ImportDeps extends ProcessFileDeps {
  picker: PickerClient;
  stagingDir: string;
  maxBytes: number;
  onProgress: (message: string) => void;
  /** Holds the files that are on disk now, so the caller can remove them on Ctrl-C. */
  staged?: Set<string>;
  now?: () => number;
  process?: typeof processFile;
  readExif?: typeof extractExifData;
}

/** A UTC time as `YYYY-MM-DDTHH:MM:SS` in the time zone of this computer: the form of `photos.date_time`. */
export function localTime(utc: string | undefined): string | undefined {
  const date = new Date(utc ?? '');
  if (Number.isNaN(date.getTime())) return undefined;
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

/** The year of the capture date. Without a date, the current year. */
export function mobileUploadsAlbum(dateTime: string | undefined, now: Date): string {
  return `Mobile Uploads ${dateTime?.slice(0, 4) ?? now.getFullYear()}`;
}

/** Indexes the selected photos, INDEX_PARALLEL at a time. No downloaded photo stays on disk. */
export async function importGooglePhotos(sessionId: string, deps: ImportDeps): Promise<ImportResult> {
  const {
    picker,
    stagingDir,
    maxBytes,
    onProgress,
    staged,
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
  const parallel = processDeps.config.INDEX_PARALLEL ?? 1;
  if (parallel > 1) onProgress(`Indexing ${parallel} photos at a time`);

  // One listing serves all photos that wait for new URLs.
  let refreshing: Promise<void> | undefined;
  const refreshUrls = (): Promise<void> =>
    (refreshing ??= (async () => {
      for (const fresh of await picker.listItems(sessionId)) urls.set(fresh.id, fresh.baseUrl);
      listedAt = now();
    })().finally(() => {
      refreshing = undefined;
    }));

  const handledDays: string[] = [];
  const failedDays: string[] = [];
  const captureDay = (item: PickedItem) => localTime(item.createTime)?.slice(0, 10);

  const startedAt = now();
  let lastSummary = startedAt;
  const indexedAt: number[] = [];
  const done = () => result.indexed + result.skipped + result.failed;

  /** Indexed photos per minute: since the start, and over the last ROLLING_WINDOW. Skips cost almost nothing. */
  const rates = () => {
    const perMinute = (photos: number, since: number) => (now() > since ? (photos / (now() - since)) * 60000 : 0);
    // Measured from the end of the photo before the window: parallel photos can end at almost the same time.
    const recent = Math.min(indexedAt.length, ROLLING_WINDOW);
    return {
      overall: perMinute(result.indexed, startedAt),
      rolling: perMinute(recent, indexedAt[indexedAt.length - recent - 1] ?? startedAt),
      recent,
    };
  };
  /** An upper bound: some of the photos that are left can be skipped. */
  const eta = (rate: number): string | undefined => {
    const left = items.length - done();
    return rate > 0 && left > 0 ? `ETA <= ${formatDuration((left / rate) * 60000)}` : undefined;
  };
  const position = () => `${done()}/${items.length} done (${Math.floor((done() / items.length) * 100)}%)`;

  const summary = (label: string) => {
    const { overall, rolling, recent } = rates();
    const left = eta(rolling);
    onProgress(
      `${label}: ${result.indexed} indexed, ${result.skipped} skipped, ${result.failed} failed | ${overall.toFixed(1)} photos/min overall, ${rolling.toFixed(1)} last ${recent} | ${items.length - done()} queued of ${items.length} found | elapsed ${formatDuration(now() - startedAt)}${left ? ` | ${left}` : ''}`
    );
    lastSummary = now();
  };

  type Outcome = { skipped: string } | { indexed: string };

  const indexOne = async (item: PickedItem): Promise<Outcome> => {
    if (item.type !== 'PHOTO') return { skipped: 'video' };
    if (now() - listedAt >= URL_REFRESH_MS) await refreshUrls();
    // The Google file name is untrusted and its extension is wrong (HEIC names hold JPEG bytes).
    const file = path.join(stagingDir, `${STAGING_PREFIX}gphotos-${randomUUID()}.jpg`);
    staged?.add(file);
    const photoStart = now();
    try {
      await picker.download(urls.get(item.id)!, file, maxBytes);
      const downloadMs = now() - photoStart;
      const { size } = await stat(file);
      const contentHash = await sha256ContentHash(file);
      if (seenThisRun.has(contentHash)) return { skipped: 'duplicate content in this run' };
      // Claimed before the next await: another photo in progress can hold the same bytes.
      seenThisRun.add(contentHash);
      if ((await processDeps.cloudflareClient.checkHashes([contentHash])).has(contentHash)) {
        return { skipped: 'already-indexed' };
      }
      const processStart = now();
      // After the hash: the hash is of the bytes that Google Photos holds.
      if (await repairJpeg(file)) onProgress(`Repaired a damaged JPEG: ${item.filename}`);
      const { dateTime } = await readExif(file);
      const fallbackDateTime = localTime(item.createTime);
      const album = mobileUploadsAlbum(dateTime ?? fallbackDateTime, new Date(now()));
      const stages = await index(
        {
          localPath: file,
          contentHash,
          source: 'google_photos',
          sourcePath: `gphotos://${item.id}`,
          filename: item.filename,
          album,
          fallbackDateTime,
        },
        processDeps
      );
      return {
        indexed: `album ${album} | ${formatMB(size)} | download ${formatDuration(downloadMs)}, index ${formatDuration(now() - processStart)}, total ${formatDuration(now() - photoStart)} | ${formatStages(stages)}`,
      };
    } finally {
      await rm(file, { force: true }).catch((error) => onProgress(`Cleanup failed for ${file} (${error})`));
      staged?.delete(file);
    }
  };

  /** Never rejects: a failure is counted and reported. */
  const importOne = async (item: PickedItem): Promise<void> => {
    const started = now();
    try {
      const outcome = await indexOne(item);
      const day = captureDay(item);
      if (day) handledDays.push(day);
      if ('skipped' in outcome) {
        result.skipped++;
        onProgress(`Skipping ${outcome.skipped}: ${item.filename} | ${position()}`);
      } else {
        result.indexed++;
        indexedAt.push(now());
        const { rolling } = rates();
        const left = eta(rolling);
        onProgress(
          `Indexed: ${item.filename} | ${outcome.indexed} | #${result.indexed} | ${position()}, ${rolling.toFixed(1)} photos/min${left ? `, ${left}` : ''}`
        );
      }
    } catch (error) {
      result.failed++;
      const day = captureDay(item);
      if (day) failedDays.push(day);
      // A decoder error has many lines. Keep one log line for each photo.
      const message = (error instanceof Error ? error.message : String(error)).trim().replace(/\s*\n\s*/g, ' ');
      const taken = item.createTime ? ` | taken ${item.createTime.slice(0, 16).replace('T', ' ')} UTC` : '';
      onProgress(`Failed: ${item.filename}${taken} (${message}) after ${formatDuration(now() - started)} | ${position()}`);
    }
    if (now() - lastSummary >= SUMMARY_LOG_INTERVAL_MS) summary('Progress');
  };

  const running = new Set<Promise<void>>();
  for (const item of items) {
    while (running.size >= parallel) await Promise.race(running);
    const task: Promise<void> = importOne(item).finally(() => running.delete(task));
    running.add(task);
  }
  await Promise.all(running);
  summary('Summary');
  const oldestFailed = failedDays.sort()[0];
  result.indexedThrough = handledDays
    .filter((day) => !oldestFailed || day < oldestFailed)
    .sort()
    .at(-1);
  return result;
}
