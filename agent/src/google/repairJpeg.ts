import { rename, rm } from 'node:fs/promises';
import sharp from 'sharp';

/**
 * Some apps write a JPEG that ends too early. A viewer shows it, but sharp stops. Such a file is written again, with its
 * EXIF, so that all later steps can read it. Returns true when the file changed. A file that is not a JPEG stays as it is.
 */
export async function repairJpeg(file: string): Promise<boolean> {
  try {
    await sharp(file).stats(); // Reads all pixels.
    return false;
  } catch {
    const format = await sharp(file)
      .metadata()
      .then((metadata) => metadata.format)
      .catch(() => undefined);
    if (format !== 'jpeg') return false; // The later steps report the error.
    const repaired = `${file}.repaired`;
    try {
      await sharp(file, { failOn: 'none' }).keepMetadata().jpeg({ quality: 95 }).toFile(repaired);
      await rename(repaired, file);
    } finally {
      await rm(repaired, { force: true });
    }
    return true;
  }
}
