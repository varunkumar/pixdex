import { prepare, sliceRoute, type JourneyFrame } from './camera';
import { clamp } from './geo';
import { VEHICLE_SIZE, WALK_SWINGS } from './vehicles';
import type { JourneyData, LegMode, LngLat } from './types';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Pt = [number, number];

/** Everything over the map, in stage pixels (360 x 640). The caller scales the context. */
export interface OverlayFrame {
  theme: 'light' | 'dark';
  lines: { mode: LegMode; pts: Pt[] }[];
  dots: Pt[];
  /** `image` is a key of the images map: sedan, suv, plane or walk0 to walk7. */
  vehicle: { x: number; y: number; image: string; rotate: number; flip: boolean; alt: number } | null;
  /** `photos` are photo ids: keys of the images map. `at` is the progress in the stop, for the pop. */
  card: { x: number; y: number; photos: string[]; caption: string; at: number } | null;
  pill: { x: number; y: number; text: string } | null;
  title: { text: string; sub: string; opacity: number } | null;
}

export interface OverlayText {
  title: string;
  sub: string;
  outro: string;
}

const RED = '#e8202a';

/** The intro and outro text of a journey. */
export function overlayText(data: JourneyData, title: string, sub: string): OverlayText {
  const km = data.legs.reduce((n, l) => n + l.km, 0);
  const n = data.stops.length;
  return { title, sub, outro: `${n} ${n === 1 ? 'stop' : 'stops'} · ${Math.round(km).toLocaleString('en-US')} km` };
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

/** The overlay for one frame. `project` maps a point to stage pixels; `t` (seconds) drives the walk cycle. */
export function buildOverlay(frame: JourneyFrame, data: JourneyData, project: (p: LngLat) => Pt, text: OverlayText, t: number): OverlayFrame {
  const p = prepare(data);
  const lines: OverlayFrame['lines'] = [];
  for (let i = 0; i <= frame.drawn.full && i < p.routes.length; i++) {
    const pts = i < frame.drawn.full ? p.routes[i].line : sliceRoute(p.routes[i], frame.drawn.partKm);
    if (pts.length > 1) lines.push({ mode: data.legs[i].mode, pts: pts.map(project) });
  }
  const dots = frame.kind === 'intro' ? [] : p.pos.slice(0, frame.reached + 1).map(project);
  let vehicle: OverlayFrame['vehicle'] = null;
  if (frame.vehicle) {
    const v = frame.vehicle;
    const [x, y] = project(v.at);
    const angle = screenAngle(project, v.at, v.heading);
    if (v.mode === 'walk') {
      const step = v.moving ? Math.floor(t * 16) % WALK_SWINGS.length : 2;
      vehicle = { x, y, image: `walk${step}`, rotate: 0, flip: angle > 180, alt: 0 };
    } else {
      vehicle = { x, y, image: v.mode === 'flight' ? 'plane' : data.look.car, rotate: angle, flip: false, alt: v.alt };
    }
  }
  let card: OverlayFrame['card'] = null;
  if (frame.card >= 0) {
    const s = data.stops[frame.card];
    const [x, y] = project(p.pos[frame.card]);
    card = { x, y, photos: s.picks.slice(0, 2).map((k) => k.photoId), caption: s.name.split(',')[0], at: frame.cardAt };
  }
  const pill = frame.travelled != null && vehicle
    ? { x: vehicle.x, y: vehicle.y - (vehicle.image.startsWith('walk') ? 64 : 34 + 20 * vehicle.alt), text: `${frame.approx ? '~' : ''}${fmtKm(frame.travelled)}` }
    : null;
  let title: OverlayFrame['title'] = null;
  if (frame.kind === 'intro') title = { text: text.title, sub: text.sub, opacity: frame.title };
  if (frame.kind === 'outro') title = { text: text.outro, sub: text.title, opacity: frame.title };
  return { theme: data.look.theme, lines, dots, vehicle, card, pill, title };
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
    }
  }
  for (const [x, y] of o.dots) {
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fillStyle = dark ? '#eef1f5' : '#fff';
    ctx.fill();
    ctx.strokeStyle = RED;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  const v = o.vehicle;
  const img = v && images.get(v.image);
  if (v && img) {
    const walker = v.image.startsWith('walk');
    const [w, h] = walker ? VEHICLE_SIZE.walker : VEHICLE_SIZE[v.image as 'sedan' | 'suv' | 'plane'];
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
    ctx.fillStyle = dark ? '#eef1f5' : '#1d2129';
    ctx.font = `600 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(c.caption, w / 2, ph + 16, w - 10);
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
}
