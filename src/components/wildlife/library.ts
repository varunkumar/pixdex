export interface Sighting {
  id: string;
  album: string;
  source: string;
  thumbnailUrl: string;
  common: string;
  scientific: string;
  confidence: number;
  rating: number | null;
}
export interface Cursor {
  after: string;
  id: string;
}
export interface WildlifePage {
  photos: Sighting[];
  next: Cursor | null;
}

export const MIN_CONFIDENCE = 0.95;

// Keep the original cursor even when no photos on the page qualify.
export function visibleMatches(page: WildlifePage): WildlifePage {
  return {
    ...page,
    photos: page.photos.filter(
      ({ confidence }) => Number.isFinite(confidence) && confidence >= MIN_CONFIDENCE && confidence <= 1
    ),
  };
}

export function groupSpecies(photos: Sighting[]) {
  const groups = new Map<string, Sighting[]>();
  for (const photo of photos) {
    const list = groups.get(photo.scientific) ?? [];
    list.push(photo);
    groups.set(photo.scientific, list);
  }
  return Array.from(groups.values(), (list) =>
    list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.confidence - a.confidence)
  ).sort((a, b) => a[0].common.localeCompare(b[0].common));
}

export function shuffle<T>(values: T[]) {
  const copy = values.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function rounds(photos: Sighting[], picked: Sighting[], options = photos) {
  const best = groupSpecies(photos).map((group) => group[0]);
  const pool = Array.from(new Set([...options, ...picked].map((p) => p.common)));
  return shuffle(picked.length ? picked : best)
    .slice(0, picked.length || 10)
    .map((photo) => ({
      photo,
      choices: shuffle([photo.common, ...shuffle(pool.filter((name) => name !== photo.common)).slice(0, 3)]),
    }));
}
