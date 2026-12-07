/** The albums a viewer opened last, kept in this browser, one list for each email. */
const MAX_RECENT = 5;

const key = (email: string) => `pixdex.recentAlbums:${email}`;

export function recentAlbums(email: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key(email)) ?? '[]');
    return Array.isArray(stored) ? stored.filter((n): n is string => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

export function recordAlbum(email: string, name: string): void {
  const next = [name, ...recentAlbums(email).filter((n) => n !== name)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(key(email), JSON.stringify(next));
  } catch {
    // Storage is blocked or full: the list is only a shortcut.
  }
}
