// Same-origin read proxy for the Worker. The browser calls /api/* on the Pages
// origin (already behind Cloudflare Access); this function adds the shared read
// token server-side so it never ships in the frontend bundle or in URLs.
//
// Identity: every request must carry a Cloudflare Access JWT
// (Cf-Access-Jwt-Assertion) that verifies against the team's JWKS. The verified
// email is forwarded to the Worker as X-Viewer-Email; the Worker trusts it only
// because the request also carries READ_TOKEN, which only this Function holds.

import { verifyAccessJwt } from '../_lib/access';

interface Env {
  WORKER_URL: string;
  READ_TOKEN: string;
  // Cloudflare Access team domain (e.g. myteam.cloudflareaccess.com) and the
  // Pages application's audience tag, used to verify the Access JWT.
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  // Cloudflare Tunnel to the local originals server (optional until set up).
  ORIGINALS_BASE_URL?: string;
  ORIGINALS_TOKEN?: string;
  // Cloudflare Access service token for the tunnel hostname. Optional: sent only
  // when both are set, so Access can be enabled on the hostname independently.
  ACCESS_CLIENT_ID?: string;
  ACCESS_CLIENT_SECRET?: string;
  // Turnstile for the public enroll page and endpoint (functions/enroll.ts, functions/api/enroll.ts);
  // not used by this proxy. The secret never reaches the browser; the site key is public.
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
}

interface Context {
  request: Request;
  env: Env;
}

// Only the Worker's read routes are reachable through the proxy. /ingest/* and
// anything else is deliberately not forwarded.
const ALLOWED_PATHS = [
  /^me$/,
  /^search$/,
  /^timeline$/,
  /^timeline\/buckets$/,
  /^albums$/,
  // Random Honeycomb rounds.
  /^species\/honeycomb$/,
  // Species names for the species picker.
  /^species\/suggest$/,
  // The species list and one species by scientific name (URL-encoded).
  /^species$/,
  /^species\/[^/]+$/,
  /^albums\/contents$/,
  /^albums\/carousel$/,
  /^daily-pick$/,
  /^insights\/[^/]+$/,
  /^photos\/[^/]+$/,
  /^thumbnails\/[^/]+$/,
  /^people$/,
  /^people\/groups$/,
  /^people\/known$/,
  /^people\/ignored$/,
  /^people\/review-queue$/,
  /^people\/mosaic$/,
  /^people\/galaxy$/,
  /^people\/together$/,
  /^people\/[^/]+\/auto-faces$/,
  /^people\/[^/]+\/faces$/,
  /^photos\/[^/]+\/faces$/,
  /^faces\/[^/]+\/crop$/,
  // Access requests list for the admin page; the Worker answers 404 to anyone but ADMIN_EMAIL.
  /^admin\/requests$/,
  // The viewer's own journeys (the Worker answers 404 for others) and the photos of the albums in one.
  /^journeys$/,
  /^journeys\/[^/]+$/,
  // The photo map: the GPS points of the visible photos, and the photos of one grid page.
  /^map\/points$/,
  /^map\/photos$/,
];

// Full-resolution local-disk originals, served by the agent through a tunnel.
const ORIGINALS_PATH = /^originals\/[^/]+$/;

// Request headers worth forwarding. Cookies (incl. the Access session), any
// client-supplied Authorization and any client-supplied X-Viewer-Email are
// intentionally dropped: headers are built from this allowlist only.
const FORWARDED_HEADERS = ['accept', 'if-none-match', 'if-modified-since', 'range'];

// Thumbnails are addressed by content hash, so they never change and can be
// cached hard. Everything else (search, albums, daily pick, photo metadata)
// changes as photos are indexed and must be revalidated on every request.
// Originals are large and stable per id, so a short cache is fine. Errors are
// never cached.
function cacheControlFor(path: string, ok: boolean): string {
  if (!ok) return 'no-store';
  if (path.endsWith('/crop')) return 'private, max-age=86400';
  if (path.startsWith('thumbnails/')) return 'private, max-age=31536000, immutable';
  if (ORIGINALS_PATH.test(path)) return 'private, max-age=3600';
  return 'private, no-cache';
}

// Resolves the caller's verified email, or the response to send instead. Fails
// closed: without the Access config nothing is proxied, and without a
// valid Access JWT the answer is a bare 401.
async function identify(request: Request, env: Env): Promise<{ email: string } | Response> {
  if (!env.ACCESS_TEAM_DOMAIN?.trim() || !env.ACCESS_AUD?.trim()) {
    return new Response('Proxy is not configured', { status: 500 });
  }
  const viewer = await verifyAccessJwt(request.headers.get('Cf-Access-Jwt-Assertion'), env);
  return viewer ?? new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } });
}

// An original is served only when the Worker confirms the caller may see the photo (204), for
// every user including the album's owner. One Worker call (a photo and an album primary-key lookup) per original.
async function mayViewOriginal(path: string, email: string, env: Env): Promise<boolean> {
  const id = path.slice('originals/'.length);
  try {
    const response = await fetch(`${env.WORKER_URL.replace(/\/$/, '')}/access/photo/${id}`, {
      headers: { Authorization: `Bearer ${env.READ_TOKEN}`, 'X-Viewer-Email': email },
    });
    return response.status === 204;
  } catch {
    return false;
  }
}

export const onRequestGet = async ({ request, env }: Context): Promise<Response> => {
  const identity = await identify(request, env);
  if (identity instanceof Response) return identity;
  const { email } = identity;

  const incoming = new URL(request.url);
  const path = incoming.pathname.replace(/^\/api\//, '');

  const isOriginal = ORIGINALS_PATH.test(path);
  if (!isOriginal && !ALLOWED_PATHS.some((pattern) => pattern.test(path))) {
    return new Response('Not found', { status: 404 });
  }

  if (isOriginal) {
    if (!env.WORKER_URL || !env.READ_TOKEN) return new Response('Proxy is not configured', { status: 500 });
    if (!(await mayViewOriginal(path, email, env))) {
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
  }

  const baseUrl = isOriginal ? env.ORIGINALS_BASE_URL : env.WORKER_URL;
  const token = isOriginal ? env.ORIGINALS_TOKEN : env.READ_TOKEN;
  if (!baseUrl || !token) {
    return new Response('Proxy is not configured', { status: 500 });
  }

  const upstream = new URL(`${baseUrl.replace(/\/$/, '')}/${path}`);
  incoming.searchParams.forEach((value, key) => {
    if (key !== 'token') upstream.searchParams.append(key, value);
  });

  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('Authorization', `Bearer ${token}`);
  // The identity goes to the Worker only; the originals tunnel does not need it.
  if (!isOriginal) headers.set('X-Viewer-Email', email);
  if (isOriginal && env.ACCESS_CLIENT_ID && env.ACCESS_CLIENT_SECRET) {
    headers.set('CF-Access-Client-Id', env.ACCESS_CLIENT_ID);
    headers.set('CF-Access-Client-Secret', env.ACCESS_CLIENT_SECRET);
  }

  let response: Response;
  try {
    response = await fetch(upstream, { headers });
  } catch {
    // e.g. the tunnel is down because the local machine is off.
    return new Response('Upstream unavailable', { status: 502 });
  }
  const out = new Response(response.body, response);
  // Never relay upstream cookies. The tunnel's Access app replies to service-token
  // requests with its own CF_Authorization cookie; passed through, it would replace
  // the user's session cookie for this origin and make Access reject later calls.
  out.headers.delete('set-cookie');
  out.headers.set('Cache-Control', cacheControlFor(path, response.ok));
  // Served files are on the app origin. A file that a browser opens as a page (an SVG original) must not run script.
  out.headers.set('Content-Security-Policy', 'sandbox');
  out.headers.set('X-Content-Type-Options', 'nosniff');
  return out;
};

// Browser writes. Each method has its own narrow allowlist. Bodies are JSON only,
// so a cross-origin form post cannot trigger them (it would need a CORS preflight).
const WRITE_PATHS: Record<'PUT' | 'POST' | 'PATCH' | 'DELETE', RegExp[]> = {
  // Choosing an album's cover; sharing an album, framing its cover and its journey place (owner-only, enforced by the
  // Worker); a viewer's own name for a person; adding a photo to the viewer's own favourites (the Worker checks that
  // it is visible).
  PUT: [/^photos\/species$/, /^species\/[^/]+\/cover$/, /^species\/[^/]+\/cover\/framing$/, /^albums\/cover$/, /^albums\/shares$/, /^albums\/framing$/, /^albums\/place$/, /^people\/[^/]+\/label$/, /^favorites\/[^/]+$/,
    // Saving the viewer's own journey (creator only, enforced by the Worker).
    /^journeys\/[^/]+$/],
  // Creating people, assigning faces to people, and face review.
  POST: [
    // Creating a journey.
    /^journeys$/,
    // Forgetting the viewer's own cached dashboard facts, so that they are calculated again.
    /^insights\/refresh$/,
    /^people$/,
    /^people\/[^/]+\/faces$/,
    /^people\/[^/]+\/match$/,
    /^people\/[^/]+\/cover$/,
    /^faces\/[^/]+\/(assign|reject|unassign)$/,
    // Ignoring and restoring faces (album owner only, enforced by the Worker).
    /^faces\/(ignore|restore)$/,
    // Confirming and rejecting reviewed auto matches (person owner only, enforced by the Worker).
    /^people\/[^/]+\/auto-faces\/review$/,
    // Deciding an access request. Owner-only (ADMIN_EMAIL), enforced by the Worker, which answers 404 to
    // everyone else. The body is `{}`, sent as application/json like every other write.
    /^admin\/requests\/[^/]+\/(approve|deny|revoke)$/,
  ],
  // Human review of one photo (rating, title, subjects, tags); renaming a person.
  PATCH: [/^photos\/[^/]+$/, /^people\/[^/]+$/],
  // Deleting a person (owner-only); clearing a viewer's own name for a person; removing the viewer's own favourite.
  DELETE: [/^photos\/species$/, /^species\/[^/]+$/, /^people\/[^/]+$/, /^people\/[^/]+\/label$/, /^favorites\/[^/]+$/, /^journeys\/[^/]+$/],
};

// Forward one allowed browser write to the Worker with the server-side token.
// Client headers (cookies, Authorization) are never forwarded; upstream cookies
// are never relayed; responses are never cached.
async function forwardWrite(
  method: keyof typeof WRITE_PATHS,
  { request, env }: Context
): Promise<Response> {
  const identity = await identify(request, env);
  if (identity instanceof Response) return identity;

  const path = new URL(request.url).pathname.replace(/^\/api\//, '');
  if (!WRITE_PATHS[method].some((pattern) => pattern.test(path))) {
    return new Response('Not found', { status: 404 });
  }
  const hasBody = method !== 'DELETE';
  if (hasBody && !request.headers.get('content-type')?.startsWith('application/json')) {
    return new Response('Unsupported media type', { status: 415 });
  }
  if (!env.WORKER_URL || !env.READ_TOKEN) return new Response('Proxy is not configured', { status: 500 });

  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.READ_TOKEN}`,
    'X-Viewer-Email': identity.email,
  };
  if (hasBody) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${env.WORKER_URL.replace(/\/$/, '')}/${path}`, {
      method,
      headers,
      ...(hasBody ? { body: await request.text() } : {}),
    });
  } catch {
    return new Response('Upstream unavailable', { status: 502 });
  }
  const out = new Response(response.body, response);
  out.headers.delete('set-cookie');
  out.headers.set('Cache-Control', 'no-store');
  return out;
}

export const onRequestPut = (ctx: Context): Promise<Response> => forwardWrite('PUT', ctx);
export const onRequestPost = (ctx: Context): Promise<Response> => forwardWrite('POST', ctx);
export const onRequestPatch = (ctx: Context): Promise<Response> => forwardWrite('PATCH', ctx);
export const onRequestDelete = (ctx: Context): Promise<Response> => forwardWrite('DELETE', ctx);
