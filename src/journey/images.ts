import { vehicleSvg, walkerSvg, WALK_SWINGS } from './vehicles';
import { trainColor } from './stops';
import type { JourneyLook } from './types';

const svgImage = (svg: string): HTMLImageElement => {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return img;
};

/** The vehicles in the chosen colours, and a thumbnail for each photo id. The keys are the overlay image keys. */
export function journeyImages(look: JourneyLook, photos: Record<string, string>): Map<string, HTMLImageElement> {
  const m = new Map<string, HTMLImageElement>();
  const { colors, car } = look;
  m.set(car, svgImage(vehicleSvg(car, colors.car)));
  m.set('plane', svgImage(vehicleSvg('plane', colors.plane)));
  m.set('train', svgImage(vehicleSvg('train', trainColor(look))));
  WALK_SWINGS.forEach((s, i) => m.set(`walk${i}`, svgImage(walkerSvg(colors.walk, s))));
  for (const [id, url] of Object.entries(photos)) {
    const img = new Image();
    img.src = url;
    m.set(id, img);
  }
  return m;
}
