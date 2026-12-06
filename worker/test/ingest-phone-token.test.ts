import { env, SELF } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const mutableEnv = env as { INGEST_TOKEN_PHONE?: string; INGEST_TOKEN_PHONE_NEXT?: string };

function call(method: string, path: string, token: string, body: unknown = {}) {
  return SELF.fetch(`https://example.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body),
  });
}

describe('phone ingest token', () => {
  beforeEach(() => {
    mutableEnv.INGEST_TOKEN_PHONE = 'phone-a';
    mutableEnv.INGEST_TOKEN_PHONE_NEXT = 'phone-b';
  });
  afterEach(() => {
    delete mutableEnv.INGEST_TOKEN_PHONE;
    delete mutableEnv.INGEST_TOKEN_PHONE_NEXT;
  });

  it('phone token works on check-hashes', async () => {
    const res = await call('POST', '/ingest/check-hashes', 'phone-a', { hashes: ['x'] });
    expect(res.status).toBe(200);
  });

  it('next phone token works on photo', async () => {
    const res = await call('POST', '/ingest/photo', 'phone-b');
    expect(res.status).not.toBe(401);
  });

  it('phone token works on the thumbnail route for any hash', async () => {
    const res = await call('PUT', '/ingest/thumbnail/abc123', 'phone-a');
    expect(res.status).not.toBe(401);
  });

  it('phone token gives 401 on /ingest/known-people and /ingest/faces/embeddings', async () => {
    expect((await call('POST', '/ingest/known-people', 'phone-a')).status).toBe(401);
    expect((await call('POST', '/ingest/faces/embeddings', 'phone-b')).status).toBe(401);
    expect((await call('GET', '/ingest/thumbnail/abc123', 'phone-a')).status).toBe(401);
  });

  it('empty phone secret never matches an empty bearer', async () => {
    delete mutableEnv.INGEST_TOKEN_PHONE;
    delete mutableEnv.INGEST_TOKEN_PHONE_NEXT;
    const res = await SELF.fetch('https://example.com/ingest/check-hashes', {
      method: 'POST',
      headers: { Authorization: 'Bearer ', 'Content-Type': 'application/json' },
      body: JSON.stringify({ hashes: [] }),
    });
    expect(res.status).toBe(401);
    expect((await call('POST', '/ingest/check-hashes', 'phone-a')).status).toBe(401);
  });

  it('agent token still works everywhere', async () => {
    expect((await call('POST', '/ingest/check-hashes', env.INGEST_TOKEN, { hashes: [] })).status).toBe(200);
    expect((await call('POST', '/ingest/known-people', env.INGEST_TOKEN)).status).not.toBe(401);
    expect((await call('POST', '/ingest/faces/embeddings', env.INGEST_TOKEN)).status).not.toBe(401);
  });
});
