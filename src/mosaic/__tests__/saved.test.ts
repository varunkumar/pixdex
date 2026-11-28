import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SAVED, readSaved, REGENERATE_AFTER_MS, writeSaved } from '../saved';

const photos = [{ id: 'p1', thumbnailUrl: '/thumbnails/h1' }];

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('saved mosaics', () => {
  it('uses the limits of the design', () => {
    expect(MAX_SAVED).toBe(20);
    expect(REGENERATE_AFTER_MS).toBe(10 * 60 * 1000);
  });

  it('reads a list back for the same people in any order', () => {
    expect(writeSaved('a@example.com', ['x', 'y'], photos, 100)).toEqual({ photos, savedAt: 100 });
    expect(readSaved('a@example.com', ['y', 'x'])).toEqual({ photos, savedAt: 100 });
  });

  it('keeps viewers and sets of people apart', () => {
    writeSaved('a@example.com', ['x'], photos, 100);
    expect(readSaved('b@example.com', ['x'])).toBeNull();
    expect(readSaved('a@example.com', ['x', 'y'])).toBeNull();
  });

  it('drops the oldest list after the limit', () => {
    for (let i = 0; i <= MAX_SAVED; i++) writeSaved('a@example.com', [`p${i}`], photos, i);
    expect(readSaved('a@example.com', ['p0'])).toBeNull();
    expect(readSaved('a@example.com', ['p1'])).not.toBeNull();
    expect(readSaved('a@example.com', [`p${MAX_SAVED}`])).not.toBeNull();
  });

  it('does not store an empty list, and keeps the earlier one', () => {
    writeSaved('a@example.com', ['x'], photos, 100);
    writeSaved('a@example.com', ['x'], [], 200);
    expect(readSaved('a@example.com', ['x'])).toEqual({ photos, savedAt: 100 });
  });

  it.each(['not json', 'null', '[]', '{"a@example.com|x":{"photos":"no","savedAt":1}}', '{"a@example.com|x":{"photos":[{"id":1}],"savedAt":1}}'])(
    'ignores bad stored data: %s',
    (raw) => {
      window.localStorage.setItem('pixdex.mosaic', raw);
      expect(readSaved('a@example.com', ['x'])).toBeNull();
      writeSaved('a@example.com', ['x'], photos, 1);
      expect(readSaved('a@example.com', ['x'])).toEqual({ photos, savedAt: 1 });
    }
  );

  it('works without storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(readSaved('a@example.com', ['x'])).toBeNull();
    expect(writeSaved('a@example.com', ['x'], photos, 5)).toEqual({ photos, savedAt: 5 });
  });
});
