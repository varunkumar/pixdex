/** On its own, so the person page can ask without loading the renderer. */
export const hasWebGpu = (): boolean => 'gpu' in navigator;

/** Honeycomb draws on a WebGL canvas. Tests whether the browser can make a context. */
export const hasWebGl = (): boolean => {
  if (typeof WebGLRenderingContext === 'undefined') return false;
  try {
    return document.createElement('canvas').getContext('webgl') != null;
  } catch {
    return false;
  }
};

export interface VideoChoice {
  /** The size of the video, in pixels. */
  width: number;
  height: number;
  /** Bits each second. */
  bitrate: number;
  /** H.264 High profile, at the level that this size needs at 60 frames each second. */
  codec: string;
}

const choice = (width: number, height: number, bitrate: number, codec: string): VideoChoice => ({ width, height, bitrate, codec });

/** The square video of the Mosaic and the People Galaxy. */
export const VIDEO_CHOICES: VideoChoice[] = [
  choice(2160, 2160, 24_000_000, 'avc1.640034'),
  choice(1080, 1080, 10_000_000, 'avc1.64002a'),
];

/** The 16:9 video of the album slideshow. */
export const WIDE_CHOICES: VideoChoice[] = [
  choice(3840, 2160, 24_000_000, 'avc1.640034'),
  choice(1920, 1080, 10_000_000, 'avc1.64002a'),
];

/** The 9:16 video of a journey, for a Reel. */
export const TALL_CHOICES: VideoChoice[] = [choice(1080, 1920, 10_000_000, 'avc1.64002a')];

/** The largest of the choices that this browser can encode, or null. Asks the browser only, so no library loads. */
export async function videoChoice(choices: readonly VideoChoice[] = VIDEO_CHOICES): Promise<VideoChoice | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const found of choices) {
    const { codec, width, height, bitrate } = found;
    try {
      const { supported } = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate, framerate: 60 });
      if (supported) return found;
    } catch {
      // A browser that does not know the setting cannot use it.
    }
  }
  return null;
}
