import { clamp } from './geo';

/** The vehicle images, drawn pointing north. The video draws them on a canvas, so they have no CSS animation. */
export type VehicleKind = 'sedan' | 'suv' | 'plane' | 'train';

/** The size of each image in CSS pixels at scale 1. */
export const VEHICLE_SIZE = { sedan: [22, 44], suv: [22, 44], plane: [54, 54], train: [18, 76], walker: [31, 54] } as const;

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => clamp(Math.round(((n >> s) & 255) * f), 0, 255);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

const GLASS = '#1b2633';
const svg = (w: number, h: number, box: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${w}" height="${h}">${body}</svg>`;

function car(kind: 'sedan' | 'suv', c: string): string {
  const dark = shade(c, 0.72);
  const lite = shade(c, 1.18);
  const grad = `<defs><linearGradient id="body" x1="0" x2="1"><stop offset="0" stop-color="${dark}"/><stop offset=".25" stop-color="${c}"/><stop offset=".5" stop-color="${lite}"/><stop offset=".75" stop-color="${c}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>`;
  const [w, h] = VEHICLE_SIZE[kind];
  if (kind === 'suv')
    return svg(w, h, '0 0 40 80', `${grad}
<rect x="1" y="22" width="4" height="4" rx="1" fill="${dark}"/><rect x="35" y="22" width="4" height="4" rx="1" fill="${dark}"/>
<rect x="4" y="3" width="32" height="74" rx="6" fill="url(#body)" stroke="rgba(0,0,0,.4)" stroke-width=".8"/>
<rect x="6" y="4" width="8" height="3" rx="1" fill="#fffbe0"/><rect x="26" y="4" width="8" height="3" rx="1" fill="#fffbe0"/>
<path d="M8 19 L32 19 L30 29 L10 29Z" fill="${GLASS}"/><rect x="10" y="29" width="20" height="34" rx="2" fill="${lite}" opacity=".9"/>
<line x1="12" y1="31" x2="12" y2="61" stroke="${dark}" stroke-width="1.4"/><line x1="28" y1="31" x2="28" y2="61" stroke="${dark}" stroke-width="1.4"/>
<path d="M10 63 L30 63 L31 70 L9 70Z" fill="${GLASS}"/>
<rect x="6" y="73" width="7" height="3" rx="1" fill="#ff3b30"/><rect x="27" y="73" width="7" height="3" rx="1" fill="#ff3b30"/>`);
  return svg(w, h, '0 0 40 80', `${grad}
<rect x="1" y="24" width="4" height="3.5" rx="1.5" fill="${dark}"/><rect x="35" y="24" width="4" height="3.5" rx="1.5" fill="${dark}"/>
<rect x="5" y="3" width="30" height="74" rx="12" fill="url(#body)" stroke="rgba(0,0,0,.4)" stroke-width=".8"/>
<path d="M8 8 Q20 1 32 8" fill="none" stroke="${dark}" stroke-width="1"/>
<rect x="8" y="5" width="6" height="3.5" rx="1.7" fill="#fffbe0"/><rect x="26" y="5" width="6" height="3.5" rx="1.7" fill="#fffbe0"/>
<path d="M9 23 Q20 17 31 23 L29 34 Q20 31.5 11 34Z" fill="${GLASS}"/>
<rect x="11" y="34" width="18" height="20" rx="4" fill="${lite}" opacity=".85"/>
<path d="M11 54 Q20 56.5 29 54 L31 63 Q20 66.5 9 63Z" fill="${GLASS}"/>
<rect x="8" y="72" width="7" height="3" rx="1.5" fill="#ff3b30"/><rect x="25" y="72" width="7" height="3" rx="1.5" fill="#ff3b30"/>`);
}

function plane(c: string): string {
  const dark = shade(c, 0.75);
  const [w, h] = VEHICLE_SIZE.plane;
  return svg(w, h, '0 0 80 80', `
<path d="M45 30 L77 47 L77 52 L45 44Z M35 30 L3 47 L3 52 L35 44Z" fill="#e3e6eb" stroke="rgba(0,0,0,.25)" stroke-width=".6"/>
<path d="M73 45 L77 47 L77 52 L73 51Z M7 45 L3 47 L3 52 L7 51Z" fill="${c}"/>
<rect x="52" y="37" width="5" height="10" rx="2.2" fill="#9aa1ab"/><rect x="23" y="37" width="5" height="10" rx="2.2" fill="#9aa1ab"/>
<path d="M40 3 C44.5 3 45 12 45 20 L45 60 L40 75 L35 60 L35 20 C35 12 35.5 3 40 3Z" fill="#fafbfc" stroke="rgba(0,0,0,.25)" stroke-width=".6"/>
<rect x="38.6" y="14" width="2.8" height="50" fill="${c}"/>
<path d="M43.5 63 L56 71 L56 75 L40 72 L24 75 L24 71 L36.5 63Z" fill="${c}" stroke="${dark}" stroke-width=".5"/>
<path d="M37 9 Q40 5.5 43 9 L43 12 L37 12Z" fill="${GLASS}"/>`);
}

/** A short train from above: a locomotive with a windscreen at the front, and two coaches with roof vents. */
function train(c: string): string {
  const dark = shade(c, 0.7);
  const lite = shade(c, 1.2);
  const [w, h] = VEHICLE_SIZE.train;
  const coach = (y: number) =>
    `<rect x="3" y="${y}" width="18" height="30" rx="2.5" fill="${c}" stroke="rgba(0,0,0,.4)" stroke-width=".8"/>
<rect x="7" y="${y + 4}" width="10" height="22" rx="1.5" fill="${lite}" opacity=".85"/>
<rect x="10" y="${y + 8}" width="4" height="3" rx=".8" fill="${dark}"/><rect x="10" y="${y + 19}" width="4" height="3" rx=".8" fill="${dark}"/>`;
  return svg(w, h, '0 0 24 100', `
<path d="M3 34 L3 12 Q3 2 12 2 Q21 2 21 12 L21 34Z" fill="${c}" stroke="rgba(0,0,0,.4)" stroke-width=".8"/>
<path d="M6 11 Q12 5 18 11 L17 15 Q12 13 7 15Z" fill="${GLASS}"/>
<rect x="8" y="18" width="8" height="12" rx="1.5" fill="${dark}"/>
<rect x="10" y="34" width="4" height="2" fill="#4a4f57"/>
${coach(36)}
<rect x="10" y="66" width="4" height="2" fill="#4a4f57"/>
${coach(68)}`);
}

export function vehicleSvg(kind: VehicleKind, color: string): string {
  if (kind === 'plane') return plane(color);
  if (kind === 'train') return train(color);
  return car(kind, color);
}

/**
 * A walker seen from the side, facing right, with the legs at `swing` and `-swing` degrees. The stage draws a few
 * swing angles in turn, so both legs move on screen and in the video. A white edge keeps it readable on a dark map.
 */
export function walkerSvg(color: string, swing: number): string {
  const dark = shade(color, 0.7);
  const leg = (a: number, fill: string, shoe: string) =>
    `<g data-leg="1" transform="rotate(${a} 15 29)"><rect x="12.5" y="28" width="5" height="18" rx="2.2" fill="${fill}" stroke="#fff" stroke-width=".6"/><rect x="12" y="44.5" width="7.5" height="3.5" rx="1.6" fill="${shoe}" stroke="#fff" stroke-width=".4"/></g>`;
  const [w, h] = VEHICLE_SIZE.walker;
  return svg(w, h, '0 0 30 52', `
<ellipse cx="15" cy="50.5" rx="8" ry="1.6" fill="rgba(0,0,0,.35)"/>
${leg(-swing, '#3f5f8f', '#f4f5f7')}
<rect x="6.5" y="14" width="5" height="10" rx="2" fill="${dark}"/>
<rect x="10" y="13" width="10" height="17" rx="4" fill="${color}" stroke="#fff" stroke-width=".6"/>
${leg(swing, '#5579b0', '#ffffff')}
<rect x="14" y="14" width="3.4" height="13" rx="1.7" fill="${shade(color, 0.85)}" transform="rotate(${-swing} 15.7 15)"/>
<circle cx="15.5" cy="7" r="5" fill="#f0c39b" stroke="#fff" stroke-width=".6"/>
<path d="M10.5 6.5 Q11 1.5 16 1.8 Q20.5 2.2 20.5 6 L18 5 Q14 4.2 10.5 6.5Z" fill="#3b2a20"/>`);
}

/** The swing angles of the walk cycle, in degrees. */
export const WALK_SWINGS = [24, 12, 0, -12, -24, -12, 0, 12] as const;
