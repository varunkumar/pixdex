// THROWAWAY: probe routes that might fetch a picked item again by id.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries((await fs.readFile(path.join(here, '../../agent/.env'), 'utf-8')).split('\n')
  .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]));
const stored = JSON.parse(await fs.readFile(path.join(here, '.picker-token.json'), 'utf-8'));
const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET, grant_type: 'refresh_token', refresh_token: stored.refresh_token }) })).json();
console.log('token scope:', t.scope);
const h = { authorization: `Bearer ${t.access_token}` };
const items = JSON.parse(await fs.readFile(path.join(here, 'out/items.json'), 'utf-8'));
const id = items[0].id;
const show = async (label, url, init) => { const r = await fetch(url, { headers: h, ...init }); console.log(label, r.status, (await r.text()).replace(/\s+/g, ' ').slice(0, 220)); };
await show('picker GET mediaItems/{id}      ', `https://photospicker.googleapis.com/v1/mediaItems/${id}`);
await show('picker GET mediaItems?mediaItemId', `https://photospicker.googleapis.com/v1/mediaItems?mediaItemId=${id}`);
await show('library GET mediaItems/{id}     ', `https://photoslibrary.googleapis.com/v1/mediaItems/${id}`);
await show('library batchGet                ', `https://photoslibrary.googleapis.com/v1/mediaItems:batchGet?mediaItemIds=${id}`);
await show('library list                    ', `https://photoslibrary.googleapis.com/v1/mediaItems?pageSize=1`);
await show('baseUrl still works (age)       ', items[0].mediaFile.baseUrl + '=d');
