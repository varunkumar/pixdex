/** Turns notes into samples. Pure and slow: call it in the worker. */
import { INTRO_MS, slotMs, videoDuration } from '../timeline';
import { partNotes, type Note, type Part } from './score';
import { SAMPLE_RATE as RATE, TAIL_MS, type TrackId } from './tracks';

export interface Sound {
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
}

/** A fixed gain for each track, so that its parts keep one volume. Measured: the loudest sample is near 0.85. */
const GAIN: Record<TrackId, number> = { sunshine: 1, forever: 1.35, celebration: 0.9 };
/** The fade at the end of a video. */
const FADE_S = 0.5;

const W = 2 * Math.PI;
const pitch = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function render(list: Note[], samples: number): Sound {
  const dry = [new Float32Array(samples), new Float32Array(samples)] as const;
  const wet = new Float32Array(samples);
  let seed = 1;
  const noise = () => (seed = (seed * 48271) % 2147483647) / 1073741823.5 - 1;
  /** Adds one voice: `f(time)` from the note start. */
  const add = (at: number, len: number, gain: number, pan: number, send: number, f: (t: number) => number) => {
    const start = Math.round(at * RATE);
    const left = Math.cos(((pan + 1) * Math.PI) / 4);
    const right = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < len * RATE && start + i < samples; i++) {
      const t = i / RATE;
      const v = f(t) * gain * Math.min(1, (len - t) / 0.02);
      dry[0][start + i] += v * left;
      dry[1][start + i] += v * right;
      wet[start + i] += v * send;
    }
  };

  for (const { voice, at, midi, gain, len, pan } of list) {
    const f = pitch(midi);
    switch (voice) {
      case 'marimba':
        add(at, 0.9, gain, pan ?? 0.15, 0.3, (t) =>
          Math.min(1, t / 0.003) * (Math.sin(W * f * t) * Math.exp(-t * 6) + 0.25 * Math.sin(W * f * 4 * t) * Math.exp(-t * 18)));
        break;
      case 'keys':
        add(at, len + 0.6, gain, pan ?? -0.15, 0.35, (t) => {
          const envelope = Math.min(1, t / 0.008) * Math.exp(-t * 1.6) * (t > len ? Math.exp(-(t - len) * 6) : 1);
          return envelope * Math.sin(W * f * t + 1.3 * Math.exp(-t * 4) * Math.sin(W * f * t));
        });
        break;
      case 'piano':
        add(at, len + 1.2, gain, pan ?? 0, 0.55, (t) => {
          let v = 0;
          for (let h = 1; h <= 6; h++) v += (Math.sin(W * f * h * (1 + 0.0003 * h * h) * t) * Math.exp(-t * (0.8 + h * 0.9))) / h ** 1.6;
          return v * Math.min(1, t / 0.006) * (t > len ? Math.exp(-(t - len) * 3) : 1);
        });
        break;
      case 'pad':
        for (const [detune, side] of [[-0.12, -0.6], [0.12, 0.6]]) {
          const g = pitch(midi + detune);
          add(at, len + 1.2, gain, side, 0.6, (t) => {
            const envelope = Math.min(1, t / 0.9) * (t > len ? Math.max(0, 1 - (t - len) / 1.2) : 1);
            return envelope * (Math.sin(W * g * t) + 0.3 * Math.sin(W * 2 * g * t) + 0.1 * Math.sin(W * 3 * g * t));
          });
        }
        break;
      case 'bell':
        add(at, 2.5, gain, pan ?? 0.3, 0.7, (t) =>
          Math.min(1, t / 0.004) * (Math.sin(W * f * t) * Math.exp(-t * 2) + 0.3 * Math.sin(W * f * 2.76 * t) * Math.exp(-t * 5)));
        break;
      case 'bass':
        add(at, len, gain, 0, 0.02, (t) =>
          Math.min(1, t / 0.006) * Math.exp(-t * 2.5) * (Math.sin(W * f * t) + 0.4 * Math.sin(W * 2 * f * t)));
        break;
      case 'kick':
        add(at, 0.35, gain, 0, 0, (t) => Math.sin(W * (48 * t + (110 / 28) * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 11));
        break;
      case 'clap': {
        let low = 0;
        add(at, 0.22, gain, 0.1, 0.35, (t) => {
          const x = noise();
          low += 0.25 * (x - low);
          const burst = t < 0.03 ? Math.exp(-(t % 0.01) * 300) : Math.exp(-(t - 0.03) * 22);
          return (x - low) * burst * 0.7;
        });
        break;
      }
      case 'hat': {
        let last = 0;
        add(at, 0.07, gain, pan ?? -0.35, 0.05, (t) => {
          const x = noise();
          const high = x - last;
          last = x;
          return high * Math.exp(-t * 70) * 0.5;
        });
        break;
      }
    }
  }

  // A small room: parallel feedback combs, different for each side. It is linear, so parts can overlap.
  for (let side = 0; side < 2; side++) {
    const out = new Float32Array(samples);
    for (const seconds of [0.0297, 0.0371, 0.0411, 0.0437]) {
      const d = Math.round((seconds + side * 0.0013) * RATE);
      const delay = new Float32Array(samples);
      let low = 0;
      for (let i = d; i < samples; i++) {
        low += 0.45 * (delay[i - d] - low);
        delay[i] = wet[i - d] + low * 0.82;
        out[i] += delay[i] * 0.25;
      }
    }
    for (const seconds of [0.005, 0.0017]) {
      const d = Math.round(seconds * RATE);
      const input = out.slice();
      for (let i = d; i < samples; i++) out[i] = -0.7 * input[i] + input[i - d] + 0.7 * out[i - d];
    }
    for (let i = 0; i < samples; i++) dry[side][i] += out[i] * 0.45;
  }
  return { left: dry[0], right: dry[1] };
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** One part with its tail. A part that ends early fades its tail out. */
export function renderPart(id: TrackId, part: Part): Sound {
  const ms = part.kind === 'intro' ? INTRO_MS : part.ms;
  const samples = Math.round(((ms + TAIL_MS) * RATE) / 1000);
  const sound = render(partNotes(id, part), samples);
  const fade = 0.2 * RATE;
  for (const data of [sound.left, sound.right])
    for (let i = 0; i < samples; i++) data[i] = clamp(data[i] * GAIN[id] * Math.min(1, (samples - i) / fade));
  return sound;
}

/** The sound of a video: the intro and each face once. The last face ends with the final chord. */
export function renderShow(id: TrackId, faces: number, hold: number): Sound {
  const samples = Math.round((videoDuration(faces, hold) * RATE) / 1000);
  const sound: Sound = { left: new Float32Array(samples), right: new Float32Array(samples) };
  const mix = (part: Part, startMs: number) => {
    const piece = renderPart(id, part);
    const start = Math.round((startMs * RATE) / 1000);
    for (let i = 0; i < piece.left.length && start + i < samples; i++) {
      sound.left[start + i] += piece.left[i];
      sound.right[start + i] += piece.right[i];
    }
  };
  mix({ kind: 'intro' }, 0);
  for (let face = 0; face < faces; face++) {
    const last = face === faces - 1;
    mix({ kind: 'phrase', index: face, ms: last ? hold : slotMs(faces, hold), last }, INTRO_MS + face * slotMs(faces, hold));
  }
  const fade = FADE_S * RATE;
  for (const data of [sound.left, sound.right])
    for (let i = 0; i < samples; i++) data[i] = clamp(data[i] * Math.min(1, (samples - 1 - i) / fade));
  return sound;
}
