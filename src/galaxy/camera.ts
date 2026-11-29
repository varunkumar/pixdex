/** The view of the galaxy: one camera that turns around a target. Pure numbers, no drawing. */
import type { Point } from './layout';

export interface Camera {
  yaw: number;
  pitch: number;
  zoom: number;
  target: Point;
}

export const HOME: Camera = { yaw: 0.3, pitch: -0.16, zoom: 1, target: [0, 0, 0] };

/** The distance of the eye, in galaxy radii. */
const EYE = 3.2;
/** The middle of the view, a little high because the player bar is at the bottom. */
export const MIDDLE_Y = 0.47;

/** The place of a point on the screen. `scale` is the pixels for one galaxy radius at its distance. */
export function project(point: Point, camera: Camera, width: number, height: number) {
  const [x, y, z] = [point[0] - camera.target[0], point[1] - camera.target[1], point[2] - camera.target[2]];
  const [cy, sy, cp, sp] = [Math.cos(camera.yaw), Math.sin(camera.yaw), Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const across = x * cy + z * sy;
  const away = -x * sy + z * cy;
  const down = y * cp - away * sp;
  const depth = y * sp + away * cp;
  const unit = Math.min(width * 0.495, height * 0.37) * camera.zoom;
  const scale = (EYE / Math.max(0.6, EYE + depth)) * unit;
  return { x: width / 2 + across * scale, y: height * MIDDLE_Y + down * scale, scale, depth };
}

/** The place that shows `dx` and `dy` pixels away from `point`, at the same depth. */
export function moveOnScreen(point: Point, camera: Camera, width: number, height: number, dx: number, dy: number): Point {
  const { scale } = project(point, camera, width, height);
  const [cy, sy, cp, sp] = [Math.cos(camera.yaw), Math.sin(camera.yaw), Math.cos(camera.pitch), Math.sin(camera.pitch)];
  const across = dx / scale;
  const down = dy / scale;
  const away = -down * sp;
  return [point[0] + across * cy - away * sy, point[1] + down * cp, point[2] + across * sy + away * cy];
}

/** The camera of a video: a slow turn of a little more than half a circle. */
export function orbit(t: number, totalMs: number): Camera {
  const share = totalMs > 0 ? t / totalMs : 0;
  return { yaw: HOME.yaw + share * Math.PI * 1.2, pitch: HOME.pitch + Math.sin(share * Math.PI * 2) * 0.14, zoom: 1, target: [0, 0, 0] };
}

export function ease(from: Camera, to: Camera, share: number): Camera {
  if (share >= 1) return to;
  const mix = (a: number, b: number) => a + (b - a) * share;
  return {
    yaw: mix(from.yaw, to.yaw),
    pitch: mix(from.pitch, to.pitch),
    zoom: mix(from.zoom, to.zoom),
    target: [mix(from.target[0], to.target[0]), mix(from.target[1], to.target[1]), mix(from.target[2], to.target[2])],
  };
}
