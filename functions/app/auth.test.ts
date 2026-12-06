// @vitest-environment node
// Sign-in hand-off for the iPhone app: a verified Access token goes back to the app by redirect.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet } from './auth';
import { onRequestGet as proxyGet } from '../api/[[path]]';
import { resetJwksCache } from '../_lib/access';
import { AUD, CERTS_URL, TEAM_DOMAIN, certsResponse, makeKey, signJwt, validClaims, type TestKey } from '../../test/functions/accessJwt';

const env = { ACCESS_TEAM_DOMAIN: TEAM_DOMAIN, ACCESS_AUD: AUD };

describe('GET /app/auth', () => {
  let key: TestKey;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    key = await makeKey('k1');
  });

  beforeEach(() => {
    resetJwksCache();
    fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input) === CERTS_URL ? certsResponse([key]) : new Response('{}', { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
  });

  const STATE = 'abcdEFGH1234_-xyz0123456789';
  const call = (headers: Record<string, string>, query = `?state=${STATE}`) =>
    onRequestGet({ request: new Request(`https://pixdex.example.dev/app/auth${query}`, { headers }), env });

  it('redirects to pixdex://auth with the token', async () => {
    const jwt = await signJwt(key, validClaims());
    const res = await call({ Cookie: `other=1; CF_Authorization=${jwt}` });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(`pixdex://auth?token=${encodeURIComponent(jwt)}&state=${STATE}`);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('accepts the token from the Access header', async () => {
    const jwt = await signJwt(key, validClaims());
    const res = await call({ 'Cf-Access-Jwt-Assertion': jwt });
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toContain(encodeURIComponent(jwt));
  });

  it('400 without a valid state, with no token and no redirect', async () => {
    const jwt = await signJwt(key, validClaims());
    for (const query of ['', '?state=', '?state=short', `?state=${'a'.repeat(65)}`, '?state=abcdefghijklmnop%0d%0a', '?state=abcdefghijklmnop!']) {
      const res = await call({ Cookie: `CF_Authorization=${jwt}` }, query);
      expect(res.status).toBe(400);
      expect(res.headers.get('Location')).toBeNull();
      expect(await res.text()).not.toContain(jwt);
    }
  });

  it('401 with no Access email', async () => {
    for (const headers of [{}, { Cookie: 'CF_Authorization=not.a.jwt' }]) {
      const res = await call(headers);
      expect(res.status).toBe(401);
      expect(res.headers.get('Location')).toBeNull();
      expect(res.headers.get('Content-Type')).toContain('text/plain');
    }
  });

  it('does not echo the token in the body or a log', async () => {
    const jwt = await signJwt(key, validClaims());
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
    const res = await call({ Cookie: `CF_Authorization=${jwt}` });
    expect(await res.text()).not.toContain(jwt);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('the path /app/auth is not in the /api proxy allowlist', async () => {
    const jwt = await signJwt(key, validClaims());
    const res = await proxyGet({
      request: new Request('https://pixdex.example.dev/api/app/auth', { headers: { 'Cf-Access-Jwt-Assertion': jwt } }),
      env: { WORKER_URL: 'https://worker.example.dev', READ_TOKEN: 't', ...env },
    });
    expect(res.status).toBe(404);
  });
});
