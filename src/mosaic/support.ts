/** On its own, so the person page can ask without loading the renderer. */
export const hasWebGpu = (): boolean => 'gpu' in navigator;

export interface VideoChoice {
  /** The side of the square video, in pixels. */
  size: number;
  /** Frames each second. */
  fps: number;
  /** Bits each second. */
  bitrate: number;
  /** H.264 High profile, at a level that is enough for this size and frame rate. */
  codec: string;
}

export const VIDEO_CHOICES: VideoChoice[] = [
  { size: 2160, fps: 60, bitrate: 24_000_000, codec: 'avc1.640034' },
  { size: 1080, fps: 60, bitrate: 10_000_000, codec: 'avc1.64002a' },
];

/** A phone closes a page that uses too much memory. Its frames are 4 times smaller, and half as many. */
export const PHONE_CHOICES: VideoChoice[] = [{ size: 1080, fps: 30, bitrate: 8_000_000, codec: 'avc1.64002a' }];

/** The best video that this device can make, or null. Asks the browser only, so no library loads. */
export async function videoChoice(): Promise<VideoChoice | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  // A touch screen as the main pointer: a phone or a tablet.
  const phone = window.matchMedia?.('(pointer: coarse)').matches;
  for (const choice of phone ? PHONE_CHOICES : VIDEO_CHOICES) {
    const { codec, size, bitrate, fps } = choice;
    try {
      const { supported } = await VideoEncoder.isConfigSupported({ codec, width: size, height: size, bitrate, framerate: fps });
      if (supported) return choice;
    } catch {
      // A browser that does not know the setting cannot use it.
    }
  }
  return null;
}
