// Sign-in hand-off for the iPhone app. Google blocks sign-in in an embedded web view, so the app signs in
// through the system browser (ASWebAuthenticationSession). This route sits behind Cloudflare Access. It checks
// the Access token and sends it back to the app with a redirect to pixdex://auth. See docs/agents/access.md.

import { verifyAccessJwt } from '../_lib/access';

interface Env {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
}

function cookieValue(header: string | null, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim() || null;
  }
  return null;
}

const deny = (): Response =>
  new Response('Unauthorized', { status: 401, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });

export const onRequestGet = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  if (!env.ACCESS_TEAM_DOMAIN?.trim() || !env.ACCESS_AUD?.trim()) return deny();
  const token = request.headers.get('Cf-Access-Jwt-Assertion') ?? cookieValue(request.headers.get('Cookie'), 'CF_Authorization');
  if (!token || !(await verifyAccessJwt(token, env))) return deny();
  // The token is never logged and never in the body.
  return new Response(null, {
    status: 302,
    headers: { Location: `pixdex://auth?token=${encodeURIComponent(token)}`, 'Cache-Control': 'no-store' },
  });
};
