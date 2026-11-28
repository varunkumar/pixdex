/** The show as a function of one time in milliseconds: the intro, then a hold and a movement for each face. */
export const INTRO_MS = 2500;
export const HOLD_MS = 5000;
export const MOVE_MS = 1200;

const SLOT_MS = HOLD_MS + MOVE_MS;

export type Moment =
  | { kind: 'intro'; progress: number }
  | { kind: 'hold'; face: number }
  | { kind: 'move'; from: number; to: number; progress: number };

/** One face has no movement: the show ends after its hold. More faces loop. */
export const duration = (faces: number) => INTRO_MS + (faces > 1 ? faces * SLOT_MS : HOLD_MS);

/** A video shows each face once and ends on the last one. */
export const videoDuration = (faces: number) => holdStart(faces - 1) + HOLD_MS;

export const holdStart = (face: number) => INTRO_MS + face * SLOT_MS;

export function momentAt(t: number, faces: number): Moment {
  if (t < INTRO_MS) return { kind: 'intro', progress: Math.max(0, t) / INTRO_MS };
  const face = Math.min(faces - 1, Math.floor((t - INTRO_MS) / SLOT_MS));
  const moving = t - holdStart(face) - HOLD_MS;
  if (faces < 2 || moving < 0) return { kind: 'hold', face };
  return { kind: 'move', from: face, to: (face + 1) % faces, progress: Math.min(1, moving / MOVE_MS) };
}

/** The face that the show names at a moment. */
export function faceOf(m: Moment): number {
  if (m.kind === 'intro') return 0;
  if (m.kind === 'hold') return m.face;
  return m.progress < 0.5 ? m.from : m.to;
}

/** The time after `ms` of play. */
export function advance(t: number, ms: number, faces: number): number {
  const end = duration(faces);
  const next = t + ms;
  if (next < end) return next;
  return faces > 1 ? INTRO_MS + ((next - INTRO_MS) % (end - INTRO_MS)) : end;
}

/** The parts of the timeline bar. `face` is null for the intro. */
export function blocks(faces: number): { face: number | null; start: number; ms: number }[] {
  return [
    { face: null, start: 0, ms: INTRO_MS },
    ...Array.from({ length: faces }, (_, face) => ({ face, start: holdStart(face), ms: faces > 1 ? SLOT_MS : HOLD_MS })),
  ];
}

export function clock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
