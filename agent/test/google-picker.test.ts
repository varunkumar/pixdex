import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPickerClient, waitForSelection, type PickerClient } from '../src/google/picker';

const token = async () => 'access';
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const item = (id: string) => ({
  id,
  type: 'PHOTO',
  mediaFile: { filename: `${id}.HEIC`, baseUrl: `https://lh3.example/${id}` },
});

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'picker-test-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('createPickerClient', () => {
  it('creates a session and reads the polling times', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      json({ id: 's1', pickerUri: 'https://photos.example/pick', pollingConfig: { pollInterval: '3s', timeoutIn: '60s' } })
    );
    const session = await createPickerClient(token, fetchImpl).createSession();

    expect(session).toEqual({ id: 's1', pickerUri: 'https://photos.example/pick', pollMs: 3000, timeoutMs: 60000 });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://photospicker.googleapis.com/v1/sessions');
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe('Bearer access');
    expect(JSON.parse(init.body)).toEqual({ pickingConfig: { maxItemCount: '500' } });
  });

  it('lists the items of all pages', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ mediaItems: [item('a')], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(json({ mediaItems: [item('b')] }));

    const items = await createPickerClient(token, fetchImpl).listItems('s1');

    expect(items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(items[0]).toEqual({ id: 'a', type: 'PHOTO', filename: 'a.HEIC', baseUrl: 'https://lh3.example/a' });
    expect(fetchImpl.mock.calls[1][0]).toContain('pageToken=p2');
  });

  it('downloads the =d bytes with the token', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bytes', { status: 200 }));
    const destination = path.join(dir, 'a.jpg');

    await createPickerClient(token, fetchImpl).download('https://lh3.example/a', destination, 100);

    expect(fetchImpl.mock.calls[0][0]).toBe('https://lh3.example/a=d');
    expect(await readFile(destination, 'utf-8')).toBe('bytes');
  });

  it('throws on an HTTP error and creates no file', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('no', { status: 403 }));

    await expect(
      createPickerClient(token, fetchImpl).download('https://lh3.example/a', path.join(dir, 'a.jpg'), 100)
    ).rejects.toThrow(/403/);
    expect(await readdir(dir)).toEqual([]);
  });

  it('waits and downloads again after status 429', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(new Response('bytes', { status: 200 }));
    const sleep = vi.fn(async () => {});
    const destination = path.join(dir, 'a.jpg');

    await createPickerClient(token, fetchImpl, { sleep }).download('https://lh3.example/a', destination, 100);

    expect(sleep.mock.calls).toEqual([[5000], [10000]]);
    expect(await readFile(destination, 'utf-8')).toBe('bytes');
  });

  it('stops after 5 downloads with status 429', async () => {
    const fetchImpl = vi.fn(async () => new Response('slow down', { status: 429 }));

    await expect(
      createPickerClient(token, fetchImpl, { sleep: async () => {} }).download(
        'https://lh3.example/a',
        path.join(dir, 'a.jpg'),
        100
      )
    ).rejects.toThrow(/429/);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it('keeps the capture time of a photo', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(json({ mediaItems: [{ ...item('a'), createTime: '2026-05-29T10:02:11.5Z' }] }));

    const [first] = await createPickerClient(token, fetchImpl).listItems('s1');

    expect(first.createTime).toBe('2026-05-29T10:02:11.5Z');
  });

  it('throws for a body over the size limit and leaves no file', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('x'.repeat(200), { status: 200 }));

    await expect(
      createPickerClient(token, fetchImpl).download('https://lh3.example/a', path.join(dir, 'a.jpg'), 100)
    ).rejects.toThrow(/size limit/);
    expect(await readdir(dir)).toEqual([]);
  });
});

describe('waitForSelection', () => {
  const session = { id: 's1', pickerUri: 'u', pollMs: 1000, timeoutMs: 3000 };

  it('returns true when the selection is done', async () => {
    const isSelectionDone = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const client = { isSelectionDone } as unknown as PickerClient;

    await expect(waitForSelection(client, session, async () => {}, () => 0)).resolves.toBe(true);
    expect(isSelectionDone).toHaveBeenCalledTimes(2);
  });

  it('returns false after the timeout', async () => {
    let time = 0;
    const client = { isSelectionDone: vi.fn().mockResolvedValue(false) } as unknown as PickerClient;
    const sleep = async (ms: number) => {
      time += ms;
    };

    await expect(waitForSelection(client, session, sleep, () => time)).resolves.toBe(false);
    expect(time).toBe(3000);
  });

  it('continues after a failed poll, so a network error does not lose the selection', async () => {
    const isSelectionDone = vi.fn().mockRejectedValueOnce(new Error('fetch failed')).mockResolvedValueOnce(true);
    const client = { isSelectionDone } as unknown as PickerClient;

    await expect(waitForSelection(client, session, async () => {}, () => 0)).resolves.toBe(true);
  });

  it('stops after 10 failed polls in a row', async () => {
    const isSelectionDone = vi.fn().mockRejectedValue(new Error('status 403'));
    const client = { isSelectionDone } as unknown as PickerClient;

    await expect(waitForSelection(client, session, async () => {}, () => 0)).rejects.toThrow('status 403');
    expect(isSelectionDone).toHaveBeenCalledTimes(10);
  });

  it('does not repeat a rejected login', async () => {
    const isSelectionDone = vi.fn().mockRejectedValue(new Error('invalid_grant'));
    const client = { isSelectionDone } as unknown as PickerClient;

    await expect(waitForSelection(client, session, async () => {}, () => 0)).rejects.toThrow('invalid_grant');
    expect(isSelectionDone).toHaveBeenCalledTimes(1);
  });
});
