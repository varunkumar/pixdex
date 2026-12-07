// THROWAWAY SPIKE 2. Run: node spikes/photos-picker/pick2.mjs
// Phase 1: two Picker sessions, pick the SAME 3 photos (use the favourites filter, then an album search). Compare ids and bytes.
// Phase 2: sign in with photoslibrary.readonly and try to fetch those ids from the Library API.
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries((await fs.readFile(path.join(here, '../../agent/.env'), 'utf-8')).split('\n')
  .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]));
const ID = env.GOOGLE_OAUTH_CLIENT_ID, SECRET = env.GOOGLE_OAUTH_CLIENT_SECRET;
const PORT = 53683, REDIRECT = `http://localhost:${PORT}/oauth2callback`;
const PICKER = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
const LIBRARY = 'https://www.googleapis.com/auth/photoslibrary.readonly';

const tokenReq = async (p) => { const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: ID, client_secret: SECRET, ...p }) });
  const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j; };

async function accessToken(scope, file) {
  const f = path.join(here, file);
  try { const s = JSON.parse(await fs.readFile(f, 'utf-8')); if (s.refresh_token) return (await tokenReq({ grant_type: 'refresh_token', refresh_token: s.refresh_token })).access_token; } catch {}
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: ID, redirect_uri: REDIRECT, response_type: 'code', scope, access_type: 'offline', prompt: 'consent' });
  const code = await new Promise((res, rej) => { const s = http.createServer((q, a) => { const c = new URL(q.url, REDIRECT).searchParams.get('code'); a.end(c ? 'Done. Close this tab.' : 'No code.'); s.close(); c ? res(c) : rej(new Error('no code')); }).listen(PORT); exec(`open "${url}"`); });
  const t = await tokenReq({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT });
  console.log('granted scope:', t.scope);
  await fs.writeFile(f, JSON.stringify(t), { mode: 0o600 });
  return t.access_token;
}

const ptoken = await accessToken(PICKER, '.picker-token.json');
const pauth = { authorization: `Bearer ${ptoken}` };
const api = async (p, init = {}) => { const r = await fetch(`https://photospicker.googleapis.com/v1${p}`, { ...init, headers: { ...pauth, 'content-type': 'application/json' } });
  const b = await r.text(); if (!r.ok) throw new Error(`${p}: ${r.status} ${b}`); return b ? JSON.parse(b) : {}; };

async function pickSession(label, max) {
  const s = await api('/sessions', { method: 'POST', body: JSON.stringify({ pickingConfig: { maxItemCount: String(max) } }) });
  console.log(`\n[${label}] maxItemCount=${s.pickingConfig?.maxItemCount}. Pick the SAME 3 photos as in the other session:\n${s.pickerUri}/autoclose\n`);
  exec(`open "${s.pickerUri}/autoclose"`);
  let cur = s; const end = Date.now() + 15 * 60 * 1000;
  while (!cur.mediaItemsSet) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 5000)); cur = await api(`/sessions/${s.id}`); process.stdout.write('.'); }
  const items = []; let pt = '';
  do { const p = await api(`/mediaItems?sessionId=${s.id}&pageSize=100${pt ? `&pageToken=${pt}` : ''}`); items.push(...(p.mediaItems ?? [])); pt = p.nextPageToken ?? ''; } while (pt);
  const out = [];
  for (const it of items) {
    const r = await fetch(it.mediaFile.baseUrl + '=d', { headers: pauth });
    out.push({ id: it.id, name: it.mediaFile.filename, createTime: it.createTime, sha: crypto.createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex').slice(0, 16) });
  }
  await fetch(`https://photospicker.googleapis.com/v1/sessions/${s.id}`, { method: 'DELETE', headers: pauth });
  console.log(`\n[${label}] ${out.length} items`);
  return out;
}

const a = await pickSession('A', 500);
console.log('\nSession A picked: ' + a.map((x) => x.name).join(', ') + '\nIn session B pick exactly these files. Tip: an album that holds only these photos makes it easy.');
await new Promise((r) => setTimeout(r, 4000));
const b = await pickSession('B', 500);
console.log('\nPhase 1: same photo in two sessions?');
for (const x of a) {
  const y = b.find((z) => z.name === x.name && z.createTime === x.createTime);
  console.log(x.name, y ? `id ${x.id === y.id ? 'SAME' : 'DIFFERENT'}, bytes ${x.sha === y.sha ? 'SAME' : 'DIFFERENT'}` : 'not picked in B');
}
await fs.writeFile(path.join(here, 'out/two-sessions.json'), JSON.stringify({ a, b }, null, 2));

if (process.env.SKIP_LIBRARY) process.exit(0);
console.log('\nPhase 2: Library API with photoslibrary.readonly');
try {
  const ltoken = await accessToken(`${LIBRARY} ${PICKER}`, '.library-token.json');
  const lauth = { authorization: `Bearer ${ltoken}` };
  for (const [label, url] of [
    ['GET mediaItems/{id}', `https://photoslibrary.googleapis.com/v1/mediaItems/${a[0].id}`],
    ['GET mediaItems:batchGet', `https://photoslibrary.googleapis.com/v1/mediaItems:batchGet?mediaItemIds=${a[0].id}`],
    ['GET mediaItems (list)', 'https://photoslibrary.googleapis.com/v1/mediaItems?pageSize=3'],
  ]) {
    const r = await fetch(url, { headers: lauth });
    console.log(label, r.status, (await r.text()).replace(/\s+/g, ' ').slice(0, 300));
  }
} catch (e) { console.log('Library sign-in failed:', String(e.message).slice(0, 300)); }
