import { describe, expect, it, vi } from 'vitest';
import { backfillColors } from '../src/backfillColors';

const item = (h: string) => ({ contentHash: h, album: 'A', filename: `${h}.jpg` });
const red = { version: 1, colors: [{ name: 'red', hex: '#DC1E1E', share: 100 }] };

function client(pages: { items: ReturnType<typeof item>[]; nextCursor: number | null }[], thumbs: Record<string, Buffer | null | Error>) {
  let call = 0;
  return {
    colorsPending: vi.fn(async () => pages[call++] ?? { items: [], nextCursor: null }),
    ingestColors: vi.fn(async (_v: number, photos: unknown[]) => ({ updated: photos.length, unknown: 0 })),
    downloadThumbnail: vi.fn(async (h: string) => {
      const t = thumbs[h];
      if (t instanceof Error) throw t;
      return t ?? null;
    }),
  };
}

describe('backfillColors', () => {
  it('follows the cursor, stores colors in one batch and counts missing thumbnails', async () => {
    const c = client([{ items: [item('a'), item('b')], nextCursor: 2 }, { items: [item('c')], nextCursor: null }], {
      a: Buffer.from('a'), b: null, c: Buffer.from('c'),
    });
    const r = await backfillColors({ cloudflareClient: c, palette: async () => red });
    expect(r).toEqual({ total: 3, done: 2, noThumbnail: 1, notIndexed: 0, failed: 0 });
    expect(c.colorsPending).toHaveBeenNthCalledWith(2, 1, { cursor: 2, album: undefined });
    expect(c.ingestColors).toHaveBeenCalledOnce();
    expect(c.ingestColors.mock.calls[0][1].map((p: any) => p.contentHash)).toEqual(['a', 'c']);
  });

  it('a dry run writes nothing; --limit stops early', async () => {
    const c = client([{ items: [item('a'), item('b'), item('c')], nextCursor: 3 }], { a: Buffer.from('a'), b: Buffer.from('b'), c: Buffer.from('c') });
    const r = await backfillColors({ cloudflareClient: c, palette: async () => red, dryRun: true, limit: 2 });
    expect(r.total).toBe(2);
    expect(c.colorsPending).toHaveBeenCalledOnce();
    expect(c.ingestColors).not.toHaveBeenCalled();
  });

  it('stops after 5 failures in a row and keeps what was done', async () => {
    const thumbs: Record<string, Buffer | Error> = {};
    const items = [];
    for (let i = 0; i < 8; i++) thumbs[`k${i}`] = Buffer.from('x');
    items.push(...Object.keys(thumbs).map(item));
    for (let i = 0; i < 8; i++) {
      thumbs[`e${i}`] = new Error('down');
      items.push(item(`e${i}`));
    }
    const c = client([{ items, nextCursor: null }], thumbs);
    await expect(backfillColors({ cloudflareClient: c, palette: async () => red })).rejects.toThrow(/5 times in a row/);
    expect(c.ingestColors).toHaveBeenCalledOnce();
  });
});
