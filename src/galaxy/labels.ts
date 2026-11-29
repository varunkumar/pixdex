/** Which names show, so that no name covers another one. */

/** The height of a line of a name, in pixels. */
const LINE = 15;

export interface Label {
  id: string;
  /** The middle of the name, and its top. */
  x: number;
  y: number;
  /** A second top, for when the first place is not free. */
  other?: number;
  width: number;
  /** A larger number wins a place. */
  priority: number;
  /** The name of the selected person shows also on another face. */
  always?: boolean;
}

/** A name must not lie on this share of the radius of another face. */
const COVER = 0.8;

export interface Circle {
  id: string;
  x: number;
  y: number;
  r: number;
}

const onFace = (label: Label, face: Circle) =>
  Math.hypot(
    Math.max(0, Math.abs(face.x - label.x) - label.width / 2),
    Math.max(0, label.y - face.y, face.y - (label.y + LINE))
  ) <
  face.r * COVER;

/** The names that show, each with the top that it uses. */
export function pickLabels(labels: Label[], faces: Circle[] = []): Map<string, number> {
  const placed: Label[] = [];
  const free = (label: Label) =>
    !placed.some(
      (other) => Math.abs(other.x - label.x) < (other.width + label.width) / 2 && Math.abs(other.y - label.y) < LINE
    ) && (label.always || !faces.some((face) => face.id !== label.id && onFace(label, face)));
  for (const label of [...labels].sort((a, b) => b.priority - a.priority)) {
    const tops = label.other === undefined ? [label.y] : [label.y, label.other];
    const found = tops.map((y) => ({ ...label, y })).find(free);
    if (found) placed.push(found);
  }
  return new Map(placed.map((label) => [label.id, label.y]));
}
