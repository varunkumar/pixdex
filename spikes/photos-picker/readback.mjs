// THROWAWAY: list the items this app created, then read each by id. Read only.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries((await fs.readFile(path.join(here, '../../agent/.env'), 'utf-8')).split('\n')
  .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]));
const s = JSON.parse(await fs.readFile(path.join(here, '.upload-token.json'), 'utf-8'));
const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: s.refresh_token }) })).json();
const h = { authorization: `Bearer ${t.access_token}` };
let pageToken = '', pages = 0, found = [], list, body;
do {
  list = await fetch(`https://photoslibrary.googleapis.com/v1/mediaItems?pageSize=100${pageToken ? `&pageToken=${pageToken}` : ''}`, { headers: h });
  body = await list.json();
  found.push(...(body.mediaItems ?? []));
  pageToken = body.nextPageToken ?? '';
} while (pageToken && ++pages < 50);
console.log('pages read', pages + 1, 'more:', Boolean(pageToken));
body.mediaItems = found;
console.log('list', list.status, 'items:', body.mediaItems?.length ?? 0, body.error?.message ?? '');
for (const m of body.mediaItems ?? []) {
  const g = await fetch(`https://photoslibrary.googleapis.com/v1/mediaItems/${m.id}`, { headers: h });
  console.log(JSON.stringify({ file: m.filename, idLength: m.id.length, get: g.status, productUrl: Boolean(m.productUrl), meta: m.mediaMetadata }));
}
