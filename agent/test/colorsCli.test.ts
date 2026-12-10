import { afterEach, describe, expect, it, vi } from 'vitest';
import { runBackfillColors } from '../src/colorsCli';

describe('backfill-colors', () => {
  afterEach(() => vi.restoreAllMocks());
  const deps = () => ({
    cloudflareClient: {
      colorsSummary: vi.fn(async () => [{ album: 'A', total: 3, pending: 2 }]),
      colorsPending: vi.fn(),
      ingestColors: vi.fn(),
      downloadThumbnail: vi.fn(),
    },
    backfill: vi.fn(async () => ({ total: 1, done: 1, noThumbnail: 0, notIndexed: 0, failed: 0 })),
  });

  it('--list prints the pending count for each album', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const d = deps();
    expect(await runBackfillColors(['--list'], d)).toBe(0);
    expect(d.cloudflareClient.colorsSummary).toHaveBeenCalledWith(1);
    expect(log.mock.calls.at(-1)?.[0]).toBe('2 photos need colors (method version 1)');
  });

  it('passes the albums, limit and dry run to the backfill', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const d = deps();
    expect(await runBackfillColors(['--album', 'A', '--limit', '5', '--dry-run'], d)).toBe(0);
    expect(d.backfill).toHaveBeenCalledWith(expect.objectContaining({ albums: ['A'], limit: 5, dryRun: true }));
  });

  it('rejects an unknown flag', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await runBackfillColors(['--nope'], deps())).toBe(1);
  });
});
