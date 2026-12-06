import { useCallback, useEffect, useRef, useState } from 'react';
import { fileName, PICTURE_PX, saveBlob, takePicture, type FrameSource } from '../../mosaic/capture';
import { createComposer, type SpanComposer } from '../../mosaic/music/composer';
import type { Sound } from '../../mosaic/music/synth';
import { videoChoice, type VideoChoice } from '../../mosaic/support';
import { removeVideoFiles } from '../../mosaic/videoStore';
import { keepAwake } from '../../mosaic/wakeLock';
import { isPixdexApp } from '../../services/originals';
import { useLeaveGuard } from './useLeaveGuard';
import type { VideoJob } from './VideoProgress';

/** The time left shows after this much time and this share of the frames, so that it is not a wild guess. */
const ESTIMATE_AFTER_MS = 1500;
const ESTIMATE_AFTER_SHARE = 0.05;
/** A phone gets a wait after each video frame, so that it can free memory. */
const PHONE_PAUSE_MS = 25;
const pauseForPhone = () => new Promise<void>((done) => window.setTimeout(done, PHONE_PAUSE_MS));
/** A touch screen as the main pointer: a phone or a tablet. */
const isPhone = () => window.matchMedia('(pointer: coarse)').matches;
const videoFile = (file: { blob: Blob; name: string }) => new File([file.blob], file.name, { type: 'video/mp4' });
/** The app can only share a video: its web view blocks the `blob:` link of a save. */
const appCanShareVideo = () =>
  navigator.canShare?.({ files: [videoFile({ blob: new Blob([new Uint8Array(1)]), name: 'show.mp4' })] }) ?? false;

/**
 * The picture and the video of a show: save, progress, cancel, share and download. It asks before an unsaved video is
 * lost, with `guard`: the show must render a `LeaveDialog`. The Mosaic, the People Galaxy and the slideshow use it.
 * In the PixdeX app, `savePicture` and `download` are absent (its web view blocks `blob:` saves), and `choice` is null
 * unless the app can share a video file.
 */
export function useShowExport(o: {
  /** The show at any time, drawn at a size. Null while it is not ready. */
  frames: (size: { width: number; height: number }, forVideo: boolean) => FrameSource | null;
  /** The video sizes of this show, largest first. Give the same list on each render. Square without it. */
  choices?: readonly VideoChoice[];
  /** The size of a saved picture. Square without it. */
  picture?: { width: number; height: number };
  /** The time of the show now, for a picture. */
  time: () => number;
  /** The faces and times of the video, as the timeline counts them. */
  video: () => { faces: number; holds: readonly number[] };
  /** Composes the sound of the video. Absent for a silent video. */
  sound?: (composer: SpanComposer) => Promise<Sound>;
  /** The start of each file name. */
  prefix?: string;
  /** A video belongs to the choices that it started with: a new value cancels it. */
  changes: unknown;
}) {
  const inApp = isPixdexApp();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const savePicture = async () => {
    const t = o.time();
    setFailed(null);
    setSaving(true);
    try {
      const source = o.frames(o.picture ?? { width: PICTURE_PX, height: PICTURE_PX }, false);
      if (source) saveBlob(await takePicture(source, t), fileName('png', new Date(), o.prefix));
    } catch {
      setFailed('Could not save the picture.');
    } finally {
      setSaving(false);
    }
  };

  // A saved video of an earlier visit can still be in browser storage.
  useEffect(() => void removeVideoFiles(), []);
  const [choice, setChoice] = useState<VideoChoice | null>(null);
  const { choices } = o;
  useEffect(() => {
    let closed = false;
    void videoChoice(choices).then((found) => {
      if (!closed) setChoice(found && (!inApp || appCanShareVideo()) ? found : null);
    });
    return () => {
      closed = true;
    };
  }, [choices, inApp]);
  /** The video that is made now, or the one that was just saved. */
  const [video, setVideo] = useState<VideoJob | null>(null);
  const making = video !== null && video.stage !== 'saved';
  const job = useRef<AbortController | null>(null);
  const cancelVideo = useCallback(() => {
    job.current?.abort();
    job.current = null;
    // The message of a saved video stays.
    setVideo((now) => (now?.stage === 'saved' ? now : null));
  }, []);
  // Close ends the video too.
  useEffect(() => cancelVideo, [o.changes, cancelVideo]);
  const discard = useCallback(() => {
    cancelVideo();
    setVideo(null);
  }, [cancelVideo]);
  // A video is unsaved while it is made, and while it waits for a download or a share.
  const unsaved = making || (video?.file !== undefined && !video.file.started && !video.file.kept);
  const guard = useLeaveGuard(unsaved, discard);
  /** Marks this video as saved. A newer one keeps its state. */
  const keep = (blob: Blob) =>
    setVideo((now) => (now?.file?.blob === blob ? { ...now, file: { ...now.file, kept: true } } : now));

  const downloadVideo = async (chosen: VideoChoice) => {
    const abort = new AbortController();
    job.current = abort;
    setFailed(null);
    setVideo({ stage: 'preparing', percent: 0, left: null });
    const show = (next: VideoJob) => {
      if (!abort.signal.aborted) setVideo(next);
    };
    /** When the first frame was ready, and its share. */
    let first: { at: number; share: number } | null = null;
    let made: VideoJob['file'];
    const release = keepAwake();
    try {
      // The video library loads only now.
      const { makeVideo } = await import('../../mosaic/video');
      abort.signal.throwIfAborted();
      const source = o.frames({ width: chosen.width, height: chosen.height }, true);
      if (!source) return;
      const { faces, holds } = o.video();
      const { sound } = o;
      const { blob, silent } = await makeVideo({
        source,
        faces,
        holds,
        sound:
          sound &&
          (async () => {
            show({ stage: 'music', percent: 0, left: null });
            const composer = createComposer();
            try {
              return await sound(composer);
            } finally {
              composer.close();
            }
          }),
        choice: chosen,
        signal: abort.signal,
        pause: isPhone() ? pauseForPhone : undefined,
        onProgress: (share) => {
          if (share >= 1) return show({ stage: 'saving', percent: 100, left: null });
          const at = performance.now();
          first ??= { at, share };
          const known = at - first.at >= ESTIMATE_AFTER_MS && share - first.share >= ESTIMATE_AFTER_SHARE;
          const left = known ? Math.max(1, Math.round(((at - first.at) * (1 - share)) / (share - first.share) / 1000)) : null;
          show({ stage: 'frames', percent: Math.floor(share * 100), left });
        },
      });
      if (abort.signal.aborted) return;
      const name = fileName('mp4', new Date(), o.prefix);
      // A computer saves at once. A phone waits for a tap on the panel.
      if (!isPhone()) saveBlob(blob, name);
      made = { blob, name, started: !isPhone() };
      if (silent) setFailed('The video has no sound. This browser cannot encode it.');
    } catch {
      if (!abort.signal.aborted) setFailed('Could not make the video.');
    } finally {
      release();
      if (job.current === abort) {
        job.current = null;
        setVideo(made ? { stage: 'saved', percent: 100, left: null, file: made } : null);
      }
    }
  };

  const shareVideo = async (file: { blob: Blob; name: string }) => {
    setFailed(null);
    try {
      await navigator.share({ files: [videoFile(file)] });
      keep(file.blob);
    } catch (error) {
      // The viewer closed the sheet: that is not a failure.
      if ((error as Error).name !== 'AbortError') setFailed('Could not share the video. Select Download.');
    }
  };
  const ready = video?.file;
  const canShare = ready !== undefined && (navigator.canShare?.({ files: [videoFile(ready)] }) ?? false);

  return {
    saving,
    savePicture: inApp ? undefined : savePicture,
    /** Null if this browser cannot make a video. */
    choice,
    video,
    making,
    /** A new video replaces an unsaved one, so it asks first. */
    downloadVideo: (chosen: VideoChoice) => guard.confirm(() => void downloadVideo(chosen)),
    cancelVideo,
    closeVideo: () => guard.confirm(() => setVideo(null)),
    download: inApp
      ? undefined
      : () => {
          saveBlob(ready!.blob, ready!.name);
          keep(ready!.blob);
        },
    guard,
    share: canShare ? () => void shareVideo(ready) : undefined,
    failed,
  };
}
