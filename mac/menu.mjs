// The PixdeX menu bar item (SwiftBar, streamable). `pixdex.1m.sh` starts it.
// Top right: originals. Bottom left: indexer. Bottom right: iPhone install. The marks add up.
import { execFile } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { connect } from 'node:net';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateDir = path.join(homedir(), '.local/state');
const HOLD_MS = 3000;

export function readState({ serverUp, tunnelUp, indexing, installerRunning, transfer, status, progress, now }) {
  const down = !serverUp || !tunnelUp;
  const serving = !down && !!transfer && (transfer.active > 0 || now - transfer.at < HOLD_MS);
  let [install = '', time = '', detail = '', last = ''] = status ?? [];
  if ((install === 'installing' || install === 'waiting') && !installerRunning) {
    [install, detail] = ['failed', 'The install stopped before it finished.'];
  }
  const badges = [];
  if (down) badges.push('down');
  if (serving) badges.push('serving');
  if (indexing) badges.push('index');
  const mark = { installing: 'install', waiting: 'wait', failed: 'failed' }[install];
  if (mark) badges.push(mark);
  return { badges, serverUp, tunnelUp, serving, files: transfer?.active ?? 0, indexing, progress, install, time, detail, last };
}

// Text from files and logs must not add SwiftBar parameters.
const clean = (text) => text.replace(/[|\n\r]/g, ' ').slice(0, 160);

export function menuLines(state) {
  const originals = !state.serverUp ? 'Down: the server does not run'
    : !state.tunnelUp ? 'Down: the tunnel does not run'
    : state.serving ? `Serving ${Math.max(state.files, 1)} file(s)` : 'Ready';
  const lines = [`Originals: ${originals}`, `Indexer: ${state.indexing ? 'Running' : 'Idle'}`];
  if (state.indexing && state.progress) lines.push(`${clean(state.progress)} | size=11`);
  const app = { installing: 'Building and installing', waiting: 'Waiting', failed: `Failed ${state.time}` }[state.install];
  lines.push(`iPhone app: ${app ?? (state.last || 'No scheduled install yet')}`);
  if (state.detail) lines.push(`${clean(state.detail)} | size=11`);
  if (app && state.last) lines.push(`Last good: ${clean(state.last)} | size=11`);
  lines.push('---');
  if (state.install !== 'installing' && state.install !== 'waiting') {
    lines.push(`Install now | bash=/bin/launchctl param1=kickstart param2=gui/${process.getuid()}/app.pixdex.ios-install terminal=false`);
  }
  lines.push(`Open install log | bash=/usr/bin/open param1=${path.join(stateDir, 'pixdex-ios.log')} terminal=false`);
  return lines;
}

// `run` is not a SwiftBar parameter. It makes the text of each process differ: a manual refresh dims the item until
// the content changes.
export const frameText = (image, lines, run = process.pid) => `~~~\n${[`| image=${image} width=20 height=20 run=${run}`, '---', ...lines].join('\n')}\n`;

// Icons: the PixdeX logo, with a corner replaced by a coloured outline mark. The plate makes it show on any
// wallpaper: the menu bar is transparent.
const THEMES = {
  Dark: { plate: '#1b2233', white: '#FFFFFF', cyan: '#00E5F5', purple: '#A855F7', green: '#4ade80', red: '#f87171', violet: '#c084fc', blue: '#38bdf8', amber: '#fbbf24' },
  Light: { plate: '#f4f4f5', white: '#27272a', cyan: '#0891b2', purple: '#7e22ce', green: '#15803d', red: '#dc2626', violet: '#7e22ce', blue: '#0369a1', amber: '#b45309' },
};
export const FRAMES = 4;
const ANIMATED = ['serving', 'index', 'install', 'wait'];
const CORNERS = { down: [262, 0], serving: [262, 0], index: [0, 262], install: [262, 262], wait: [262, 262], failed: [262, 262] };
const line = (d, color) => `<path d="${d}" stroke="${color}" stroke-width="2.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
const shift = (x, y, body) => `<g transform="translate(${x} ${y})">${body}</g>`;

function mark(name, frame, t) {
  const step = [0, 1, 2, 1][frame] - 1; // -1, 0, 1, 0
  switch (name) {
    // Up (the Mac sends) is red, down is green, as for network traffic.
    case 'serving': return shift(0, -step * 1.5, line('M8 20V5M3.5 9.5L8 5l4.5 4.5', t.red))
      + shift(0, step * 1.5, line('M16 4v15M11.5 14.5L16 19l4.5-4.5', t.green));
    case 'down': return line('M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5zM3 3l18 18', t.red);
    case 'index': {
      const [x, y] = [[0, -1.5], [1.5, 0], [0, 1.5], [-1.5, 0]][frame];
      return shift(x, y, line('M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M15.5 15.5L21 21', t.violet));
    }
    case 'install': return shift(0, step * 1.5, line('M12 3v12M6.5 10l5.5 5.5L17.5 10', t.blue)) + line('M4 21h16', t.blue);
    case 'wait': return `<g transform="translate(12 12) rotate(${frame * 45}) scale(0.88) translate(-12 -12)">${line('M5 3h14M5 21h14M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9', t.amber)}</g>`;
    default: return line('M12 3L2 20.5h20zM12 10v4.5M12 17.5v.1', t.red);
  }
}

export function iconSvg(logoSvg, badges, theme, frame) {
  const t = THEMES[theme] ?? THEMES.Dark;
  const art = logoSvg.replace(/<\/?svg[^>]*>|<title>.*<\/title>/g, '')
    .replaceAll('#FFFFFF', t.white).replaceAll('#00E5F5', t.cyan).replaceAll('#A855F7', t.purple);
  const dot = art.match(/<circle[^>]*\/>/)?.[0] ?? '';
  const holes = badges.map((n) => `<rect x="${CORNERS[n][0] - 26}" y="${CORNERS[n][1] - 26}" width="302" height="302" rx="70" fill="#000"/>`).join('');
  const marks = badges.map((n) => `<g transform="translate(${CORNERS[n].join(' ')}) scale(${250 / 24})">${mark(n, frame, t)}</g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 512 512" fill="none">`
    + `<rect width="512" height="512" rx="128" fill="${t.plate}"/><g transform="translate(46 46) scale(0.82)">`
    + `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"><rect width="512" height="512" fill="#fff"/>${holes}</mask>`
    + `<g mask="url(#m)">${art.replace(dot, '')}</g>${dot}${marks}</g></svg>`;
}

const run = (file, args) => new Promise((resolve) => execFile(file, args, (error, out) => resolve(error ? '' : out)));
const running = async (pattern) => (await run('/usr/bin/pgrep', ['-f', pattern])) !== '';
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' });
    const end = (open) => { socket.destroy(); resolve(open); };
    socket.setTimeout(1000, () => end(false));
    socket.once('connect', () => end(true));
    socket.once('error', () => end(false));
  });
}

async function slowProbe() {
  const port = Number(read(path.join(repo, 'agent/.env')).match(/^ORIGINALS_PORT=(\d+)/m)?.[1] ?? 8787);
  const [serverUp, tunnelUp, indexing, installerRunning, appearance] = await Promise.all([
    portOpen(port),
    running('cloudflared tunnel .*pixdex-originals'),
    running('src/cli\\.ts (index-(local|drive|batch)|backfill-)'),
    running('mac/scheduled-install\\.sh'),
    run('/usr/bin/defaults', ['read', '-g', 'AppleInterfaceStyle']),
  ]);
  const progress = indexing
    ? read(path.join(repo, 'agent/.index-state/batch.log')).trimEnd().split('\n').findLast((l) => l.includes('Progress:')) ?? ''
    : '';
  return { serverUp, tunnelUp, indexing, installerRunning, progress, theme: appearance.trim() === 'Dark' ? 'Dark' : 'Light' };
}

async function main() {
  const sharp = createRequire(path.join(repo, 'agent/package.json'))('sharp');
  const logo = read(path.join(repo, 'public/pixdex-icon.svg'));
  const cache = new Map();
  const png = async (badges, theme, frame) => {
    const key = `${badges}/${theme}/${frame}`;
    if (!cache.has(key)) {
      cache.set(key, (await sharp(Buffer.from(iconSvg(logo, badges, theme, frame))).png().toBuffer()).toString('base64'));
    }
    return cache.get(key);
  };
  let slow;
  let slowAt = 0;
  let printed = '';
  let frame = 0;
  for (;;) {
    const now = Date.now();
    // Process checks are costly: every 3 seconds. The two small files: every tick.
    if (!slow || now - slowAt >= 3000) [slow, slowAt] = [await slowProbe(), now];
    let transfer = null;
    try { transfer = JSON.parse(read(path.join(stateDir, 'pixdex-originals.json'))); } catch { /* none yet */ }
    const text = read(path.join(stateDir, 'pixdex-ios.status'));
    // A new install must not look failed until the next process check.
    if (/^(installing|waiting)\n/.test(text) && !slow.installerRunning) [slow, slowAt] = [await slowProbe(), now];
    const state = readState({ ...slow, transfer, status: text ? text.split('\n') : null, now });
    const moving = state.badges.some((b) => ANIMATED.includes(b));
    frame = moving ? (frame + 1) % FRAMES : 0;
    const out = frameText(await png(state.badges, slow.theme, frame), menuLines(state));
    if (out !== printed) {
      process.stdout.write(out);
      printed = out;
    }
    await new Promise((resolve) => setTimeout(resolve, moving ? 300 : 1000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main();
