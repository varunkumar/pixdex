/** The show as a function of one time in milliseconds: the intro, then a hold and a movement for each face. */
export const INTRO_MS = 2500;
/** The default time for each person, and the limits of the viewer's choice. */
export const HOLD_MS = 5000;
export const HOLD_MIN_MS = 3000;
export const HOLD_MAX_MS = 15000;
export const MOVE_MS = 2000;

export type Moment =
  | { kind: 'intro'; progress: number }
  | { kind: 'hold'; face: number }
  | { kind: 'move'; from: number; to: number; progress: number };

/** One face has no movement: the show ends after its hold. More faces loop. */
/** The time for each person: one value for all, or one for each face of the show. */
export type Holds = number | readonly number[];

export const holdOf = (holds: Holds, face: number) => (typeof holds === 'number' ? holds : (holds[face] ?? HOLD_MS));

/** The part of the show for one face: its hold, and the movement to the next face if there is one. */
export const slotMs = (faces: number, holds: Holds = HOLD_MS, face = 0) => holdOf(holds, face) + (faces > 1 ? MOVE_MS : 0);

export function holdStart(face: number, holds: Holds = HOLD_MS): number {
  let start = INTRO_MS;
  for (let i = 0; i < face; i++) start += holdOf(holds, i) + MOVE_MS;
  return start;
}

export const duration = (faces: number, holds: Holds = HOLD_MS) =>
  holdStart(faces - 1, holds) + slotMs(faces, holds, faces - 1);

/** A video shows each face once and ends on the last one. */
export const videoDuration = (faces: number, holds: Holds = HOLD_MS) => holdStart(faces - 1, holds) + holdOf(holds, faces - 1);

export function momentAt(t: number, faces: number, holds: Holds = HOLD_MS): Moment {
  if (t < INTRO_MS) return { kind: 'intro', progress: Math.max(0, t) / INTRO_MS };
  let face = 0;
  while (face < faces - 1 && t >= holdStart(face + 1, holds)) face++;
  const moving = t - holdStart(face, holds) - holdOf(holds, face);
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
export function advance(t: number, ms: number, faces: number, holds: Holds = HOLD_MS): number {
  const end = duration(faces, holds);
  const next = t + ms;
  if (next < end) return next;
  return faces > 1 ? INTRO_MS + ((next - INTRO_MS) % (end - INTRO_MS)) : end;
}

/** The parts of the timeline bar. `face` is null for the intro. */
export function blocks(faces: number, holds: Holds = HOLD_MS): { face: number | null; start: number; ms: number }[] {
  return [
    { face: null, start: 0, ms: INTRO_MS },
    ...Array.from({ length: faces }, (_, face) => ({ face, start: holdStart(face, holds), ms: slotMs(faces, holds, face) })),
  ];
}

export function clock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
