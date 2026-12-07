import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { isInvalidGrant } from './auth';
import { withDriveRetry, type RetryOptions } from './driveFiles';

const API = 'https://photospicker.googleapis.com/v1';
const MAX_ITEMS = '500';

export interface PickedItem {
  id: string;
  type: string;
  filename: string;
  baseUrl: string;
  /** The capture time, UTC. */
  createTime?: string;
}

export interface PickerSession {
  id: string;
  pickerUri: string;
  pollMs: number;
  timeoutMs: number;
}

export interface PickerClient {
  createSession(): Promise<PickerSession>;
  isSelectionDone(sessionId: string): Promise<boolean>;
  listItems(sessionId: string): Promise<PickedItem[]>;
  download(baseUrl: string, destination: string, maxBytes: number): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;
}

interface RawItem {
  id: string;
  type: string;
  createTime?: string;
  mediaFile?: { filename?: string; baseUrl?: string };
}

/** The API sends durations as "5s". */
function milliseconds(duration: string | undefined, fallback: number): number {
  const seconds = Number.parseFloat(duration ?? '');
  return seconds > 0 ? seconds * 1000 : fallback;
}

export function createPickerClient(
  accessToken: () => Promise<string>,
  fetchImpl: typeof fetch = fetch,
  retry: RetryOptions = {}
): PickerClient {
  async function request(call: string, url: string, init: { method?: string; body?: string } = {}) {
    const response = await fetchImpl(url, {
      ...init,
      headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    });
    if (!response.ok) {
      const message = `Google Photos ${call} failed with status ${response.status}`;
      throw Object.assign(new Error(message), { status: response.status });
    }
    return response;
  }
  const session = (id: string) => `${API}/sessions/${encodeURIComponent(id)}`;

  return {
    async createSession() {
      const response = await request('create session', `${API}/sessions`, {
        method: 'POST',
        body: JSON.stringify({ pickingConfig: { maxItemCount: MAX_ITEMS } }),
      });
      const body = (await response.json()) as {
        id: string;
        pickerUri: string;
        pollingConfig?: { pollInterval?: string; timeoutIn?: string };
      };
      return {
        id: body.id,
        pickerUri: body.pickerUri,
        pollMs: milliseconds(body.pollingConfig?.pollInterval, 5000),
        timeoutMs: milliseconds(body.pollingConfig?.timeoutIn, 10 * 60 * 1000),
      };
    },

    async isSelectionDone(sessionId) {
      const response = await request('get session', session(sessionId));
      return Boolean(((await response.json()) as { mediaItemsSet?: boolean }).mediaItemsSet);
    },

    async listItems(sessionId) {
      const items: PickedItem[] = [];
      let pageToken = '';
      do {
        const query = new URLSearchParams({ sessionId, pageSize: '100', ...(pageToken && { pageToken }) });
        const response = await request('list items', `${API}/mediaItems?${query}`);
        const page = (await response.json()) as { mediaItems?: RawItem[]; nextPageToken?: string };
        for (const raw of page.mediaItems ?? []) {
          items.push({
            id: raw.id,
            type: raw.type,
            filename: raw.mediaFile?.filename ?? raw.id,
            baseUrl: raw.mediaFile?.baseUrl ?? '',
            ...(raw.createTime && { createTime: raw.createTime }),
          });
        }
        pageToken = page.nextPageToken ?? '';
      } while (pageToken);
      return items;
    },

    async download(baseUrl, destination, maxBytes) {
      // Google answers 429 when there are many downloads. Waits: 5, 10, 20 and 30 seconds.
      const response = await withDriveRetry(() => request('download', `${baseUrl}=d`), { baseDelayMs: 5000, ...retry });
      if (!response.body) throw new Error('Google Photos download has no body');
      let received = 0;
      const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          received += chunk.length;
          if (received > maxBytes) done(new Error(`Photo is over the staging size limit of ${maxBytes} bytes`));
          else done(null, chunk);
        },
      });
      try {
        await pipeline(Readable.fromWeb(response.body as ReadableStream), limit, createWriteStream(destination));
      } catch (error) {
        await rm(destination, { force: true });
        throw error;
      }
    },

    async deleteSession(sessionId) {
      await request('delete session', session(sessionId), { method: 'DELETE' });
    },
  };
}

// The user can need many minutes to select, so one network error must not end the wait.
const MAX_FAILED_POLLS = 10;

/** Polls until the user finishes the selection. False when the session times out. */
export async function waitForSelection(
  client: PickerClient,
  session: PickerSession,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => number = Date.now
): Promise<boolean> {
  const deadline = now() + session.timeoutMs;
  let failed = 0;
  while (now() < deadline) {
    try {
      if (await client.isSelectionDone(session.id)) return true;
      failed = 0;
    } catch (error) {
      if (isInvalidGrant(error) || ++failed >= MAX_FAILED_POLLS) throw error;
    }
    await sleep(session.pollMs);
  }
  return false;
}
