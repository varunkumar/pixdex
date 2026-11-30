import type { SerializedPhoto } from '../types/api';

type ExifPhoto = Pick<
  SerializedPhoto,
  'cameraModel' | 'lensModel' | 'focalLength' | 'fNumber' | 'exposureTime' | 'iso'
>;

function formatShutter(seconds: number): string {
  if (seconds >= 1) return `${Number(seconds.toFixed(1))}s`;
  return `1/${Math.round(1 / seconds)}s`;
}

/** Focal length, aperture, shutter speed and ISO as short display strings, skipping what is missing. */
export function exposureSummary(photo: ExifPhoto): string[] {
  const parts: (string | null)[] = [
    photo.focalLength != null ? `${Math.round(photo.focalLength)}mm` : null,
    photo.fNumber != null ? `f/${Number(photo.fNumber.toFixed(1))}` : null,
    photo.exposureTime != null && photo.exposureTime > 0 ? formatShutter(photo.exposureTime) : null,
    photo.iso != null ? `ISO ${photo.iso}` : null,
  ];
  return parts.filter((part): part is string => part !== null);
}

/** Camera body, lens and exposure settings as short display strings, skipping what is missing. */
export function exifSummary(photo: ExifPhoto): string[] {
  return [photo.cameraModel, photo.lensModel, ...exposureSummary(photo)].filter(
    (part): part is string => typeof part === 'string' && part !== ''
  );
}

/**
 * The date of a stored camera time (`YYYY-MM-DDTHH:MM:SS`, no time zone). It formats the stored day in UTC, so every
 * browser shows the same date.
 */
export function formatPhotoDate(
  dateTime: string | null | undefined,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
  locale?: string
): string | null {
  const day = dateTime?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!day) return null;
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(locale, { ...options, timeZone: 'UTC' });
}

export function mapsUrl(photo: Pick<SerializedPhoto, 'latitude' | 'longitude'>): string | null {
  if (photo.latitude == null || photo.longitude == null) return null;
  return `https://www.google.com/maps?q=${photo.latitude},${photo.longitude}`;
}
