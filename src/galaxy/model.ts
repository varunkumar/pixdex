import type { GalaxyData } from '../types/api';

/** Only the people that the viewer can see, and only the links between them. */
export function visibleData(data: GalaxyData, ids: ReadonlySet<string>): GalaxyData {
  return {
    people: data.people.filter((p) => ids.has(p.id)),
    links: data.links.filter((l) => ids.has(l.a) && ids.has(l.b)),
  };
}

/** Each camera year with a photo, oldest first. */
export const yearsOf = (data: GalaxyData): number[] =>
  [...new Set(data.people.flatMap((p) => p.years.map(([year]) => year)))].sort((a, b) => a - b);

/** The people with the most shared photos with `id`, strongest first. */
export function closest(data: GalaxyData, id: string, max = 3): string[] {
  return data.links
    .filter((l) => l.a === id || l.b === id)
    .sort((x, y) => y.photos - x.photos || (x.a + x.b).localeCompare(y.a + y.b))
    .slice(0, max)
    .map((l) => (l.a === id ? l.b : l.a));
}
