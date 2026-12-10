import type { CloudflareClient } from './cloudflareClient';
import { PALETTE_VERSION } from '../../shared/colors';
import { paletteFromImage, type PalettePayload } from './colors';

export interface BackfillColorsResult {
  total: number;
  done: number;
  /** Photos with no stored thumbnail (404). They stay pending. */
  noThumbnail: number;
  /** Photos the Worker no longer knows by content hash. */
  notIndexed: number;
  failed: number;
}

const BATCH = 100;
const PARALLEL = 8;
const MAX_CONSECUTIVE_FAILURES = 5;

/**
 * Finds the dominant colors of photos that are already indexed, from their stored thumbnails, so it needs no
 * original and works for every source. The Worker says which photos need colors (none yet, or from an older
 * method version); a re-run only does what is left. Results are written in batches of 100.
 */
export async function backfillColors(deps: {
  cloudflareClient: Pick<CloudflareClient, 'colorsPending' | 'ingestColors' | 'downloadThumbnail'>;
  albums?: string[];
  limit?: number;
  dryRun?: boolean;
  palette?: (image: Buffer) => Promise<PalettePayload>;
  onProgress?: (message: string) => void;
}): Promise<BackfillColorsResult> {
  const { cloudflareClient, albums, limit, dryRun, onProgress } = deps;
  const palette = deps.palette ?? paletteFromImage;
  const result: BackfillColorsResult = { total: 0, done: 0, noThumbnail: 0, notIndexed: 0, failed: 0 };
  const version = PALETTE_VERSION;
  let batch: { contentHash: string; colors: PalettePayload['colors'] }[] = [];
  const flush = async () => {
    const sent = batch;
    batch = [];
    if (sent.length === 0 || dryRun) return;
    const { unknown } = await cloudflareClient.ingestColors(version, sent);
    result.notIndexed += unknown;
  };

  let consecutiveFailures = 0;
  /** Gives false when the photo failed. */
  const handle = async (item: { contentHash: string; album: string | null; filename: string }): Promise<boolean> => {
    const label = item.album ? `${item.album} / ${item.filename}` : item.filename;
    try {
      const image = await cloudflareClient.downloadThumbnail(item.contentHash);
      if (!image) {
        result.noThumbnail++;
        return true;
      }
      const p = await palette(image);
      result.done++;
      batch.push({ contentHash: item.contentHash, colors: p.colors });
      onProgress?.(`${dryRun ? 'Would store' : 'Colors'} (${p.colors.map((c) => `${c.name} ${c.share}%`).join(', ') || 'none'}): ${label}`);
      return true;
    } catch (error) {
      result.failed++;
      onProgress?.(`Failed: ${label} (${error instanceof Error ? error.message : String(error)})`);
      return false;
    }
  };

  const limited = () => limit !== undefined && result.total >= limit;
  for (const album of albums && albums.length > 0 ? albums : [undefined]) {
    let cursor: number | undefined;
    do {
      const page = await cloudflareClient.colorsPending(version, { cursor, album });
      const items = page.items.slice(0, limit === undefined ? undefined : Math.max(0, limit - result.total));
      result.total += items.length;
      for (let i = 0; i < items.length; i += PARALLEL) {
        const ok = await Promise.all(items.slice(i, i + PARALLEL).map(handle));
        // The downloads run in parallel, so one success in a group resets the count.
        consecutiveFailures = ok.some(Boolean) ? 0 : consecutiveFailures + ok.length;
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          await flush();
          throw new Error(`Colors failed ${MAX_CONSECUTIVE_FAILURES} times in a row (is the Worker reachable?)`);
        }
        if (batch.length >= BATCH) await flush();
      }
      // In a dry run nothing is written, so the same pending page would come back: always follow the cursor.
      cursor = limited() ? undefined : (page.nextCursor ?? undefined);
    } while (cursor !== undefined);
    if (limited()) break;
  }
  await flush();
  return result;
}
