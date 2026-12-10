import { PALETTE_VERSION } from '../../shared/colors';
import { backfillColors } from './backfillColors';
import { CloudflareClient } from './cloudflareClient';
import { loadConfig } from './config';
import { parseSpeciesArgs } from './species/args';

export interface BackfillColorsCliDeps {
  cloudflareClient: Pick<CloudflareClient, 'colorsSummary' | 'colorsPending' | 'ingestColors' | 'downloadThumbnail'>;
  backfill: typeof backfillColors;
}

/**
 * `backfill-colors [--list] [--dry-run] [--album <name>]... [--limit <n>]`: finds the dominant colors of indexed
 * photos from their stored thumbnails. `--list` shows how many photos for each album still need colors.
 */
export async function runBackfillColors(args: string[], deps?: BackfillColorsCliDeps): Promise<number> {
  // The same flags as backfill-species.
  const parsed = parseSpeciesArgs(args);
  if ('error' in parsed) {
    console.error(`Error: ${parsed.error}`);
    return 1;
  }
  try {
    const d = deps ?? { cloudflareClient: new CloudflareClient(loadConfig()), backfill: backfillColors };
    if (parsed.list) {
      const albums = await d.cloudflareClient.colorsSummary(PALETTE_VERSION);
      let pending = 0;
      for (const a of albums) {
        pending += a.pending;
        console.log(`${(a.album ?? '(no album)').padEnd(50)} ${a.pending} of ${a.total} to do`);
      }
      console.log(`${pending} photo${pending === 1 ? '' : 's'} need colors (method version ${PALETTE_VERSION})`);
      return 0;
    }
    const result = await d.backfill({
      cloudflareClient: d.cloudflareClient,
      albums: parsed.albums,
      limit: parsed.limit,
      dryRun: parsed.dryRun,
      onProgress: (message) => console.log(message),
    });
    console.log(
      `Done${parsed.dryRun ? ' (dry run, nothing written)' : ''}. Pending: ${result.total}, Done: ${result.done}, No thumbnail: ${result.noThumbnail}, Not indexed: ${result.notIndexed}, Failed: ${result.failed}`
    );
    return result.failed > 0 ? 1 : 0;
  } catch (error) {
    console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}
