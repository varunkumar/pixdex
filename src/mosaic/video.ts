import {
  AudioBufferSource,
  BufferTarget,
  canEncodeAudio,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
} from 'mediabunny';
import type { FrameSource } from './capture';
import type { Sound } from './music/synth';
import { SAMPLE_RATE } from './music/tracks';
import type { VideoChoice } from './support';
import { videoDuration, type Holds } from './timeline';
import { openVideoStore } from './videoStore';

export const VIDEO_FPS = 60;
const AUDIO_BITRATE = 160_000;
/** The part of a stored file that waits in memory before it is written. */
const CHUNK_BYTES = 4 * 1024 * 1024;

/** One second of a sound, from `second`. */
function piece(sound: Sound, second: number): AudioBuffer {
  const from = second * SAMPLE_RATE;
  const length = Math.min(SAMPLE_RATE, sound.left.length - from);
  const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: SAMPLE_RATE });
  buffer.copyToChannel(sound.left.subarray(from, from + length), 0);
  buffer.copyToChannel(sound.right.subarray(from, from + length), 1);
  return buffer;
}

/**
 * The intro and each face once, as an MP4. The file goes to browser storage as it grows, so the memory does not grow
 * with its length; without storage it stays in memory. Each frame is drawn for its exact time, so the video does not stutter on a
 * slow computer: it only takes longer. The loop waits only for the encoder and for the sound, never for an animation
 * frame or a timer, so it also runs in a hidden tab. (The library waits 25 ms once at the end, which a hidden tab can
 * make 1 s.) It always frees the source. `silent` tells that the asked sound is missing, because the browser cannot
 * encode AAC.
 */
export async function makeVideo(o: {
  source: FrameSource;
  faces: number;
  /** The time for each face, in milliseconds. */
  holds: Holds;
  /** Composes the sound of the whole video. */
  sound?: () => Promise<Sound>;
  choice: VideoChoice;
  signal: AbortSignal;
  /** A wait after each frame, so that a phone can free memory. */
  pause?: () => Promise<void>;
  onProgress(share: number): void;
}): Promise<{ blob: Blob; silent: boolean }> {
  const { source, signal, choice } = o;
  const store = await openVideoStore();
  const memory = store ? null : new BufferTarget();
  // A fast start needs the whole file in memory, so a stored file has its index at the end.
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: store ? false : 'in-memory' }),
    target: memory ?? new StreamTarget(store!.writable, { chunked: true, chunkSize: CHUNK_BYTES }),
  });
  try {
    const track = new CanvasSource(source.canvas, {
      codec: 'avc',
      fullCodecString: choice.codec,
      quality: new Quality({ bitrate: choice.bitrate }),
    });
    output.addVideoTrack(track, { frameRate: VIDEO_FPS });
    const encodes =
      o.sound !== undefined &&
      (await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SAMPLE_RATE, quality: new Quality({ bitrate: AUDIO_BITRATE }) }));
    const sound = encodes ? await o.sound!() : null;
    signal.throwIfAborted();
    const audio = sound && new AudioBufferSource({ codec: 'aac', quality: new Quality({ bitrate: AUDIO_BITRATE }) });
    if (audio) output.addAudioTrack(audio);
    await output.start();
    const frames = Math.round((videoDuration(o.faces, o.holds) * VIDEO_FPS) / 1000);
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      // The sound goes in beside the pictures, one second at a time, so that the file can interleave them.
      if (audio && i % VIDEO_FPS === 0 && (i / VIDEO_FPS) * SAMPLE_RATE < sound.left.length)
        await audio.add(piece(sound, i / VIDEO_FPS));
      if (source.prepare) await source.prepare((i * 1000) / VIDEO_FPS);
      source.draw((i * 1000) / VIDEO_FPS);
      // The frame is taken from the canvas at once. The wait is for the encoder.
      await track.add(i / VIDEO_FPS, 1 / VIDEO_FPS);
      o.onProgress((i + 1) / frames);
      await o.pause?.();
    }
    signal.throwIfAborted();
    await output.finalize();
    const blob = store ? await store.read() : new Blob([memory!.buffer!], { type: 'video/mp4' });
    return { blob, silent: o.sound !== undefined && !encodes };
  } catch (error) {
    await output.cancel().catch(() => {});
    await store?.remove();
    throw error;
  } finally {
    source.destroy();
  }
}
