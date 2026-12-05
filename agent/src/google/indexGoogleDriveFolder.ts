import type { Gazetteer } from '../places/gazetteer';
import { rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import mime from 'mime-types';
import { downloadDriveFile, type DriveFilesClient, type DriveImageRef, type RetryOptions } from './driveFiles';
import { albumFromDrivePath, DriveScanner, type DriveFolderResult } from './driveScan';
import { defaultStagingDir, stagingLimitBytes, sweepStaleStaging } from './staging';
import type { IndexFileEvent } from '../indexLocalFolder';
import { sha256ContentHash } from '../hashing';
import { processFile, type StageTimings } from '../processFile';
import type { OllamaClient } from '../ollama/client';
import type { CloudflareClient } from '../cloudflareClient';
import type { AgentConfig } from '../config';
import type { Gallery } from '../known/gallery';
import type { FaceSidecarClient } from '../faces/sidecarClient';
import type { SpeciesDeps } from '../species/identify';

/** Same cap as CloudflareClient.checkHashes: one request per 500 checksums. */
const CHECK_HASHES_BATCH = 500;
const LISTING_LOG_INTERVAL_MS = 5000;
/** A throughput summary line at most this often (and once at the end). */
const SUMMARY_LOG_INTERVAL_MS = 5 * 60 * 1000;
/** The rolling rate is measured over the last this many indexed photos. */
const ROLLING_WINDOW = 20;

export interface IndexGoogleDriveFolderResult {
  total: number;
  indexed: number;
  skipped: number;
  failed: number;
}

export interface IndexGoogleDriveFolderDeps {
  cloudflareClient: CloudflareClient;
  ollamaClient: OllamaClient;
  config: AgentConfig;
  faceSidecar?: FaceSidecarClient;
  species?: SpeciesDeps;
  knownGallery?: Gallery;
  gazetteer?: Gazetteer;
  onProgress?: (message: string) => void;
  /** Structured per-file outcome, for callers that track progress durably. */
  onFile?: (event: IndexFileEvent) => void;
  tempDir?: string;
  /** Retry tuning for Drive calls (tests inject a no-op sleep). */
  retry?: RetryOptions;
  /** Extra folder-name globs to skip, on top of the built-in skip list (see DEFAULT_EXCLUDED_FOLDERS). */
  exclude?: string[];
  /** Clock in ms, injectable for tests. */
  now?: () => number;
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  if (m < 60) return `${m}m${String(total % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`;
}

/** e.g. `analyze 62.1s rate 8.0s caption 3.2s ...`; zero-time stages (species off, faces off) are left out. */
function formatStages(stages: StageTimings): string {
  return (Object.entries(stages) as Array<[string, number]>)
    .filter(([, ms]) => ms > 0)
    .map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)}s`)
    .join(' ');
}

function formatMB(bytes: number | undefined): string {
  return bytes === undefined ? '? MB' : `${(bytes / 1048576).toFixed(1)} MB`;
}

// A throwing `onProgress` callback must not abort the folder-indexing loop
// any more than a failed download/process/cleanup should. Swallow it.
function reportProgress(onProgress: ((message: string) => void) | undefined, message: string): void {
  try {
    onProgress?.(message);
  } catch {
    // ignore: progress reporting is best-effort
  }
}

export async function indexGoogleDriveFolder(
  driveClient: DriveFilesClient,
  folderId: string,
  folderName: string,
  deps: IndexGoogleDriveFolderDeps
): Promise<IndexGoogleDriveFolderResult> {
  const { cloudflareClient, ollamaClient, config, faceSidecar, species, knownGallery, gazetteer, onProgress, tempDir = defaultStagingDir(), retry } = deps;
  // Disk use is bounded: at most INDEX_PARALLEL photos in progress plus one download ahead are staged,
  // each is removed right after it is processed (success, skip or failure), a photo bigger than the
  // limit is refused before it is downloaded, and leftovers from a killed earlier run are swept now.
  const maxBytes = stagingLimitBytes(config.DRIVE_STAGING_MAX_MB);
  const parallel = config.INDEX_PARALLEL ?? 1;
  if (parallel > 1) reportProgress(onProgress, `Indexing ${parallel} photos at a time`);
  const swept = await sweepStaleStaging(tempDir);
  if (swept.removed > 0) {
    reportProgress(onProgress, `Removed ${swept.removed} stale download(s) (${Math.round(swept.bytes / 1048576)} MB) from ${tempDir}`);
  }
  // Like progress reporting, a throwing structured callback must not abort the folder.
  const onFile = (event: IndexFileEvent) => {
    try {
      deps.onFile?.(event);
    } catch {
      // ignore
    }
  };

  let indexed = 0;
  let skipped = 0;
  let failed = 0;
  let total = 0;
  let foldersListed = 0;
  let lastListingLog = 0;
  let listingFinishedLogged = false;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const indexedAt: number[] = [];
  let lastSummary = startedAt;

  // Throughput: overall (indexed photos per minute since the start, skips cost nothing so they are
  // left out) and rolling (the last ROLLING_WINDOW indexed photos), plus an upper-bound ETA for the
  // photos queued so far (some of them will be skipped, and the listing may not be finished).
  const summary = (label: string) => {
    const elapsed = now() - startedAt;
    const overall = elapsed > 0 ? (indexed / elapsed) * 60000 : 0;
    const recent = indexedAt.slice(-ROLLING_WINDOW);
    const span = recent.length >= 2 ? recent[recent.length - 1] - recent[0] : 0;
    const rolling = span > 0 ? ((recent.length - 1) / span) * 60000 : 0;
    const eta = rolling > 0 && pending.length > 0 ? ` | ETA <= ${formatDuration((pending.length / rolling) * 60000)} for the queued photos${scanner.done ? '' : ' (listing not finished)'}` : '';
    reportProgress(
      onProgress,
      `${label}: ${indexed} indexed, ${skipped} skipped, ${failed} failed | ${overall.toFixed(1)} photos/min overall, ${rolling.toFixed(1)} last ${recent.length} | ${pending.length} queued of ${total} found, ${foldersListed} folders listed | elapsed ${formatDuration(elapsed)}${eta}`
    );
    lastSummary = now();
  };

  // Listing and indexing overlap: folders are listed a few at a time and each folder's photos are
  // queued as soon as it is listed, so the first photo starts after one list call instead of after
  // the whole tree. Indexing is the slow side (Ollama), so by the time a batch is done the queue
  // holds the next one.
  const scanner = new DriveScanner(driveClient, folderId, { ...retry, rootName: folderName, exclude: deps.exclude });
  const pending: DriveImageRef[] = [];
  const absorb = (result: DriveFolderResult) => {
    foldersListed++;
    total += result.images.length;
    pending.push(...result.images);
    if (result.scan.error) {
      failed++;
      const where = result.scan.path.join(' / ');
      reportProgress(onProgress, `Failed listing ${where} (${result.scan.error})`);
      onFile({ file: where, outcome: 'failed', reason: result.scan.error });
    }
  };
  // Called after a whole group of results has been absorbed: only then does `scanner.done` mean
  // "nothing is left", because `drain()` hands back a local array the scanner no longer tracks.
  const absorbAll = (results: DriveFolderResult[]) => {
    results.forEach(absorb);
    if (scanner.done) {
      if (!listingFinishedLogged) {
        listingFinishedLogged = true;
        reportProgress(onProgress, `Listing finished: ${foldersListed} folders, ${total} photos to consider`);
      }
    } else if (Date.now() - lastListingLog >= LISTING_LOG_INTERVAL_MS) {
      lastListingLog = Date.now();
      reportProgress(onProgress, `Listing: ${foldersListed} folders, ${total} photos found so far`);
    }
  };

  // Drive reports a SHA-256 for binary files, which is exactly our content hash. Already-indexed
  // photos are skipped without a download via check-hashes, one request per batch of up to 500
  // checksums (every photo that arrived while the previous batch was being indexed).
  const alreadyIndexed = new Set<string>();
  const checked = new Set<string>();
  const seenThisRun = new Set<string>();

  interface StagedPhoto {
    tempPath: string;
    contentHash: string;
    /** Download plus hash time; it overlaps the previous photo's indexing, so it is not part of that photo's wall time. */
    downloadMs: number;
  }
  /** Downloads one photo into staging and hashes it; removes the file again if anything fails. */
  const stagePhoto = async (image: DriveImageRef): Promise<StagedPhoto> => {
    // Use only a random UUID (plus the original extension, for format
    // detection) in the temp filename. `image.name` is untrusted input from
    // Drive and may contain path-meaningful characters (e.g. "../"), so it
    // must never be interpolated directly into a filesystem path.
    // Drive names often lack an extension; fall back to the mime type so format detection works.
    const ext = path.extname(image.name) || (mime.extension(image.mimeType) ? `.${mime.extension(image.mimeType)}` : '');
    const tempPath = path.join(tempDir, `pixdex-drive-${randomUUID()}${ext}`);
    const started = now();
    try {
      await downloadDriveFile(driveClient, image.id, tempPath, retry);
      const downloaded = (await stat(tempPath)).size;
      if (downloaded > maxBytes) {
        throw new Error(`downloaded file is ${Math.round(downloaded / 1048576)} MB, over the ${Math.round(maxBytes / 1048576)} MB staging limit (DRIVE_STAGING_MAX_MB)`);
      }
      const contentHash = await sha256ContentHash(tempPath);
      return { tempPath, contentHash, downloadMs: now() - started };
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => {});
      throw error;
    }
  };

  /** Indexes one photo from its staged download. It never rejects: a failure is counted and reported. */
  const indexOne = async (image: DriveImageRef, fetching: Promise<StagedPhoto> | undefined): Promise<void> => {
    let tempPath: string | undefined;
    const photoStart = now();
    const where = `${image.folderPath.join(' / ')} | ${formatMB(image.size)}`;
    try {
      if (image.sha256 && alreadyIndexed.has(image.sha256)) {
        skipped++;
        reportProgress(onProgress, `Skipping already-indexed: ${image.name} | ${where}`);
        onFile({ file: image.name, outcome: 'skipped' });
        return;
      }

      if (image.size !== undefined && image.size > maxBytes) {
        throw new Error(`file is ${Math.round(image.size / 1048576)} MB, over the ${Math.round(maxBytes / 1048576)} MB staging limit (DRIVE_STAGING_MAX_MB)`);
      }
      const staged = await fetching!;
      tempPath = staged.tempPath;
      const { contentHash, downloadMs } = staged;
      const processStart = now();

      if (seenThisRun.has(contentHash)) {
        skipped++;
        reportProgress(onProgress, `Skipping duplicate content in this run: ${image.name} | ${where}`);
        onFile({ file: image.name, outcome: 'skipped' });
        return;
      }
      // Claim the content before any await: another photo in progress can hold the same bytes.
      seenThisRun.add(contentHash);
      // Without an advertised checksum the hash is only known after the download.
      const knownHashes = image.sha256 ? alreadyIndexed : await cloudflareClient.checkHashes([contentHash]);
      if (knownHashes.has(contentHash)) {
        skipped++;
        reportProgress(onProgress, `Skipping already-indexed: ${image.name} | ${where}`);
        onFile({ file: image.name, outcome: 'skipped' });
        return;
      }

      const stages = await processFile(
        {
          localPath: staged.tempPath,
          contentHash,
          source: 'google_drive',
          driveFileId: image.id,
          filename: image.name,
          album: albumFromDrivePath(image.folderPath),
        },
        { cloudflareClient, ollamaClient, config, faceSidecar, species, knownGallery, gazetteer }
      );
      indexed++;
      const finishedAt = now();
      indexedAt.push(finishedAt);
      reportProgress(
        onProgress,
        `Indexed: ${image.name} | album ${albumFromDrivePath(image.folderPath)} | ${where} | download ${formatDuration(downloadMs)}, index ${formatDuration(finishedAt - processStart)}, total ${formatDuration(finishedAt - photoStart)} | ${formatStages(stages)} | #${indexed}`
      );
      onFile({ file: image.name, outcome: 'indexed' });
    } catch (error) {
      failed++;
      const message = error instanceof Error ? error.message : String(error);
      reportProgress(onProgress, `Failed: ${image.name} | ${where} (${message}) after ${formatDuration(now() - photoStart)}`);
      onFile({ file: image.name, outcome: 'failed', reason: message });
    } finally {
      // Best-effort cleanup: a locked file, AV scanner, or read-only temp
      // dir can make `rm` reject even with `force: true` (which only
      // suppresses ENOENT). A cleanup failure must never abort the rest of
      // the folder, so it is swallowed here rather than propagated.
      if (now() - lastSummary >= SUMMARY_LOG_INTERVAL_MS) summary('Progress');
      try {
        if (tempPath) await rm(tempPath, { force: true });
      } catch (cleanupError) {
        reportProgress(
          onProgress,
          `Cleanup failed for ${image.name} (${
            cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
          })`
        );
      }
    }
  };

  /** Photos in progress, at most `parallel`. One set for the whole run, so a batch boundary does not wait. */
  const running = new Set<Promise<void>>();

  try {
    for (;;) {
      absorbAll(scanner.drain());
      if (pending.length === 0) {
        const result = await scanner.next();
        if (!result) break;
        absorbAll([result]);
        continue;
      }

      const batch = pending.splice(0, CHECK_HASHES_BATCH);
      const fresh = [...new Set(batch.flatMap((i) => (i.sha256 && !checked.has(i.sha256) ? [i.sha256] : [])))];
      if (fresh.length > 0) {
        for (const hash of await cloudflareClient.checkHashes(fresh)) alreadyIndexed.add(hash);
        fresh.forEach((hash) => checked.add(hash));
      }

      // The next `parallel` photos are downloaded and hashed while others are indexed (the model work is slow,
      // the download is not), so at most `2 * parallel` files are staged at once.
      const startFetch = (image: DriveImageRef | undefined): Promise<StagedPhoto> | undefined => {
        if (!image) return undefined;
        if (image.sha256 && alreadyIndexed.has(image.sha256)) return undefined; // skipped without a download
        if (image.size !== undefined && image.size > maxBytes) return undefined; // refused below, before any download
        const fetching = stagePhoto(image);
        fetching.catch(() => {}); // the failure is reported where the photo is consumed
        return fetching;
      };
      /** Downloads for the next `parallel` photos, in batch order. */
      const ahead = batch.slice(0, parallel).map(startFetch);

      for (const [position, image] of batch.entries()) {
        // Keep absorbing folders as they finish while photos are being indexed (cheap, no waiting).
        absorbAll(scanner.drain());
        // Wait for a free slot before one more download starts.
        while (running.size >= parallel) await Promise.race(running);
        const current = ahead.shift();
        ahead.push(startFetch(batch[position + parallel]));
        const task: Promise<void> = indexOne(image, current).finally(() => running.delete(task));
        running.add(task);
      }
    }
  } finally {
    // Photos in progress finish and remove their staged files, also when the loop throws.
    await Promise.all(running);
  }

  summary('Summary');
  return { total, indexed, skipped, failed };
}
