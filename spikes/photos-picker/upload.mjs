// THROWAWAY SPIKE 3: upload to Google Photos, read back by id, compare.
// Run: node upload.mjs [file ...]   (default: 3 JPEGs that pick.mjs saved in out/)
// WARNING: this adds real items to your library. The API cannot delete them: delete them by hand.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../../agent/package.json'));
const exifr = require('exifr');
const env = Object.fromEntries((await fs.readFile(path.join(here, '../../agent/.env'), 'utf-8')).split('\n')
  .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]));
const SCOPE = 'https://www.googleapis.com/auth/photoslibrary.appendonly https://www.googleapis.com/auth/photoslibrary.readonly.appcreateddata';
const PORT = 53683, REDIRECT = `http://localhost:${PORT}/oauth2callback`;
const TOKEN_FILE = path.join(here, '.upload-token.json');
const API = 'https://photoslibrary.googleapis.com/v1';

const tokenReq = async (p) => { const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET, ...p }) });
  const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j; };

async function accessToken() {
  try { const s = JSON.parse(await fs.readFile(TOKEN_FILE, 'utf-8')); if (s.refresh_token) return (await tokenReq({ grant_type: 'refresh_token', refresh_token: s.refresh_token })).access_token; } catch {}
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent' });
  const code = await new Promise((res, rej) => { const s = http.createServer((q, a) => { const c = new URL(q.url, REDIRECT).searchParams.get('code'); a.end(c ? 'Done. Close this tab.' : 'No code.'); s.close(); c ? res(c) : rej(new Error('no code')); }).listen(PORT); exec(`open "${url}"`); });
  const t = await tokenReq({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT });
  console.log('granted scope:', t.scope);
  await fs.writeFile(TOKEN_FILE, JSON.stringify(t), { mode: 0o600 });
  return t.access_token;
}

let files = process.argv.slice(2);
if (!files.length) {
  const all = await fs.readdir(path.join(here, 'out'));
  files = [all.find((f) => /-d-.*\.HEIC$/.test(f)), all.find((f) => /-d-.*\.NEF$/.test(f))].filter(Boolean).map((f) => path.join(here, 'out', f));
  const third = all.filter((f) => /-d-.*\.HEIC$/.test(f))[1];
  if (third) files.push(path.join(here, 'out', third));
}
if (!files.length) throw new Error('no files: pass paths as arguments');

const auth = { authorization: `Bearer ${await accessToken()}` };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const tags = async (b) => { const t = await exifr.parse(b, { gps: true, tiff: true, exif: true }).catch(() => null);
  return { date: t?.DateTimeOriginal?.toISOString?.(), make: t?.Make, model: t?.Model, lens: t?.LensModel, iso: t?.ISO, fNumber: t?.FNumber, exposure: t?.ExposureTime, focal: t?.FocalLength,
    gps: t?.latitude != null ? [+t.latitude.toFixed(4), +t.longitude.toFixed(4)] : null, tagCount: t ? Object.keys(t).length : 0 }; };
const sniff = (b) => b.subarray(0, 2).toString('hex') === 'ffd8' ? 'image/jpeg' : b.subarray(4, 12).toString().startsWith('ftyphei') || b.subarray(4, 12).toString() === 'ftypmif1' ? 'image/heic' : 'application/octet-stream';

async function upload(buf, fileName) {
  const up = await fetch(`${API}/uploads`, { method: 'POST', headers: { ...auth, 'content-type': 'application/octet-stream', 'x-goog-upload-content-type': sniff(buf), 'x-goog-upload-protocol': 'raw' }, body: buf });
  const uploadToken = await up.text();
  if (!up.ok) throw new Error(`upload ${up.status} ${uploadToken}`);
  const res = await fetch(`${API}/mediaItems:batchCreate`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ newMediaItems: [{ description: 'PixdeX spike (safe to delete)', simpleMediaItem: { fileName, uploadToken } }] }) });
  const j = await res.json();
  if (!res.ok) throw new Error(`batchCreate ${res.status} ${JSON.stringify(j)}`);
  const r = j.newMediaItemResults[0];
  if (!r.mediaItem) throw new Error(`create failed ${JSON.stringify(r.status)}`);
  const m = r.mediaItem;
  console.log('batchCreate:', JSON.stringify({ sentName: fileName, status: r.status, returnedName: m.filename, productUrl: m.productUrl, creationTime: m.mediaMetadata?.creationTime }));
  return m.id;
}

const report = [];
for (const [i, file] of files.entries()) {
  const sent = await fs.readFile(file);
  const base = path.basename(file).replace(/^.{8}-d-/, '');
  const name = `pixdex-spike-${sniff(sent) === 'image/jpeg' ? base.replace(/\.[^.]+$/, '.jpg') : base}`;
  const id = await upload(sent, name);
  const got = await fetch(`${API}/mediaItems/${id}`, { headers: auth });
  const item = await got.json();
  if (!got.ok) { console.log(`get by id ${got.status}: ${item.error?.message}`); report.push({ file: name, id, get: got.status }); continue; }
  const dl = await fetch(`${item.baseUrl}=d`);
  const back = Buffer.from(await dl.arrayBuffer());
  const row = { file: name, id, productUrl: item.productUrl, apiMetadata: item.mediaMetadata, downloadStatus: dl.status,
    sent: { bytes: sent.length, sha: sha(sent), ...(await tags(sent)) }, back: { bytes: back.length, type: dl.headers.get('content-type'), sha: sha(back), ...(await tags(back)) } };
  if (i === 0) row.secondUploadOfSameBytes = (await upload(sent, name)) === id ? 'SAME id (merged)' : 'NEW id (duplicate)';
  report.push(row);
  console.log(JSON.stringify(row, null, 2));
}
await fs.mkdir(path.join(here, 'out'), { recursive: true });
await fs.writeFile(path.join(here, 'out/upload-report.json'), JSON.stringify(report, null, 2));
console.log('\nOpen each productUrl and check the date and the map in Google Photos.');
