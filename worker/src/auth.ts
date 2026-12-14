import type { Context, Next } from 'hono';
import type { Env } from './types';

function bearerToken(c: Context<{ Bindings: Env }>): string {
  const header = c.req.header('Authorization') ?? '';
  return header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
}

/** Constant-time string compare: no early exit on the first differing byte. */
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ (y[i % (y.length || 1)] ?? 0);
  return diff === 0;
}

/** True only for a non-empty secret that equals a non-empty token. */
function tokenMatches(token: string, secret: string | undefined): boolean {
  if (!token || !secret) return false;
  return safeEqual(token, secret);
}

/** Routes the iPhone app may call with a phone token: method plus path pattern ("*" = one path segment). */
const PHONE_ROUTES: Array<[string, string]> = [
  ['POST', '/ingest/check-hashes'],
  ['POST', '/ingest/photo'],
  ['PUT', '/ingest/thumbnail/*'],
  ['POST', '/ingest/faces'],
  ['PUT', '/ingest/faces/*/crop'],
  ['POST', '/ingest/species'],
  ['POST', '/ingest/places'],
];

type IngestVars = { Variables: { ingestCaller?: 'phone' } };

/**
 * True when the request came with a phone token. A phone caller may write only rows with source 'iphone' (no other
 * source, no other path form): a stored `path` of a local photo is a file that the originals server streams.
 */
export function isPhoneCaller(c: Context): boolean {
  return (c as Context<IngestVars>).get('ingestCaller') === 'phone';
}

function isPhoneRoute(method: string, path: string): boolean {
  const parts = path.split('/');
  return PHONE_ROUTES.some(([m, pattern]) => {
    if (m !== method) return false;
    const want = pattern.split('/');
    return (
      want.length === parts.length &&
      want.every((seg, i) => (seg === '*' ? parts[i] !== '' : seg === parts[i]))
    );
  });
}

export async function requireIngestToken(
  c: Context<{ Bindings: Env }>,
  next: Next
) {
  const token = bearerToken(c);

  if (tokenMatches(token, c.env.INGEST_TOKEN)) {
    return next();
  }

  const phone =
    tokenMatches(token, c.env.INGEST_TOKEN_PHONE) || tokenMatches(token, c.env.INGEST_TOKEN_PHONE_NEXT);
  if (phone && isPhoneRoute(c.req.method, new URL(c.req.url).pathname)) {
    (c as unknown as Context<IngestVars>).set('ingestCaller', 'phone');
    return next();
  }

  return c.text('Unauthorized', 401);
}

/** Bearer READ_TOKEN only; no X-Viewer-Email needed (routes for callers without a verified identity). */
export async function requireProxyToken(
  c: Context<{ Bindings: Env }>,
  next: Next
) {
  const token = bearerToken(c);

  if (!tokenMatches(token, c.env.READ_TOKEN)) {
    return c.text('Unauthorized', 401);
  }

  await next();
}

/**
 * Bearer header only: tokens in URLs end up in logs and browser history.
 * Also requires the proxy-forwarded X-Viewer-Email identity.
 */
export async function requireReadToken(
  c: Context<{ Bindings: Env }>,
  next: Next
) {
  const token = bearerToken(c);

  if (!tokenMatches(token, c.env.READ_TOKEN)) {
    return c.text('Unauthorized', 401);
  }

  // Fail closed: without a forwarded identity nobody is resolvable.
  if (!(c.req.header('X-Viewer-Email') ?? '').trim()) {
    return c.text('Unauthorized', 401);
  }

  await next();
}
