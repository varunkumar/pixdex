/** Which names show, so that no name covers another one. */

/** The height of a line of a name, in pixels. */
const LINE = 15;

export interface Label {
  id: string;
  /** The middle of the name, and its top. */
  x: number;
  y: number;
  width: number;
  /** A larger number wins a place. */
  priority: number;
}

export function pickLabels(labels: Label[]): Set<string> {
  const placed: Label[] = [];
  for (const label of [...labels].sort((a, b) => b.priority - a.priority)) {
    const covers = placed.some(
      (other) => Math.abs(other.x - label.x) < (other.width + label.width) / 2 && Math.abs(other.y - label.y) < LINE
    );
    if (!covers) placed.push(label);
  }
  return new Set(placed.map((label) => label.id));
}
