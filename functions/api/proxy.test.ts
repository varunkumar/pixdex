// @vitest-environment node
// Identity tests for the Pages Function: a real RS256 Access JWT, verified
// against a stubbed team JWKS, decides the X-Viewer-Email sent to the Worker.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequestDelete, onRequestGet, onRequestPost, onRequestPut } from './[[path]]';
import { resetJwksCache } from '../_lib/access';
import { AUD, CERTS_URL, TEAM_DOMAIN, certsResponse, makeKey, signJwt, validClaims, type TestKey } from '../../test/functions/accessJwt';

const env = {
  WORKER_URL: 'https://worker.example.dev',
  READ_TOKEN: 'secret-token',
  ORIGINALS_BASE_URL: 'https://originals.example.dev',
  ORIGINALS_TOKEN: 'originals-token',
  ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
  ACCESS_AUD: AUD,
};

describe('Pages Function identity', () => {
  let key: TestKey;
  let fetchMock: ReturnType<typeof vi.fn>;
  let accessStatus: number;

  beforeAll(async () => {
    key = await makeKey('k1');
  });

  beforeEach(() => {
    resetJwksCache();
    accessStatus = 204;
    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === CERTS_URL) return certsResponse([key]);
      if (url.startsWith('https://worker.example.dev/access/photo/')) return new Response(null, { status: accessStatus });
      return new Response('{"ok":true}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  const upstreamCalls = () => fetchMock.mock.calls.filter(([url]) => String(url) !== CERTS_URL);

  async function get(path: string, email: string | null, extra: Record<string, string> = {}, e: typeof env = env) {
    const headers: Record<string, string> = { ...extra };
    if (email !== null) headers['Cf-Access-Jwt-Assertion'] = await signJwt(key, validClaims({ email }));
    return onRequestGet({ request: new Request(`https://pixdex.example.dev${path}`, { headers }), env: e });
  }

  it('returns 401 with no body detail and no upstream call when the JWT is missing', async () => {
    const res = await get('/api/albums', null);
    expect(res.status).toBe(401);
    expect(await res.text()).toBe('Unauthorized');
    expect(upstreamCalls()).toHaveLength(0);
  });

  it('returns 401 for an invalid JWT and ignores the plain Access email header', async () => {
    const res = await onRequestGet({
      request: new Request('https://pixdex.example.dev/api/albums', {
        headers: { 'Cf-Access-Jwt-Assertion': 'not.a.jwt', 'Cf-Access-Authenticated-User-Email': 'owner@example.com' },
      }),
      env,
    });
    expect(res.status).toBe(401);
    expect(upstreamCalls()).toHaveLength(0);
  });

  it('returns 401 for writes without a JWT', async () => {
    const res = await onRequestPost({
      request: new Request('https://pixdex.example.dev/api/people', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
      env,
    });
    expect(res.status).toBe(401);
    expect(upstreamCalls()).toHaveLength(0);
  });

  it.each(['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD'])('fails closed when %s is unset', async (name) => {
    const res = await get('/api/albums', 'owner@example.com', {}, { ...env, [name]: '' });
    expect(res.status).toBe(500);
    expect(upstreamCalls()).toHaveLength(0);
  });

  it('forwards the verified email and drops a spoofed X-Viewer-Email', async () => {
    const res = await get('/api/albums', ' Friend@Example.com', { 'X-Viewer-Email': 'owner@example.com' });
    expect(res.status).toBe(200);
    const [[url, init]] = upstreamCalls();
    expect(String(url)).toBe('https://worker.example.dev/albums');
    const h = new Headers(init.headers);
    expect(h.get('x-viewer-email')).toBe('friend@example.com');
    expect(h.get('authorization')).toBe('Bearer secret-token');
  });

  it('allows GET me and PUT albums/shares with the verified email', async () => {
    expect((await get('/api/me', 'friend@example.com')).status).toBe(200);
    expect(String(upstreamCalls()[0][0])).toBe('https://worker.example.dev/me');

    const res = await onRequestPut({
      request: new Request('https://pixdex.example.dev/api/albums/shares', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
          'X-Viewer-Email': 'owner@example.com',
        },
        body: '{"album":"A","emails":[]}',
      }),
      env,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const [url, init] = upstreamCalls()[1];
    expect(String(url)).toBe('https://worker.example.dev/albums/shares');
    expect(init.method).toBe('PUT');
    expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
  });

  it('forwards PUT albums/framing as JSON with the verified email', async () => {
    const body = '{"album":"A","contentHash":"h","x":20,"y":70,"zoom":1.5}';
    const res = await onRequestPut({
      request: new Request('https://pixdex.example.dev/api/albums/framing', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
          'X-Viewer-Email': 'owner@example.com',
        },
        body,
      }),
      env,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const [[url, init]] = upstreamCalls();
    expect(String(url)).toBe('https://worker.example.dev/albums/framing');
    expect(init.method).toBe('PUT');
    expect(init.body).toBe(body);
    const h = new Headers(init.headers);
    expect(h.get('content-type')).toBe('application/json');
    expect(h.get('x-viewer-email')).toBe('friend@example.com');
    expect(h.get('authorization')).toBe('Bearer secret-token');
  });

  it('forwards PUT albums/place with the verified email', async () => {
    const body = '{"album":"A","place":{"name":"P","lat":1,"lon":2}}';
    const res = await onRequestPut({
      request: new Request('https://pixdex.example.dev/api/albums/place', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
        },
        body,
      }),
      env,
    });
    expect(res.status).toBe(200);
    const [[url, init]] = upstreamCalls();
    expect(String(url)).toBe('https://worker.example.dev/albums/place');
    expect(init.body).toBe(body);
    expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
  });

  it('forwards PUT and DELETE favorites/:id with the verified email, and refuses a deeper path', async () => {
    const send = async (fn: typeof onRequestPut, method: string, path: string) =>
      fn({
        request: new Request(`https://pixdex.example.dev/api/${path}`, {
          method,
          headers: {
            'content-type': 'application/json',
            'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
            'X-Viewer-Email': 'owner@example.com',
          },
          ...(method === 'PUT' ? { body: '{}' } : {}),
        }),
        env,
      });

    expect((await send(onRequestPut, 'PUT', 'favorites/abc')).status).toBe(200);
    const [url, init] = upstreamCalls()[0];
    expect(String(url)).toBe('https://worker.example.dev/favorites/abc');
    expect(init.method).toBe('PUT');
    expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');

    expect((await send(onRequestDelete, 'DELETE', 'favorites/abc')).status).toBe(200);
    expect(upstreamCalls()[1][1].method).toBe('DELETE');

    expect((await send(onRequestPut, 'PUT', 'favorites/a/b')).status).toBe(404);
    expect(upstreamCalls()).toHaveLength(2);
  });

  it('forwards PUT species/:name/cover/framing, and refuses a GET and a deeper path', async () => {
    const send = async (fn: typeof onRequestPut | typeof onRequestGet, method: string, path: string) =>
      fn({
        request: new Request(`https://pixdex.example.dev/api/${path}`, {
          method,
          headers: {
            'content-type': 'application/json',
            'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
          },
          ...(method === 'PUT' ? { body: '{}' } : {}),
        }),
        env,
      });

    expect((await send(onRequestPut, 'PUT', 'species/Panthera%20tigris/cover/framing')).status).toBe(200);
    const [url, init] = upstreamCalls()[0];
    expect(String(url)).toBe('https://worker.example.dev/species/Panthera%20tigris/cover/framing');
    expect(init.method).toBe('PUT');
    expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');

    expect((await send(onRequestGet, 'GET', 'species/Panthera%20tigris/cover/framing')).status).toBe(404);
    expect((await send(onRequestPut, 'PUT', 'species/a/cover/framing/b')).status).toBe(404);
    expect(upstreamCalls()).toHaveLength(1);
  });

  it('forwards the journey routes, and refuses a deeper path', async () => {
    const send = async (fn: typeof onRequestPut, method: string, path: string) =>
      fn({
        request: new Request(`https://pixdex.example.dev/api/${path}`, {
          method,
          headers: {
            'content-type': 'application/json',
            'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
          },
          ...(method === 'PUT' || method === 'POST' ? { body: '{}' } : {}),
        }),
        env,
      });
    expect((await send(onRequestPost, 'POST', 'journeys')).status).toBe(200);
    expect((await send(onRequestPut, 'PUT', 'journeys/j1')).status).toBe(200);
    expect((await send(onRequestDelete, 'DELETE', 'journeys/j1')).status).toBe(200);
    expect(upstreamCalls().map(([url, init]) => `${init.method} ${String(url)}`)).toEqual([
      'POST https://worker.example.dev/journeys',
      'PUT https://worker.example.dev/journeys/j1',
      'DELETE https://worker.example.dev/journeys/j1',
    ]);
    await get('/api/journeys', 'friend@example.com');
    await get('/api/journeys/j1', 'friend@example.com');
    await get('/api/journeys/photos?albums=A', 'friend@example.com');
    expect(upstreamCalls().slice(3).map(([url]) => String(url))).toEqual([
      'https://worker.example.dev/journeys',
      'https://worker.example.dev/journeys/j1',
      'https://worker.example.dev/journeys/photos?albums=A',
    ]);
    expect((await send(onRequestPut, 'PUT', 'journeys/a/b')).status).toBe(404);
    expect((await send(onRequestPost, 'POST', 'journeys/j1')).status).toBe(404);
  });

  it('forwards GET albums/carousel with the verified email', async () => {
    await get('/api/albums/carousel?name=A&after=1%7C%7C', 'Friend@example.com');
    const [[url, init]] = upstreamCalls();
    expect(String(url)).toBe('https://worker.example.dev/albums/carousel?name=A&after=1%7C%7C');
    expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
  });

  it('forwards GET albums/contents with the read token and verified email, but not ingest', async () => {
    const res = await get('/api/albums/contents?name=A', ' Friend@Example.com');
    expect(res.status).toBe(200);
    const [[url, init]] = upstreamCalls();
    expect(String(url)).toBe('https://worker.example.dev/albums/contents?name=A');
    const h = new Headers(init.headers);
    expect(h.get('x-viewer-email')).toBe('friend@example.com');
    expect(h.get('authorization')).toBe('Bearer secret-token');
    expect((await get('/api/ingest/photo', 'friend@example.com')).status).toBe(404);
  });

  describe('known personalities', () => {
    it('forwards GET people/known with the verified email, READ_TOKEN and the query string', async () => {
      const res = await get('/api/people/known?limit=5', ' Friend@Example.com');
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/known?limit=5');
      const h = new Headers(init.headers);
      expect(h.get('x-viewer-email')).toBe('friend@example.com');
      expect(h.get('authorization')).toBe('Bearer secret-token');
    });

    it.each([
      ['insights/refresh', 200],
      ['insights/time', 404],
    ])('answers POST %s with %i', async (path, status) => {
      const res = await onRequestPost({
        request: new Request(`https://pixdex.example.dev/api/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })) },
          body: '{}',
        }),
        env,
      });
      expect(res.status).toBe(status);
      expect(upstreamCalls().map(([u]) => String(u))).toEqual(status === 200 ? ['https://worker.example.dev/insights/refresh'] : []);
    });

    it.each(['insights/time', 'insights/on-this-day?date=2026-11-28'])('forwards GET %s', async (path) => {
      const res = await get(`/api/${path}`, 'friend@example.com');
      expect(res.status).toBe(200);
      expect(String(upstreamCalls()[0][0])).toBe(`https://worker.example.dev/${path}`);
    });

    it.each(['map/points?album=A', 'map/photos?ids=a'])('forwards GET %s', async (path) => {
      const res = await get(`/api/${path}`, 'friend@example.com');
      expect(res.status).toBe(200);
      expect(String(upstreamCalls()[0][0])).toBe(`https://worker.example.dev/${path}`);
    });

    it('forwards known= on search and timeline', async () => {
      await get('/api/search?q=a&known=1', 'friend@example.com');
      await get('/api/timeline?known=1', 'friend@example.com');
      expect(upstreamCalls().map(([u]) => String(u))).toEqual([
        'https://worker.example.dev/search?q=a&known=1',
        'https://worker.example.dev/timeline?known=1',
      ]);
    });

    it('refuses GET people/known without a valid Access JWT', async () => {
      const res = await get('/api/people/known', null);
      expect(res.status).toBe(401);
      expect(upstreamCalls()).toHaveLength(0);
    });

    it.each(['/api/ingest/known-people', '/api/ingest/faces/known', '/api/ingest/faces/embeddings'])(
      'does not proxy %s',
      async (path) => {
        const got = await get(path, 'friend@example.com');
        expect(got.status).toBe(404);
        const post = await onRequestPost({
          request: new Request(`https://pixdex.example.dev${path}`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
            },
            body: '{}',
          }),
          env,
        });
        expect([404, 405]).toContain(post.status);
        expect(upstreamCalls()).toHaveLength(0);
      },
    );
  });

  describe('ignored faces', () => {
    it('forwards GET people/ignored with the verified email and cursor', async () => {
      const res = await get('/api/people/ignored?cursor=t%7C1', 'Friend@example.com');
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/ignored?cursor=t%7C1');
      expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
    });

    it.each(['ignore', 'restore'])('forwards POST faces/%s', async (action) => {
      const res = await onRequestPost({
        request: new Request(`https://pixdex.example.dev/api/faces/${action}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
          },
          body: '{"faceIds":["f1"]}',
        }),
        env,
      });
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe(`https://worker.example.dev/faces/${action}`);
      expect(init.method).toBe('POST');
    });
  });

  describe('review of auto matches', () => {
    it('forwards GET people/:id/auto-faces with the verified email and cursor', async () => {
      const res = await get('/api/people/p1/auto-faces?cursor=0.5%7C3', 'Friend@example.com');
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/p1/auto-faces?cursor=0.5%7C3');
      expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
    });

    it('forwards GET people/:id/faces with the verified email', async () => {
      const res = await get('/api/people/p1/faces?photos=a,b', 'Friend@example.com');
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/p1/faces?photos=a%2Cb');
      expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
    });

    it('forwards GET people/mosaic with the verified email', async () => {
      const res = await get('/api/people/mosaic?ids=p1,p2', 'Friend@example.com');
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/mosaic?ids=p1%2Cp2');
      expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
    });

    it('forwards GET people/galaxy with the verified email', async () => {
      const res = await get('/api/people/galaxy', 'Friend@example.com');
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/galaxy');
      expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
    });

    it('forwards GET people/together with the verified email', async () => {
      const res = await get('/api/people/together?a=p1&b=p2', 'Friend@example.com');
      expect(res.status).toBe(200);
      const [[url]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/together?a=p1&b=p2');
    });

    it('forwards GET people/review-queue with the verified email', async () => {
      const res = await get('/api/people/review-queue', 'Friend@example.com');
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/review-queue');
      expect(new Headers(init.headers).get('x-viewer-email')).toBe('friend@example.com');
    });

    it('forwards POST people/:id/auto-faces/review', async () => {
      const res = await onRequestPost({
        request: new Request('https://pixdex.example.dev/api/people/p1/auto-faces/review', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
          },
          body: '{"confirm":["f1"]}',
        }),
        env,
      });
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/people/p1/auto-faces/review');
      expect(init.method).toBe('POST');
    });
  });

  describe('admin access requests', () => {
    async function adminPost(path: string, email: string | null) {
      const headers: Record<string, string> = { 'content-type': 'application/json', 'X-Viewer-Email': 'owner@example.com' };
      if (email !== null) headers['Cf-Access-Jwt-Assertion'] = await signJwt(key, validClaims({ email }));
      return onRequestPost({
        request: new Request(`https://pixdex.example.dev${path}`, { method: 'POST', headers, body: '{}' }),
        env,
      });
    }

    it('forwards GET admin/requests with the verified email and the status filter', async () => {
      const res = await get('/api/admin/requests?status=pending', ' Admin@Example.com', { 'X-Viewer-Email': 'owner@example.com' });
      expect(res.status).toBe(200);
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe('https://worker.example.dev/admin/requests?status=pending');
      const h = new Headers(init.headers);
      expect(h.get('x-viewer-email')).toBe('admin@example.com');
      expect(h.get('authorization')).toBe('Bearer secret-token');
    });

    it.each(['approve', 'deny', 'revoke'])('forwards POST admin/requests/:id/%s with the verified email', async (action) => {
      const res = await adminPost(`/api/admin/requests/7/${action}`, 'Admin@example.com');
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const [[url, init]] = upstreamCalls();
      expect(String(url)).toBe(`https://worker.example.dev/admin/requests/7/${action}`);
      expect(init.method).toBe('POST');
      const h = new Headers(init.headers);
      expect(h.get('x-viewer-email')).toBe('admin@example.com');
      expect(h.get('authorization')).toBe('Bearer secret-token');
    });

    it('returns 401 for the admin routes without a JWT', async () => {
      expect((await get('/api/admin/requests', null)).status).toBe(401);
      for (const action of ['approve', 'deny', 'revoke']) {
        expect((await adminPost(`/api/admin/requests/7/${action}`, null)).status).toBe(401);
      }
      expect(upstreamCalls()).toHaveLength(0);
    });

    it.each([
      ['GET', '/api/admin/requests/7'],
      ['GET', '/api/admin'],
      ['POST', '/api/admin/requests'],
      ['POST', '/api/admin/requests/7/approve/x'],
      ['POST', '/api/admin/requests/7/delete'],
      ['POST', '/api/admin/requests//approve'],
    ])('does not proxy %s %s', async (method, path) => {
      const res = method === 'GET' ? await get(path, 'admin@example.com') : await adminPost(path, 'admin@example.com');
      expect(res.status).toBe(404);
      expect(upstreamCalls()).toHaveLength(0);
    });

    it('does not proxy enroll through the authenticated catch-all', async () => {
      expect((await get('/api/enroll', 'admin@example.com')).status).toBe(404);
      expect((await adminPost('/api/enroll', 'admin@example.com')).status).toBe(404);
      expect(upstreamCalls()).toHaveLength(0);
    });
  });

  describe('known gallery backup', () => {
    it.each(['/api/ingest/known-gallery', '/api/ingest/known-gallery/status'])('does not proxy GET or PUT %s', async (path) => {
      const got = await get(path, 'friend@example.com');
      expect(got.status).toBe(404);
      const put = await onRequestPut({
        request: new Request(`https://pixdex.example.dev${path}`, {
          method: 'PUT',
          headers: {
            'content-type': 'application/json',
            'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
          },
          body: '{}',
        }),
        env,
      });
      expect(put.status).toBe(404);
      expect(upstreamCalls()).toHaveLength(0);
    });
  });

  // Album heroes are kept in the browser; nothing about them goes through the proxy.
  describe('no stored hero routes', () => {
    const path = `/api/heroes/${'a'.repeat(64)}`;

    async function put(target: string, contentType: string) {
      return onRequestPut({
        request: new Request(`https://pixdex.example.dev${target}`, {
          method: 'PUT',
          headers: {
            'content-type': contentType,
            'Cf-Access-Jwt-Assertion': await signJwt(key, validClaims({ email: 'friend@example.com' })),
          },
          body: new Uint8Array([0xff, 0xd8, 0xff]),
        }),
        env,
      });
    }

    it('GET heroes is 404 without an upstream call', async () => {
      expect((await get(path, 'friend@example.com')).status).toBe(404);
      expect(upstreamCalls()).toHaveLength(0);
    });

    it('PUT heroes is 404 without an upstream call', async () => {
      expect((await put(path, 'image/jpeg')).status).toBe(404);
      expect(upstreamCalls()).toHaveLength(0);
    });

    it('image/jpeg on PUT albums/framing is 415', async () => {
      expect((await put('/api/albums/framing', 'image/jpeg')).status).toBe(415);
      expect(upstreamCalls()).toHaveLength(0);
    });
  });

  describe('originals', () => {
    it('returns 404 when the access check is 404, without calling the tunnel', async () => {
      accessStatus = 404;
      const res = await get('/api/originals/p1', 'friend@example.com');
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const calls = upstreamCalls();
      expect(calls).toHaveLength(1);
      expect(String(calls[0][0])).toBe('https://worker.example.dev/access/photo/p1');
      const h = new Headers(calls[0][1].headers);
      expect(h.get('authorization')).toBe('Bearer secret-token');
      expect(h.get('x-viewer-email')).toBe('friend@example.com');
    });

    it('proxies an original when the access check is 204', async () => {
      const res = await get('/api/originals/p1', 'friend@example.com');
      expect(res.status).toBe(200);
      const calls = upstreamCalls();
      expect(calls.map(([url]) => String(url))).toEqual([
        'https://worker.example.dev/access/photo/p1',
        'https://originals.example.dev/originals/p1',
      ]);
      const h = new Headers(calls[1][1].headers);
      expect(h.get('authorization')).toBe('Bearer originals-token');
      expect(h.get('x-viewer-email')).toBeNull();
    });

    it('treats any other access check answer as not found', async () => {
      accessStatus = 401;
      expect((await get('/api/originals/p1', 'friend@example.com')).status).toBe(404);
      expect(upstreamCalls()).toHaveLength(1);
    });

    it('runs the access check for every user, including the album owner', async () => {
      const res = await get('/api/originals/p1', 'OWNER@example.COM');
      expect(res.status).toBe(200);
      const calls = upstreamCalls();
      expect(String(calls[0][0])).toBe('https://worker.example.dev/access/photo/p1');
      expect(new Headers(calls[0][1].headers).get('x-viewer-email')).toBe('owner@example.com');
      expect(String(calls[1][0])).toBe('https://originals.example.dev/originals/p1');
    });
  });
});
