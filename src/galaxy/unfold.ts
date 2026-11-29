/** The places of the link view: the two faces apart, and their photos between them. */

const tall = (width: number, height: number) => height > width;

export function endpoints(width: number, height: number): [{ x: number; y: number }, { x: number; y: number }] {
  return tall(width, height)
    ? [{ x: width / 2, y: height * 0.19 }, { x: width / 2, y: height * 0.72 }]
    : [{ x: width * 0.14, y: height * 0.46 }, { x: width * 0.86, y: height * 0.46 }];
}

/** Tiles along the line, in turn on each side of it. `x` and `y` are the centre of a tile. */
export function tileSlots(width: number, height: number, count: number): { x: number; y: number; size: number }[] {
  const upright = tall(width, height);
  const size = upright ? Math.min(52, height * 0.058, width * 0.15) : Math.min(70, width * 0.065);
  const [from, to] = endpoints(width, height);
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0.5 : 0.18 + (0.66 * i) / (count - 1);
    const off = (i % 2 ? 1 : -1) * size * 0.78;
    return {
      x: from.x + (to.x - from.x) * t + (upright ? off : 0),
      y: from.y + (to.y - from.y) * t + (upright ? 0 : off),
      size,
    };
  });
}
