import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CloudflareClient } from '../cloudflareClient';
import { parseDriveFolderRef, type DriveImageRef } from './driveFiles';
import { albumFromDrivePath } from './driveScan';

export interface RelinkItem {
  hash: string;
  driveFileId: string;
}

export interface RelinkOptions {
  cloudflareClient: Pick<CloudflareClient, 'relinkPhotos'>;
  /** Limit the run to these album names (the first folder below the root). */
  albums?: string[];
  /** Without this the run is a dry run: the Worker counts and writes nothing. */
  apply?: boolean;
  /** Saves what is about to be sent. Called once, before the first write, only with `apply`. */
  saveRecord?: (items: RelinkItem[]) => Promise<string>;
  onProgress?: (message: string) => void;
}

export interface RelinkResult {
  driveFiles: number;
  noChecksum: number;
  matched: number;
  updated: number;
  alreadyDrive: number;
  notInIndex: number;
  missingAlbums: string[];
  recordPath?: string;
}

const BATCH = 100;

/** Switches indexed local photos to their Google Drive copy by SHA-256. It never downloads or re-analyses a file. */
export async function relinkImages(images: DriveImageRef[], options: RelinkOptions): Promise<RelinkResult> {
  const { cloudflareClient, albums, apply = false, saveRecord, onProgress } = options;

  const wanted = albums && albums.length > 0 ? new Set(albums) : undefined;
  const seenAlbums = new Set<string>();
  const items: RelinkItem[] = [];
  const hashes = new Set<string>();
  let driveFiles = 0;
  let noChecksum = 0;
  for (const image of images) {
    const album = albumFromDrivePath(image.folderPath);
    if (wanted && !wanted.has(album)) continue;
    seenAlbums.add(album);
    driveFiles++;
    if (!image.sha256) {
      noChecksum++;
      continue;
    }
    if (hashes.has(image.sha256)) continue;
    hashes.add(image.sha256);
    items.push({ hash: image.sha256, driveFileId: image.id });
  }

  const result: RelinkResult = {
    driveFiles,
    noChecksum,
    matched: 0,
    updated: 0,
    alreadyDrive: 0,
    notInIndex: 0,
    missingAlbums: [...(wanted ?? [])].filter((name) => !seenAlbums.has(name)),
  };

  if (apply && saveRecord) result.recordPath = await saveRecord(items);

  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    const r = await cloudflareClient.relinkPhotos(batch, !apply);
    result.matched += r.matched;
    result.updated += r.updated;
    result.alreadyDrive += r.alreadyDrive;
    onProgress?.(`${Math.min(i + BATCH, items.length)} of ${items.length} checked`);
  }
  result.notInIndex = items.length - result.matched - result.alreadyDrive;
  return result;
}

export function parseRelinkArgs(args: string[]): {
  folder?: string;
  exclude: string[];
  albums: string[];
  apply: boolean;
  error?: string;
} {
  const out = { exclude: [] as string[], albums: [] as string[], apply: false } as ReturnType<typeof parseRelinkArgs>;
  let folders = 0;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--exclude' || a === '--album') {
      const value = (args[++i] ?? '').trim();
      if (!value) return { ...out, error: `${a} needs a value` };
      (a === '--exclude' ? out.exclude : out.albums).push(value);
    } else if (a === '--folder') {
      const id = parseDriveFolderRef(args[++i] ?? '');
      if (!id) return { ...out, error: `--folder needs a Drive folder id or URL (got "${args[i] ?? ''}")` };
      if (++folders > 1) return { ...out, error: 'Use one --folder only' };
      out.folder = id;
    } else {
      return { ...out, error: `Unknown argument: ${a}` };
    }
  }
  if (!out.folder && !out.error) out.error = '--folder <id-or-url> is required';
  return out;
}

export function formatRelink(result: RelinkResult, apply: boolean): string[] {
  const lines = [
    apply ? 'Relink applied.' : 'Dry run: nothing was written. Add --apply to switch the photos.',
    `Drive files checked:      ${result.driveFiles}`,
    `No checksum (skipped):    ${result.noChecksum}`,
    `Matched, local in index:  ${result.matched}`,
    `Switched to Drive:        ${result.updated}`,
    `Already from Drive:       ${result.alreadyDrive}`,
    `Not in the index:         ${result.notInIndex}`,
  ];
  if (result.missingAlbums.length > 0) lines.push(`No Drive files found for: ${result.missingAlbums.join(', ')}`);
  if (result.recordPath) lines.push(`Record of what was sent:  ${result.recordPath}`);
  return lines;
}

/** Saves the list to agent/.index-state (git-ignored) so a relink can be traced or reversed by hand. */
export async function saveRelinkRecord(items: RelinkItem[], dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `relink-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(file, JSON.stringify(items));
  return file;
}
