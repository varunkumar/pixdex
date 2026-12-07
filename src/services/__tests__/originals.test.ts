import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDriveUrl, getGooglePhotosUrl, getOriginalImageUrl, getOriginalUrl, isPixdexApp } from '../originals';
import type { SerializedPhoto } from '../../types/api';

const basePhoto: SerializedPhoto = {
  id: 'p1',
  canEdit: true,
  path: null,
  driveFileId: null,
  dateTime: null,
  width: null,
  height: null,
  format: null,
  fileSize: null,
  subjects: [],
  colors: [],
  patterns: [],
  tags: [],
  season: null,
  environment: null,
  album: null,
  suggestedHashtags: [],
  instagramSuggested: null,
};

const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Chrome/130.0 Safari/605.1.15';
const APP_UA = `${CHROME_UA} PixdeXApp/1`;

function setUserAgent(userAgent: string) {
  vi.stubGlobal('navigator', { userAgent });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isPixdexApp', () => {
  it('is true for the PixdeXApp user agent suffix', () => {
    expect(isPixdexApp(APP_UA)).toBe(true);
  });

  it('is false for a normal browser user agent', () => {
    expect(isPixdexApp(CHROME_UA)).toBe(false);
  });

  it('is false for an empty user agent', () => {
    expect(isPixdexApp('')).toBe(false);
  });
});

describe('getOriginalUrl', () => {
  it('iphone photo has no original in Chrome', () => {
    setUserAgent(CHROME_UA);
    const photo: SerializedPhoto = { ...basePhoto, source: 'iphone' };
    expect(getOriginalUrl(photo)).toBeNull();
  });

  it('iphone photo gives pixdex-original://<id> in the app', () => {
    setUserAgent(APP_UA);
    const photo: SerializedPhoto = { ...basePhoto, id: 'ph42', source: 'iphone' };
    expect(getOriginalUrl(photo)).toBe('pixdex-original://ph42');
  });

  it('local and google_drive photos are unchanged in the app', () => {
    setUserAgent(APP_UA);
    expect(getOriginalUrl({ ...basePhoto, source: 'local' })).toBe('/api/originals/p1');
    expect(getOriginalUrl({ ...basePhoto, source: 'google_drive', driveFileId: 'abc' })).toBe('/api/originals/p1');
  });

  it('returns the proxy URL for google_drive photos too', () => {
    const photo: SerializedPhoto = { ...basePhoto, source: 'google_drive', driveFileId: 'abc123' };
    expect(getOriginalUrl(photo)).toBe('/api/originals/p1');
  });

  it('returns the same-origin proxy URL (no token) for local photos', () => {
    const photo: SerializedPhoto = { ...basePhoto, source: 'local' };
    expect(getOriginalUrl(photo)).toBe('/api/originals/p1');
  });

  it('returns null when the photo has no original to link to', () => {
    expect(getOriginalUrl({ ...basePhoto, source: 'other' as never })).toBeNull();
  });
});

describe('getOriginalImageUrl', () => {
  it('returns the proxied image URL for local photos', () => {
    expect(getOriginalImageUrl({ ...basePhoto, id: 'a b', source: 'local' })).toBe('/api/originals/a%20b');
  });

  it('returns the proxied image URL for Drive photos', () => {
    expect(getOriginalImageUrl({ ...basePhoto, source: 'google_drive', driveFileId: 'x' })).toBe('/api/originals/p1');
  });
});

describe('getDriveUrl', () => {
  it('returns the Drive viewer link only for Drive photos with a file id', () => {
    expect(getDriveUrl({ ...basePhoto, source: 'google_drive', driveFileId: 'abc123' })).toBe(
      'https://drive.google.com/file/d/abc123/view'
    );
    expect(getDriveUrl({ ...basePhoto, source: 'google_drive', driveFileId: null })).toBeNull();
    expect(getDriveUrl({ ...basePhoto, source: 'local' })).toBeNull();
  });
});

describe('getGooglePhotosUrl', () => {
  const picked: SerializedPhoto = { ...basePhoto, source: 'google_photos', path: 'gphotos://abc' };

  it('links an imported photo to Google Photos and has no original', () => {
    expect(getGooglePhotosUrl(picked)).toBe('https://photos.google.com/lr/photo/abc');
    expect(getOriginalUrl(picked)).toBeNull();
  });

  it('is null without a path (a viewer) and for another source', () => {
    expect(getGooglePhotosUrl({ ...picked, path: null })).toBeNull();
    expect(getGooglePhotosUrl({ ...picked, source: 'local' })).toBeNull();
  });
});
