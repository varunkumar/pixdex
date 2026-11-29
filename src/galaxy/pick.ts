/** What a tap or click hits in a scene. */
import { FACE_FLOATS, LINK_FLOATS, type Scene, type Selection } from './scene';

/** The smallest target of a face, and how far from a line a tap still counts, in pixels. */
const FACE_REACH = 22;
const LINE_REACH = 18;
/** A line that is fainter than this cannot be picked. */
const FAINT = 0.1;
const STEPS = 20;

export type Hit = Exclude<Selection, { kind: 'none' }>;

export function pickAt(scene: Scene, x: number, y: number, selection: Selection): Hit | null {
  const ends = selection.kind === 'link' ? [selection.a, selection.b] : null;
  let person: string | null = null;
  let nearest = Infinity;
  scene.faceIds.forEach((id, i) => {
    if (ends && !ends.includes(id)) return;
    const at = i * FACE_FLOATS;
    const distance = Math.hypot(scene.faces[at] - x, scene.faces[at + 1] - y);
    if (distance <= Math.max(FACE_REACH, scene.faces[at + 2]) && distance < nearest) {
      nearest = distance;
      person = id;
    }
  });
  if (person !== null) return { kind: 'person', id: person };
  if (ends) return null;

  let found: [string, string] | null = null;
  nearest = LINE_REACH;
  scene.linkIds.forEach(([a, b], i) => {
    if (selection.kind === 'person' && a !== selection.id && b !== selection.id) return;
    const [ax, ay, cx, cy, bx, by, , alpha] = scene.links.subarray(i * LINK_FLOATS, (i + 1) * LINK_FLOATS);
    if (alpha < FAINT) return;
    // The ends of a line are under its faces.
    for (let step = 0; step <= STEPS; step++) {
      const t = 0.12 + (0.76 * step) / STEPS;
      const px = (1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t * t * bx;
      const py = (1 - t) ** 2 * ay + 2 * (1 - t) * t * cy + t * t * by;
      const distance = Math.hypot(px - x, py - y);
      if (distance < nearest) {
        nearest = distance;
        found = [a, b];
      }
    }
  });
  return found && { kind: 'link', a: found[0], b: found[1] };
}
