/** On its own, so the person page can ask without loading the renderer. */
export const hasWebGpu = (): boolean => 'gpu' in navigator;

export interface VideoChoice {
  /** The side of the square video, in pixels. */
  size: number;
  /** Bits each second. */
  bitrate: number;
  /** H.264 High profile, at the level that this size needs at 60 frames each second. */
  codec: string;
}

export const VIDEO_CHOICES: VideoChoice[] = [
  { size: 2160, bitrate: 24_000_000, codec: 'avc1.640034' },
  { size: 1080, bitrate: 10_000_000, codec: 'avc1.64002a' },
];

/** The largest video that this browser can encode, or null. Asks the browser only, so no library loads. */
export async function videoChoice(): Promise<VideoChoice | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const choice of VIDEO_CHOICES) {
    const { codec, size, bitrate } = choice;
    try {
      const { supported } = await VideoEncoder.isConfigSupported({ codec, width: size, height: size, bitrate, framerate: 60 });
      if (supported) return choice;
    } catch {
      // A browser that does not know the setting cannot use it.
    }
  }
  return null;
}
