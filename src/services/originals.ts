import type { SerializedPhoto } from '../types/api';

// Every original (local disk or Google Drive) goes through the same-origin /api/originals
// proxy (functions/api), which holds the tunnel token server-side and returns 502 when the
// machine hosting the originals is offline. The agent streams Drive files with its own token.
export const originalPath = (id: string) => `/api/originals/${encodeURIComponent(id)}`;

// The iOS app adds this token to its user agent. Only the app can open an iPhone original.
const APP_USER_AGENT_TOKEN = 'PixdeXApp/';

/** True when the page runs inside the PixdeX iOS app web view. */
export function isPixdexApp(userAgent: string = globalThis.navigator?.userAgent ?? ''): boolean {
  return userAgent.includes(APP_USER_AGENT_TOKEN);
}

export function getOriginalUrl<T extends Pick<SerializedPhoto, 'id' | 'source'>>(photo: T): string | null {
  if (photo.source === 'local' || photo.source === 'google_drive') {
    return originalPath(photo.id);
  }
  // The app's scheme handler returns the bytes from the Photos library.
  if (photo.source === 'iphone' && isPixdexApp()) {
    return `pixdex-original://${photo.id}`;
  }
  return null;
}

/** A URL that serves the original as an image, usable for prefetching and a lightbox. */
export function getOriginalImageUrl(photo: SerializedPhoto): string | null {
  return getOriginalUrl(photo);
}

/** The Drive viewer page, only for Drive photos whose file id the caller may see (album owner). */
export function getDriveUrl(photo: SerializedPhoto): string | null {
  if (photo.source === 'google_drive' && photo.driveFileId) {
    return `https://drive.google.com/file/d/${photo.driveFileId}/view`;
  }
  return null;
}

/** The Google Photos page of an imported photo. The path holds the Picker id; only editors receive it. */
export function getGooglePhotosUrl(photo: SerializedPhoto): string | null {
  const id = photo.source === 'google_photos' ? photo.path?.replace('gphotos://', '') : undefined;
  return id ? `https://photos.google.com/lr/photo/${encodeURIComponent(id)}` : null;
}
