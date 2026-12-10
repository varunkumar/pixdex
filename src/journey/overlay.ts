import { mercY, prepare, sliceRoute, STAGE, type Camera, type JourneyFrame } from './camera';
import { clamp } from './geo';
import { cardsOf } from './timeline';
import { VEHICLE_SIZE, WALK_SWINGS } from './vehicles';
import type { JourneyData, LegMode, LngLat } from './types';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Pt = [number, number];

/** Everything over the map, in stage pixels (360 x 640). The caller scales the context. */
export interface OverlayFrame {
  theme: 'light' | 'dark';
  lines: { mode: LegMode; pts: Pt[] }[];
  /** A numbered pin for each stop in front of the camera. `hop` is the lift of the current pin, in pixels (negative). */
  pins: { x: number; y: number; n: number; future: boolean; current: boolean; hop: number }[];
  /** `image` is a key of the images map: sedan, suv, plane, train or walk0 to walk7. */
  vehicle: { x: number; y: number; image: string; rotate: number; flip: boolean; alt: number } | null;
  /** `photos` are photo ids: keys of the images map. `at` is the progress in the stop, for the pop. */
  card: { x: number; y: number; n: number; photos: string[]; caption: string; at: number } | null;
  pill: { x: number; y: number; text: string } | null;
  title: { text: string; sub: string; opacity: number } | null;
  /** The opening card. `photo` is a key of the images map. */
  open: { photo: string | null; title: string; sub: string; stats: string | null; at: number } | null;
  close: { text: string; stats: string | null; credit: string | null; at: number } | null;
  /** The map credit in the corner, when there is no closing card to carry it. */
  credit: string | null;
}

export interface OverlayText {
  title: string;
  /** The dates, under the title. */
  sub: string;
  /** "5 stops · 412 km". */
  stats: string;
  /** "5 stops · 412 km · 5 days". */
  closeStats: string;
  /** The map credit, or null for the plain map. */
  credit: string | null;
}

export const CLOSING_TEXT = 'Until next time';

const RED = '#e8202a';

/** The text of the cards, the intro and the outro. `days` is the number of calendar days of the photos. */
export function overlayText(data: JourneyData, title: string, sub: string, o: { days?: number | null; credit?: string | null } = {}): OverlayText {
  const km = data.legs.reduce((n, l) => n + l.km, 0);
  const n = data.stops.length;
  const stats = `${n} ${n === 1 ? 'stop' : 'stops'} · ${Math.round(km).toLocaleString('en-US')} km`;
  const days = o.days ? ` · ${o.days} ${o.days === 1 ? 'day' : 'days'}` : '';
  return { title, sub, stats, closeStats: stats + days, credit: o.credit ?? null };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The dates of the journey for the opening card ("23–28 Jun 2012"), and its days for the closing card. Times are the camera's own. */
export function dateSpan(dateTimes: string[]): { sub: string; days: number | null } {
  const found = dateTimes
    .map((d) => /^(\d{4})-(\d{2})-(\d{2})/.exec(d))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]), at: Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) }))
    .sort((a, b) => a.at - b.at);
  if (!found.length) return { sub: '', days: null };
  const a = found[0];
  const b = found[found.length - 1];
  const day = (x: typeof a) => `${x.d} ${MONTHS[x.m]}`;
  let sub: string;
  if (a.at === b.at) sub = `${day(a)} ${a.y}`;
  else if (a.y === b.y && a.m === b.m) sub = `${a.d}–${b.d} ${MONTHS[a.m]} ${a.y}`;
  else if (a.y === b.y) sub = `${day(a)} – ${day(b)} ${a.y}`;
  else sub = `${day(a)} ${a.y} – ${day(b)} ${b.y}`;
  return { sub, days: Math.round((b.at - a.at) / 86_400_000) + 1 };
}

/** The distance of the camera from the map centre, in stage pixels: MapLibre's 0.5 / tan(fov / 2) x height. */
const CAMERA_PX = 1.5 * STAGE.h;
/** Points nearer than this (along the view) are not projected. A visible point at the largest pitch is much farther. */
export const NEAR = 0.1 * CAMERA_PX;

/**
 * The depth of a point along the view of the camera, in stage pixels. The map centre is at CAMERA_PX. A tilted camera
 * has points behind it (negative): MapLibre projects them to mirrored places, which drew stray red lines.
 */
export function depthOf(cam: Camera, p: LngLat): number {
  const ws = 512 * 2 ** cam.zoom;
  const b = (cam.bearing * Math.PI) / 180;
  const tilt = (cam.pitch * Math.PI) / 180;
  const [fx, fy] = [Math.sin(b), -Math.cos(b)];
  const dx = ((p[0] - cam.center[0]) / 360) * ws;
  const dy = (mercY(p[1]) - mercY(cam.center[1])) * ws;
  // The camera is above a ground point behind the centre: centre - forward x CAMERA_PX x sin(pitch).
  return (dx * fx + dy * fy + CAMERA_PX * Math.sin(tilt)) * Math.sin(tilt) + CAMERA_PX * Math.cos(tilt) ** 2;
}

const latOf = (y: number) => (Math.asin(Math.tanh((0.5 - y) * 2 * Math.PI)) * 180) / Math.PI;

/** The parts of a line in front of the near plane. A part ends where the line crosses the plane. */
export function clipLine(cam: Camera, pts: LngLat[]): LngLat[][] {
  const out: LngLat[][] = [];
  let run: LngLat[] = [];
  const cross = (a: LngLat, b: LngLat, da: number, db: number): LngLat => {
    const f = (NEAR - da) / (db - da);
    // Depth is linear in Mercator x and y, so the cut point is exact there.
    return [a[0] + (b[0] - a[0]) * f, latOf(mercY(a[1]) + (mercY(b[1]) - mercY(a[1])) * f)];
  };
  let prev: LngLat | null = null;
  let dPrev = 0;
  for (const p of pts) {
    const d = depthOf(cam, p);
    if (prev) {
      if (dPrev >= NEAR && d < NEAR) {
        run.push(cross(prev, p, dPrev, d));
        out.push(run);
        run = [];
      } else if (dPrev < NEAR && d >= NEAR) run.push(cross(prev, p, dPrev, d));
    }
    if (d >= NEAR) run.push(p);
    prev = p;
    dPrev = d;
  }
  if (run.length) out.push(run);
  return out.filter((r) => r.length > 1);
}

/** The lift of the current pin at progress `f` in its stop: a drop from 14 px, a small bounce, then rest. */
function hopAt(f: number): number {
  const u = f / 0.35;
  if (u >= 0.8) return 0;
  if (u < 0.4) return -14 * (1 - u / 0.4);
  if (u < 0.6) return -4 * ((u - 0.4) / 0.2);
  return -4 * (1 - (u - 0.6) / 0.2);
}

/** 230 m, 4.3 km, 1,234 km. */
export function fmtKm(k: number): string {
  if (k < 1) return `${Math.round(k * 100) * 10} m`;
  if (k < 10) return `${k.toFixed(1)} km`;
  return `${Math.round(k).toLocaleString('en-US')} km`;
}

/** The screen angle of a heading: project a short step ahead, so the tilt and the map bearing are both in it. */
function screenAngle(project: (p: LngLat) => Pt, at: LngLat, heading: number): number {
  const h = (heading * Math.PI) / 180;
  const s = 0.0005;
  const ahead: LngLat = [at[0] + (Math.sin(h) * s) / (Math.cos((at[1] * Math.PI) / 180) || 1e-6), at[1] + Math.cos(h) * s];
  const [x0, y0] = project(at);
  const [x1, y1] = project(ahead);
  return ((Math.atan2(x1 - x0, -(y1 - y0)) * 180) / Math.PI + 360) % 360;
}

/**
 * The overlay for one frame. `project` maps a point to stage pixels; `t` (seconds) drives the walk cycle.
 * `still` removes the pin hop, for a viewer who asks for reduced motion.
 */
export function buildOverlay(
  frame: JourneyFrame,
  data: JourneyData,
  project: (p: LngLat) => Pt,
  text: OverlayText,
  t: number,
  { still = false }: { still?: boolean } = {},
): OverlayFrame {
  const p = prepare(data);
  const cards = cardsOf(data);
  const lines: OverlayFrame['lines'] = [];
  for (let i = 0; i <= frame.drawn.full && i < p.routes.length; i++) {
    const pts = i < frame.drawn.full ? p.routes[i].line : sliceRoute(p.routes[i], frame.drawn.partKm);
    for (const part of clipLine(frame, pts)) lines.push({ mode: data.legs[i].mode, pts: part.map(project) });
  }
  const pins: OverlayFrame['pins'] = [];
  p.pos.forEach((at, i) => {
    // A stop with no place borrows the place of a neighbour: its pin would cover that pin.
    const s = data.stops[i];
    if (!s || s.lat == null || s.lon == null || depthOf(frame, at) < NEAR) return;
    const [x, y] = project(at);
    const current = frame.kind === 'stop' && i === frame.reached;
    pins.push({ x, y, n: i + 1, future: i > frame.reached, current, hop: current && !still ? hopAt(frame.cardAt) : 0 });
  });
  let vehicle: OverlayFrame['vehicle'] = null;
  if (frame.vehicle && depthOf(frame, frame.vehicle.at) >= NEAR) {
    const v = frame.vehicle;
    const [x, y] = project(v.at);
    const angle = screenAngle(project, v.at, v.heading);
    if (v.mode === 'walk') {
      const step = v.moving ? Math.floor(t * 16) % WALK_SWINGS.length : 2;
      vehicle = { x, y, image: `walk${step}`, rotate: 0, flip: angle > 180, alt: 0 };
    } else {
      vehicle = { x, y, image: v.mode === 'flight' ? 'plane' : v.mode === 'train' ? 'train' : data.look.car, rotate: angle, flip: false, alt: v.alt };
    }
  }
  let card: OverlayFrame['card'] = null;
  if (frame.card >= 0) {
    const s = data.stops[frame.card];
    const [x, y] = project(p.pos[frame.card]);
    card = { x, y, n: frame.card + 1, photos: s.picks.slice(0, 2).map((k) => k.photoId), caption: s.name.split(',')[0], at: frame.cardAt };
  }
  const pill = frame.travelled != null && vehicle
    ? { x: vehicle.x, y: vehicle.y - (vehicle.image.startsWith('walk') ? 64 : 34 + 20 * vehicle.alt), text: `${frame.approx ? '~' : ''}${fmtKm(frame.travelled)}` }
    : null;
  let title: OverlayFrame['title'] = null;
  if (frame.kind === 'intro' && !cards.open.on) title = { text: text.title, sub: text.sub, opacity: frame.title };
  if (frame.kind === 'outro' && !cards.close.on) title = { text: text.stats, sub: text.title, opacity: frame.title };
  let open: OverlayFrame['open'] = null;
  if (frame.kind === 'open') {
    const picks = data.stops.flatMap((s) => s.picks.map((k) => k.photoId));
    const photo = cards.open.photoId && picks.includes(cards.open.photoId) ? cards.open.photoId : (picks[0] ?? null);
    open = { photo, title: cards.open.text ?? text.title, sub: cards.open.sub ?? text.sub, stats: cards.open.stats ? text.stats : null, at: frame.cardAt };
  }
  const close: OverlayFrame['close'] =
    frame.kind === 'close'
      ? { text: cards.close.text ?? CLOSING_TEXT, stats: cards.close.stats ? text.closeStats : null, credit: text.credit, at: frame.cardAt }
      : null;
  const credit = cards.close.on ? null : text.credit;
  return { theme: data.look.theme, lines, pins, vehicle, card, pill, title, open, close, credit };
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function path(ctx: Ctx, pts: Pt[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
}

/** Draws `img` to cover the box, cropped to its centre. */
function cover(ctx: Ctx, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, w: number, h: number) {
  const k = Math.max(w / img.width, h / img.height);
  const sw = w / k;
  const sh = h / k;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const backOut = (f: number) => 1 + 2.70158 * (f - 1) ** 3 + 1.70158 * (f - 1) ** 2;

/** One drawing of the overlay, for the screen and the video. Images that are not loaded yet are left out. */
export function drawOverlay(ctx: Ctx, o: OverlayFrame, images: Map<string, CanvasImageSource & { width: number; height: number }>): void {
  const dark = o.theme === 'dark';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const l of o.lines) {
    if (l.mode === 'flight') {
      path(ctx, l.pts);
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(232,32,42,.18)';
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.setLineDash([8, 4.8]);
      ctx.strokeStyle = dark ? '#ff4b52' : RED;
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      path(ctx, l.pts);
      ctx.strokeStyle = dark ? 'rgba(11,13,17,.8)' : 'rgba(255,255,255,.8)';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = RED;
      ctx.lineWidth = 4.5;
      ctx.stroke();
      if (l.mode === 'train') {
        // Rail ties: short light dashes across the red line.
        ctx.setLineDash([2, 6]);
        ctx.strokeStyle = dark ? 'rgba(11,13,17,.85)' : 'rgba(255,255,255,.9)';
        ctx.lineWidth = 7;
        ctx.lineCap = 'butt';
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
      }
    }
  }
  for (const pin of o.pins) drawPin(ctx, pin);

  const v = o.vehicle;
  const img = v && images.get(v.image);
  if (v && img) {
    const walker = v.image.startsWith('walk');
    const [w, h] = walker ? VEHICLE_SIZE.walker : VEHICLE_SIZE[v.image as 'sedan' | 'suv' | 'plane' | 'train'];
    const k = 1 + 0.7 * v.alt;
    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate((v.rotate * Math.PI) / 180);
    if (v.flip) ctx.scale(-1, 1);
    ctx.scale(k, k);
    ctx.shadowColor = walker ? (dark ? 'rgba(255,255,255,.5)' : 'rgba(0,0,0,.35)') : `rgba(0,0,0,${0.45 - 0.15 * v.alt})`;
    ctx.shadowBlur = walker ? 3 : 3 + 4 * v.alt;
    ctx.shadowOffsetX = v.image === 'plane' ? 6 + 22 * v.alt : 0;
    ctx.shadowOffsetY = walker ? 1 : v.image === 'plane' ? 8 + 26 * v.alt : 3;
    ctx.drawImage(img, -w / 2, walker ? -h + 4 : -h / 2, w, h);
    ctx.restore();
  }

  const c = o.card;
  if (c) {
    const two = c.photos.length === 2;
    const [pw, ph] = two ? [96, 120] : [150, 100];
    const n = Math.max(1, c.photos.length);
    const w = n * pw + (n - 1) * 4 + 10;
    const h = ph + 26;
    const grow = clamp(c.at / 0.12, 0, 1);
    const shrink = clamp((0.97 - c.at) / 0.06, 0, 1);
    const s = backOut(grow) * shrink;
    ctx.save();
    ctx.globalAlpha = clamp(grow * 2, 0, 1) * shrink;
    ctx.translate(c.x, c.y - 36);
    ctx.scale(s, s);
    ctx.translate(-w / 2, -h);
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    roundRect(ctx, 0, 0, w, h, 8);
    ctx.fillStyle = dark ? '#20242c' : '#fff';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    c.photos.forEach((id, i) => {
      const x = 5 + i * (pw + 4);
      ctx.save();
      roundRect(ctx, x, 5, pw, ph, 4);
      ctx.clip();
      const pic = images.get(id);
      if (pic) cover(ctx, pic, x, 5, pw, ph);
      else {
        ctx.fillStyle = dark ? '#2c313b' : '#e6e9ee';
        ctx.fillRect(x, 5, pw, ph);
      }
      ctx.restore();
    });
    ctx.font = `600 12px ${FONT}`;
    const tw = Math.min(ctx.measureText(c.caption).width, w - 40);
    const x0 = (w - (tw + 26)) / 2;
    ctx.beginPath();
    ctx.arc(x0 + 10, ph + 16, 10, 0, Math.PI * 2);
    ctx.fillStyle = RED;
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(c.n), x0 + 10, ph + 16.5);
    ctx.fillStyle = dark ? '#eef1f5' : '#1d2129';
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText(c.caption, x0 + 26, ph + 16, w - 40);
    ctx.restore();
  }

  if (o.pill) {
    ctx.save();
    ctx.font = `700 13px ${FONT}`;
    const w = ctx.measureText(o.pill.text).width + 18;
    ctx.shadowColor = 'rgba(0,0,0,.25)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    roundRect(ctx, o.pill.x - w / 2, o.pill.y - 11, w, 22, 7);
    ctx.fillStyle = RED;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(o.pill.text, o.pill.x, o.pill.y + 0.5);
    ctx.restore();
  }

  if (o.title && o.title.opacity > 0) {
    ctx.save();
    ctx.globalAlpha = o.title.opacity;
    ctx.font = `800 22px ${FONT}`;
    const w = Math.min(320, Math.max(ctx.measureText(o.title.text).width, 140) + 40);
    const x = 180 - w / 2;
    const y = 250;
    ctx.shadowColor = 'rgba(0,0,0,.3)';
    ctx.shadowBlur = 20;
    roundRect(ctx, x, y, w, 76, 12);
    ctx.fillStyle = dark ? 'rgba(20,23,29,.9)' : 'rgba(255,255,255,.92)';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = dark ? '#eef1f5' : '#1d2129';
    ctx.fillText(o.title.text, 180, y + 30, w - 20);
    ctx.font = `500 13px ${FONT}`;
    ctx.fillStyle = dark ? '#aab1bd' : '#5b6372';
    ctx.fillText(o.title.sub, 180, y + 55, w - 20);
    ctx.restore();
  }
  if (o.close) drawClose(ctx, o.close);
  if (o.open) drawOpen(ctx, o.open, images);
  if (o.credit) drawCredit(ctx, o.credit, dark);
}

/** A map pin like a Google Maps marker, 24 x 34 px, with its tip on the place and the stop number in its head. */
function drawPin(ctx: Ctx, pin: OverlayFrame['pins'][number]) {
  const k = pin.current ? 1.25 : 1;
  ctx.save();
  ctx.globalAlpha = pin.future ? 0.55 : 1;
  ctx.translate(pin.x, pin.y + pin.hop);
  ctx.scale(k, k);
  // The SVG path M15 41C15 41 2 25.5 2 15a13 13 0 0 1 26 0c0 10.5-13 26-13 26z in a 30 x 42 box.
  ctx.save();
  ctx.scale(24 / 30, 34 / 42);
  ctx.translate(-15, -41);
  ctx.beginPath();
  ctx.moveTo(15, 41);
  ctx.bezierCurveTo(15, 41, 2, 25.5, 2, 15);
  ctx.arc(15, 15, 13, Math.PI, 0);
  ctx.bezierCurveTo(28, 25.5, 15, 41, 15, 41);
  ctx.closePath();
  ctx.restore();
  ctx.shadowColor = 'rgba(0,0,0,.3)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = pin.future ? '#868e96' : '#ea4335';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = pin.future ? '#495057' : '#a52714';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `700 10px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(pin.n), 0, -34 + 12);
  ctx.restore();
}

/** The opening card: the photo over the whole frame, the title, the dates and the stats. It fades to the map. */
function drawOpen(ctx: Ctx, c: NonNullable<OverlayFrame['open']>, images: Map<string, CanvasImageSource & { width: number; height: number }>) {
  const { w, h } = STAGE;
  ctx.save();
  ctx.globalAlpha = c.at > 0.85 ? clamp((1 - c.at) / 0.15, 0, 1) : 1;
  ctx.fillStyle = '#1d2129';
  ctx.fillRect(0, 0, w, h);
  const pic = c.photo ? images.get(c.photo) : undefined;
  if (pic) {
    const z = 1 + 0.06 * c.at;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(z, z);
    cover(ctx, pic, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  const g = ctx.createLinearGradient(0, h * 0.5, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,.78)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha *= clamp(c.at / 0.15, 0, 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  ctx.font = `800 28px ${FONT}`;
  ctx.fillText(c.title, 24, 520, w - 48);
  ctx.font = `500 15px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  if (c.sub) ctx.fillText(c.sub, 24, 548, w - 48);
  if (c.stats) {
    ctx.font = `700 13px ${FONT}`;
    const tw = ctx.measureText(c.stats).width + 20;
    roundRect(ctx, 24, 566, tw, 26, 13);
    ctx.fillStyle = RED;
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.stats, 34, 579.5);
  }
  ctx.restore();
}

/** The closing card: a dark veil over the whole route, the text, the stats and the map credit. */
function drawClose(ctx: Ctx, c: NonNullable<OverlayFrame['close']>) {
  const { w, h } = STAGE;
  ctx.save();
  ctx.globalAlpha = clamp(c.at / 0.2, 0, 1);
  ctx.fillStyle = 'rgba(11,13,20,.62)';
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.font = `800 26px ${FONT}`;
  ctx.fillText(c.text, w / 2, 300, w - 48);
  if (c.stats) {
    ctx.font = `600 15px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillText(c.stats, w / 2, 336, w - 48);
  }
  if (c.credit) {
    ctx.font = `500 10px ${FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.fillText(c.credit, w / 2, h - 28, w - 24);
  }
  ctx.restore();
}

/** The map credit in the lower left corner, on a light strip so that it reads on any map. */
function drawCredit(ctx: Ctx, credit: string, dark: boolean) {
  ctx.save();
  ctx.font = `500 9px ${FONT}`;
  const tw = ctx.measureText(credit).width + 10;
  roundRect(ctx, 4, STAGE.h - 18, tw, 14, 4);
  ctx.fillStyle = dark ? 'rgba(20,23,29,.7)' : 'rgba(255,255,255,.75)';
  ctx.fill();
  ctx.fillStyle = dark ? '#cfd4dc' : '#3b4250';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(credit, 9, STAGE.h - 10.5);
  ctx.restore();
}
