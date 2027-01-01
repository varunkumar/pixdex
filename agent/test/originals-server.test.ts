import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { get } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOriginalsServer } from '../src/originals/server';
import type { AgentConfig } from '../src/config';

const config: AgentConfig = {
  CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev',
  INGEST_TOKEN: 'secret-token',
  OLLAMA_BASE_URL: 'http://localhost:11434',
  OLLAMA_MODEL: 'qwen3.5:27b-mlx',
  ORIGINALS_PORT: 8787,
  ORIGINALS_TOKEN: 'originals-secret',
  READ_TOKEN: 'the-read-token',
  OWNER_EMAIL: 'owner@example.com',
};

const AUTH = { Authorization: 'Bearer originals-secret' };

describe('originals server', () => {
  let dir: string;
  let filePath: string;
  let baseUrl: string;
  let server: ReturnType<typeof createOriginalsServer>;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'pixdex-originals-'));
    filePath = path.join(dir, 'photo.jpg');
    await writeFile(filePath, 'fake jpeg bytes');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await new Promise((resolve) => server.close(resolve));
  });

  async function start(deps: Parameters<typeof createOriginalsServer>[1] = {}) {
    server = createOriginalsServer(config, deps);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  }

  it('streams the file for a known local photo with a valid token', async () => {
    await start({ fetchIndexedPhoto: vi.fn().mockResolvedValue({ source: 'local', path: filePath }) });

    const response = await fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('fake jpeg bytes');
  });

  it('reports a transfer when it starts and when it ends', async () => {
    const onTransfers = vi.fn();
    await start({ fetchIndexedPhoto: vi.fn().mockResolvedValue({ source: 'local', path: filePath }), onTransfers });

    await (await fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH })).text();

    await vi.waitFor(() => expect(onTransfers.mock.calls).toEqual([[1], [0]]));
  });

  it('reports no transfer for a photo that it does not send', async () => {
    const onTransfers = vi.fn();
    await start({ fetchIndexedPhoto: vi.fn().mockResolvedValue(null), onTransfers });

    await fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH });

    expect(onTransfers).not.toHaveBeenCalled();
  });

  it('looks the photo up as the configured owner (read token plus OWNER_EMAIL)', async () => {
    const lookup = vi.fn().mockResolvedValue({ source: 'local', path: filePath });
    await start({ fetchIndexedPhoto: lookup });

    await fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH });

    expect(lookup).toHaveBeenCalledWith(
      'https://example.workers.dev',
      'photo-1',
      'the-read-token',
      undefined,
      'owner@example.com'
    );
  });

  it('rejects a missing or wrong token', async () => {
    await start({ fetchIndexedPhoto: vi.fn() });
    const response = await fetch(`${baseUrl}/originals/photo-1`, { headers: { Authorization: 'Bearer wrong' } });
    expect(response.status).toBe(401);
  });

  it('streams a Drive-sourced photo through the Drive client', async () => {
    const openDriveFile = vi.fn().mockResolvedValue({
      stream: Readable.from([Buffer.from('drive bytes')]),
      contentType: 'image/jpeg',
      contentLength: 11,
    });
    await start({
      fetchIndexedPhoto: vi.fn().mockResolvedValue({ source: 'google_drive', path: null, driveFileId: 'f1' }),
      openDriveFile,
    });
    const response = await fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(await response.text()).toBe('drive bytes');
    expect(openDriveFile).toHaveBeenCalledWith(config, 'f1');
  });

  it('returns 404 for a Drive photo without a file id', async () => {
    await start({ fetchIndexedPhoto: vi.fn().mockResolvedValue({ source: 'google_drive', path: null, driveFileId: null }) });
    const response = await fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH });
    expect(response.status).toBe(404);
  });

  it('returns 404 when Drive cannot open the file', async () => {
    await start({
      fetchIndexedPhoto: vi.fn().mockResolvedValue({ source: 'google_drive', path: null, driveFileId: 'f1' }),
      openDriveFile: vi.fn().mockRejectedValue(new Error('boom')),
    });
    const response = await fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH });
    expect(response.status).toBe(404);
  });

  it('returns 404 when the file no longer exists on disk', async () => {
    await start({
      fetchIndexedPhoto: vi.fn().mockResolvedValue({ source: 'local', path: path.join(dir, 'missing.jpg') }),
    });
    const response = await fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH });
    expect(response.status).toBe(404);
  });

  it('does not crash the server when the file errors while streaming after headers are already committed', async () => {
    // access()/stat() only check existence, not readability, so a file that loses its read
    // permission after being stat-ed (but before the read stream actually opens it) reproduces
    // the same class of failure as a mid-request delete: the stream's 'error' event fires after
    // res.writeHead(200, ...) has already run. This test is skipped when running as root, since
    // root bypasses file permission checks and the read would then unexpectedly succeed.
    if (process.getuid && process.getuid() === 0) {
      return;
    }

    const restrictedPath = path.join(dir, 'restricted.jpg');
    await writeFile(restrictedPath, 'fake jpeg bytes');
    await chmod(restrictedPath, 0o000);

    await start({
      fetchIndexedPhoto: vi
        .fn()
        .mockResolvedValueOnce({ source: 'local', path: restrictedPath })
        .mockResolvedValueOnce({ source: 'local', path: filePath }),
    });

    // The first request's stream errors before any bytes are flushed, so the connection is
    // destroyed and the fetch itself rejects rather than resolving with a body.
    await expect(fetch(`${baseUrl}/originals/photo-1`, { headers: AUTH })).rejects.toBeTruthy();

    // Crucially, the server process must still be alive and able to serve further requests.
    const response = await fetch(`${baseUrl}/originals/photo-2`, { headers: AUTH });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('fake jpeg bytes');

    await chmod(restrictedPath, 0o600);
  });

  it('answers a malformed request target with 404 and stays up', async () => {
    await start({ fetchIndexedPhoto: vi.fn() });
    const { port } = server.address() as AddressInfo;

    const status = await new Promise<number>((resolve, reject) => {
      get({ host: '127.0.0.1', port, path: '//[' }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on('error', reject);
    });

    expect(status).toBe(404);
  });

  it('returns 404 for an unrecognized path shape', async () => {
    await start({ fetchIndexedPhoto: vi.fn() });
    const response = await fetch(`${baseUrl}/not-originals/photo-1`);
    expect(response.status).toBe(404);
  });
});
