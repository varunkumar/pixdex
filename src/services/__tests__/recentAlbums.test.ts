import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recentAlbums, recordAlbum } from '../recentAlbums';

describe('recent albums', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('lists the newest first, once each, 5 at most', () => {
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'c']) recordAlbum('u@example.com', name);
    expect(recentAlbums('u@example.com')).toEqual(['c', 'f', 'e', 'd', 'b']);
  });

  it('keeps one list for each email', () => {
    recordAlbum('u@example.com', 'a');
    expect(recentAlbums('other@example.com')).toEqual([]);
  });

  it('reads a broken value as empty', () => {
    localStorage.setItem('pixdex.recentAlbums:u@example.com', '{"x":');
    expect(recentAlbums('u@example.com')).toEqual([]);
    localStorage.setItem('pixdex.recentAlbums:u@example.com', '{"x":1}');
    expect(recentAlbums('u@example.com')).toEqual([]);
  });

  it('does not fail when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => recordAlbum('u@example.com', 'a')).not.toThrow();
  });
});
