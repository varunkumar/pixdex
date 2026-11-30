import fs from 'node:fs/promises';
import exifr from 'exifr';
import sharp from 'sharp';

export interface PhotoExifData {
  dateTime?: string;
  dimensions: { width: number; height: number };
  format?: string;
  size?: number;
  space?: string;
  hasAlpha?: boolean;
  channels?: number;
  camera: CameraExif;
}

/** Standard camera details, each present only when the file carries it. */
export interface CameraExif {
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  focalLength?: number;
  fNumber?: number;
  exposureTime?: number;
  iso?: number;
  latitude?: number;
  longitude?: number;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export async function extractCameraExif(filePath: string): Promise<CameraExif> {
  const camera: CameraExif = {};
  try {
    const tags = await exifr.parse(filePath, [
      'Make',
      'Model',
      'LensModel',
      'FocalLength',
      'FNumber',
      'ExposureTime',
      'ISO',
    ]);
    camera.cameraMake = text(tags?.Make);
    camera.cameraModel = text(tags?.Model);
    camera.lensModel = text(tags?.LensModel);
    camera.focalLength = num(tags?.FocalLength);
    camera.fNumber = num(tags?.FNumber);
    camera.exposureTime = num(tags?.ExposureTime);
    const iso = num(tags?.ISO);
    camera.iso = iso === undefined ? undefined : Math.round(iso);
  } catch {
    // No readable EXIF: leave the camera fields undefined.
  }
  try {
    const gps = await exifr.gps(filePath);
    camera.latitude = num(gps?.latitude);
    camera.longitude = num(gps?.longitude);
  } catch {
    // No GPS tags.
  }
  return camera;
}

/**
 * The size the photo is shown at. sharp reports the stored pixel grid, but thumbnails are rotated upright, so a phone
 * photo with EXIF orientation 5 to 8 (quarter turns) is displayed with width and height swapped. The UI lays tiles
 * out from these numbers, so they must match the thumbnail.
 */
function uprightDimensions(metadata: { width?: number; height?: number; orientation?: number }) {
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  return (metadata.orientation ?? 1) >= 5 ? { width: height, height: width } : { width, height };
}

const EXIF_DATE = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/;

/**
 * An EXIF date text as `YYYY-MM-DDTHH:MM:SS`: the date and time of the camera clock, with no time zone. The time zone of
 * this computer has no effect. Empty camera values (`0000:00:00`) and dates that do not exist give undefined.
 */
function cameraTime(value: unknown): string | undefined {
  const match = typeof value === 'string' ? EXIF_DATE.exec(value) : null;
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second] = match;
  const result = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
  // A date that does not exist does not come back unchanged.
  const check = new Date(`${result}Z`);
  return Number(year) > 0 && !Number.isNaN(check.getTime()) && check.toISOString().startsWith(result) ? result : undefined;
}

export async function extractExifData(filePath: string): Promise<PhotoExifData> {
  const metadata = await sharp(filePath).metadata();

  let dateTime: string | undefined;
  try {
    // reviveValues: false keeps the date as text. exifr would else read it in the time zone of this computer.
    const parsed = await exifr.parse(filePath, { pick: ['DateTimeOriginal', 'CreateDate'], reviveValues: false });
    dateTime = cameraTime(parsed?.DateTimeOriginal ?? parsed?.CreateDate);
  } catch {
    // No readable EXIF — dateTime stays undefined; caller may fall back to filesystem mtime.
  }

  return {
    dateTime,
    dimensions: uprightDimensions(metadata),
    format: metadata.format,
    size: metadata.size ?? (await fs.stat(filePath)).size,
    space: metadata.space,
    hasAlpha: metadata.hasAlpha,
    channels: metadata.channels,
    camera: await extractCameraExif(filePath),
  };
}
