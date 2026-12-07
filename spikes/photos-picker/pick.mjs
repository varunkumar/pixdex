// THROWAWAY SPIKE: can the Google Photos Picker API give us originals, GPS and a link?
// Run: node spikes/photos-picker/pick.mjs
// Needs: GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in agent/.env, and the
// "Google Photos Picker API" enabled in the same Google Cloud project.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../../agent/package.json'));
const exifr = require('exifr');
const sharp = require('sharp');

const env = Object.fromEntries(
  (await fs.readFile(path.join(here, '../../agent/.env'), 'utf-8'))
    .split('\n')
    .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
);
const CLIENT_ID = env.GOOGLE_OAUTH_CLIENT_ID;
const CLIENT_SECRET = env.GOOGLE_OAUTH_CLIENT_SECRET;
if (!CLIENT_ID || !CLIENT_SECRET) throw new Error('Set GOOGLE_OAUTH_CLIENT_ID and _SECRET in agent/.env');

const SCOPE = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
const PORT = 53683;
const REDIRECT = `http://localhost:${PORT}/oauth2callback`;
const TOKEN_FILE = path.join(here, '.picker-token.json');
const OUT = path.join(here, 'out');
const API = 'https://photospicker.googleapis.com/v1';

async function tokenRequest(params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...params }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`token: ${res.status} ${JSON.stringify(json)}`);
  return json;
}

async function accessToken() {
  let stored = null;
  try { stored = JSON.parse(await fs.readFile(TOKEN_FILE, 'utf-8')); } catch {}
  if (stored?.refresh_token) {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: stored.refresh_token });
    return t.access_token;
  }
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent',
  });
  const code = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const c = new URL(req.url, REDIRECT).searchParams.get('code');
      res.end(c ? 'Done. Close this tab.' : 'No code.');
      server.close();
      c ? resolve(c) : reject(new Error('no code'));
    }).listen(PORT);
    console.log('Opening the browser to sign in...');
    exec(`open "${url}"`);
  });
  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT });
  await fs.writeFile(TOKEN_FILE, JSON.stringify(t), { mode: 0o600 });
  return t.access_token;
}

const token = await accessToken();
const auth = { authorization: `Bearer ${token}` };
const api = async (p, init = {}) => {
  const res = await fetch(`${API}${p}`, { ...init, headers: { ...auth, 'content-type': 'application/json', ...init.headers } });
  const body = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${p}: ${res.status} ${body}`);
  return body ? JSON.parse(body) : {};
};

const session = await api('/sessions', { method: 'POST', body: JSON.stringify({ pickingConfig: { maxItemCount: '20' } }) });
console.log('\nSession:', JSON.stringify({ ...session, pickerUri: '(see below)' }));
console.log(`\nOpen this on your PHONE or browser and pick 3 to 5 photos (one with GPS, one favourite):\n${session.pickerUri}/autoclose\n`);
exec(`open "${session.pickerUri}/autoclose"`);

const interval = Math.max(2, parseInt(session.pollingConfig?.pollInterval ?? '5', 10)) * 1000;
const deadline = Date.now() + 10 * 60 * 1000;
let s = session;
while (!s.mediaItemsSet) {
  if (Date.now() > deadline) throw new Error('timed out waiting for the pick');
  await new Promise((r) => setTimeout(r, interval));
  s = await api(`/sessions/${session.id}`);
  process.stdout.write('.');
}
console.log('\nPicked. Listing items...');

const items = [];
let pageToken = '';
do {
  const page = await api(`/mediaItems?sessionId=${session.id}&pageSize=100${pageToken ? `&pageToken=${pageToken}` : ''}`);
  items.push(...(page.mediaItems ?? []));
  pageToken = page.nextPageToken ?? '';
} while (pageToken);
await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, 'items.json'), JSON.stringify(items, null, 2));

const report = [];
for (const item of items) {
  const mf = item.mediaFile;
  const row = { id: item.id.slice(0, 12), filename: mf.filename, mime: mf.mimeType, createTime: item.createTime, apiMeta: mf.mediaFileMetadata };
  row.itemKeys = Object.keys(item);
  row.mediaFileKeys = Object.keys(mf);
  for (const suffix of ['=d', '=w99999-h99999']) {
    const res = await fetch(mf.baseUrl + suffix, { headers: auth });
    const buf = Buffer.from(await res.arrayBuffer());
    const file = path.join(OUT, `${item.id.slice(0, 8)}${suffix.startsWith('=d') ? '-d' : '-max'}-${mf.filename}`);
    const r = { status: res.status, type: res.headers.get('content-type'), bytes: buf.length };
    if (res.ok && (mf.mimeType ?? '').startsWith('image/')) {
      await fs.writeFile(file, buf);
      const meta = await sharp(buf).metadata().catch(() => ({}));
      const tags = await exifr.parse(buf, { gps: true, tiff: true, exif: true, xmp: false }).catch(() => null);
      Object.assign(r, {
        pixels: `${meta.width}x${meta.height}`, format: meta.format,
        hasExif: Boolean(tags), make: tags?.Make, model: tags?.Model,
        dateTimeOriginal: tags?.DateTimeOriginal, gps: tags?.latitude != null ? [tags.latitude, tags.longitude] : null,
      });
    } else if (res.ok) {
      await fs.writeFile(file, buf);
    }
    row[suffix] = r;
  }
  report.push(row);
}
console.log(JSON.stringify(report, null, 2));
await fs.writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));

// Can we fetch an item again later, by id, without a new pick?
const again = await fetch(`${API}/mediaItems/${items[0].id}`, { headers: auth });
console.log('\nRe-fetch one item by id after the pick:', again.status);
// Does the base URL still work once the session is deleted?
await fetch(`${API}/sessions/${session.id}`, { method: 'DELETE', headers: auth });
const after = await fetch(items[0].mediaFile.baseUrl + '=d', { headers: auth });
console.log('baseUrl after the session is deleted:', after.status);
