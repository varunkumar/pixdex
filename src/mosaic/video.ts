import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality } from 'mediabunny';
import type { FrameSource } from './capture';
import type { VideoChoice } from './support';
import { videoDuration } from './timeline';

export const VIDEO_FPS = 60;

/**
 * The intro and each face once, as an MP4 without sound. Each frame is drawn for its exact time, so the video does not
 * stutter on a slow computer: it only takes longer. The loop waits only for the encoder, never for an animation frame
 * or a timer, so it also runs in a hidden tab. (The library waits 25 ms once at the end, which a hidden tab can make
 * 1 s.) It always frees the source.
 */
export async function makeVideo(o: {
  source: FrameSource;
  faces: number;
  choice: VideoChoice;
  signal: AbortSignal;
  onProgress(share: number): void;
}): Promise<Blob> {
  const { source, signal, choice } = o;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  try {
    const track = new CanvasSource(source.canvas, {
      codec: 'avc',
      fullCodecString: choice.codec,
      quality: new Quality({ bitrate: choice.bitrate }),
    });
    output.addVideoTrack(track, { frameRate: VIDEO_FPS });
    await output.start();
    const frames = Math.round((videoDuration(o.faces) * VIDEO_FPS) / 1000);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      source.draw((i * 1000) / VIDEO_FPS);
      // The frame is taken from the canvas at once. The wait is for the encoder.
      await track.add(i / VIDEO_FPS, 1 / VIDEO_FPS);
      o.onProgress((i + 1) / frames);
    }
    signal.throwIfAborted();
    await output.finalize();
    return new Blob([target.buffer!], { type: 'video/mp4' });
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    source.destroy();
  }
}
