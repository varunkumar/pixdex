import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '../src/config';
import type { DriveFilesClient } from '../src/google/driveFiles';
import { indexGoogleDriveFolder } from '../src/google/indexGoogleDriveFolder';

const config: AgentConfig = {
  CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev',
  INGEST_TOKEN: 'secret-token',
  OWNER_EMAIL: 'owner@example.com',
  OLLAMA_BASE_URL: 'http://localhost:11434',
  OLLAMA_MODEL: 'm',
  ORIGINALS_PORT: 8787,
};

const SAMPLE_RESPONSE = 'SUBJECTS: leopard\n\nTAGS: leopard\n\nDESCRIPTION: A leopard.';
const FOLDER = 'application/vnd.google-apps.folder';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Distinct backgrounds give distinct content hashes. */
async function jpegs(count: number): Promise<Buffer[]> {
  return Promise.all(
    Array.from({ length: count }, (_, i) =>
      sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 40 * i + 10, g: 80, b: 120 } } })
        .jpeg()
        .toBuffer()
    )
  );
}

/** A flat Drive folder; file `p<i>.jpg` holds `contents[i]`. */
function drive(contents: Buffer[]): DriveFilesClient {
  return {
    list: vi.fn().mockResolvedValue({
      data: { files: contents.map((_, i) => ({ id: `p${i}`, name: `p${i}.jpg`, mimeType: 'image/jpeg' })) },
    }),
    get: vi.fn().mockImplementation(async ({ fileId }: { fileId: string }) => ({
      data: Readable.from([contents[Number(fileId.slice(1))]]),
    })),
  };
}

const cloudflare = () => ({
  checkHashes: vi.fn().mockImplementation(async () => {
    await pause(20);
    return new Set<string>();
  }),
  uploadThumbnail: vi.fn().mockResolvedValue(undefined),
  ingestPhoto: vi.fn().mockResolvedValue(undefined),
});

const instantModel = () => ({ chat: vi.fn().mockResolvedValue(SAMPLE_RESPONSE) });

/** A model whose analysis call (`think: true`) stays open until the test lets it go. */
function gatedModel() {
  const held: Array<() => void> = [];
  let open = false;
  let highest = 0;
  return {
    chat: vi.fn().mockImplementation(async (_messages: unknown, options?: { think?: boolean | 'low' }) => {
      if (options?.think === true && !open) {
        await new Promise<void>((resolve) => {
          held.push(resolve);
          highest = Math.max(highest, held.length);
        });
      }
      return SAMPLE_RESPONSE;
    }),
    held,
    highest: () => highest,
    releaseOne: () => held.shift()?.(),
    releaseAll: () => {
      open = true;
      held.splice(0).forEach((resolve) => resolve());
    },
  };
}

describe('indexGoogleDriveFolder with several photos in progress', () => {
  let tempRoot: string;

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), 'pixdex-drive-parallel-'));
  });

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true });
  });

  const run = (driveClient: DriveFilesClient, cloudflareClient: unknown, ollamaClient: unknown, parallel?: number) =>
    indexGoogleDriveFolder(driveClient, 'root', 'Kanha 2026', {
      cloudflareClient: cloudflareClient as any,
      ollamaClient: ollamaClient as any,
      config: { ...config, INDEX_PARALLEL: parallel },
      tempDir: tempRoot,
      retry: { sleep: async () => {} },
    });

  it('keeps INDEX_PARALLEL photos in progress and downloads as many ahead', async () => {
    const model = gatedModel();
    const running = run(drive(await jpegs(6)), cloudflare(), model, 2);

    await vi.waitFor(() => expect(model.held).toHaveLength(2));
    await vi.waitFor(async () => expect(await readdir(tempRoot)).toHaveLength(4));
    await pause(100);
    expect(model.held).toHaveLength(2);
    expect(await readdir(tempRoot)).toHaveLength(4);

    model.releaseOne();
    await vi.waitFor(() => expect(model.held).toHaveLength(2));
    await vi.waitFor(async () => expect(await readdir(tempRoot)).toHaveLength(4));
    await pause(100);
    expect(await readdir(tempRoot)).toHaveLength(4);

    model.releaseAll();
    expect(await running).toEqual({ total: 6, indexed: 6, skipped: 0, failed: 0 });
    expect(model.highest()).toBe(2);
    expect(await readdir(tempRoot)).toHaveLength(0);
  });

  it('processes one photo at a time and downloads one ahead by default', async () => {
    const model = gatedModel();
    const running = run(drive(await jpegs(3)), cloudflare(), model);

    await vi.waitFor(() => expect(model.held).toHaveLength(1));
    await vi.waitFor(async () => expect(await readdir(tempRoot)).toHaveLength(2));
    await pause(100);
    expect(model.held).toHaveLength(1);
    expect(await readdir(tempRoot)).toHaveLength(2);

    model.releaseAll();
    expect((await running).indexed).toBe(3);
    expect(model.highest()).toBe(1);
  });

  it('indexes one of two identical files that are in progress together', async () => {
    const [same] = await jpegs(1);
    const cloudflareClient = cloudflare();

    const result = await run(drive([same, same]), cloudflareClient, instantModel(), 2);

    expect(result).toEqual({ total: 2, indexed: 1, skipped: 1, failed: 0 });
    expect(cloudflareClient.ingestPhoto).toHaveBeenCalledTimes(1);
  });

  it('carries on when one of the parallel photos fails', async () => {
    const contents = await jpegs(3);
    const driveClient = drive(contents);
    driveClient.get = vi.fn().mockImplementation(async ({ fileId }: { fileId: string }) => {
      if (fileId === 'p1') throw new Error('download broke');
      return { data: Readable.from([contents[Number(fileId.slice(1))]]) };
    });

    const result = await run(driveClient, cloudflare(), instantModel(), 2);

    expect(result).toEqual({ total: 3, indexed: 2, skipped: 0, failed: 1 });
    expect(await readdir(tempRoot)).toHaveLength(0);
  });

  it('finishes photos in progress before a checkHashes error leaves', async () => {
    const [first, second, third] = await jpegs(3);
    const contents: Record<string, Buffer> = { a1: first, a2: second, b1: third };
    const file = (id: string) => ({
      id,
      name: `${id}.jpg`,
      mimeType: 'image/jpeg',
      sha256Checksum: createHash('sha256').update(contents[id]).digest('hex'),
    });
    const model = gatedModel();
    // Folder B is listed late, so its photo is in a second hash batch.
    let listB!: () => void;
    const bListed = new Promise<void>((resolve) => (listB = resolve));
    const driveClient: DriveFilesClient = {
      list: vi.fn().mockImplementation(async ({ q }: { q: string }) => {
        if (q.startsWith("'root'")) {
          return { data: { files: ['A', 'B'].map((id) => ({ id, name: id, mimeType: FOLDER })) } };
        }
        if (q.startsWith("'A'")) return { data: { files: [file('a1'), file('a2')] } };
        await bListed;
        return { data: { files: [file('b1')] } };
      }),
      get: vi.fn().mockImplementation(async ({ fileId }: { fileId: string }) => ({
        data: Readable.from([contents[fileId]]),
      })),
    };
    const cloudflareClient = cloudflare();
    cloudflareClient.checkHashes.mockResolvedValueOnce(new Set()).mockRejectedValueOnce(new Error('worker down'));

    let settled = false;
    const running = run(driveClient, cloudflareClient, model, 2).finally(() => (settled = true));
    const rejected = expect(running).rejects.toThrow('worker down');

    await vi.waitFor(() => expect(model.held).toHaveLength(2));
    listB();
    await vi.waitFor(() => expect(cloudflareClient.checkHashes).toHaveBeenCalledTimes(2));
    await pause(100);
    expect(settled).toBe(false);

    model.releaseAll();
    await rejected;
    expect(cloudflareClient.ingestPhoto).toHaveBeenCalledTimes(2);
    expect(await readdir(tempRoot)).toHaveLength(0);
  });
});
