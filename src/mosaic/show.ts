export interface Show {
  phase: 'loading' | 'intro' | 'rest' | 'morph';
  face: number;
  faces: number;
  paused: boolean;
  /** The lens or the card is active. */
  busy: boolean;
  reduced: boolean;
  skipIntro: boolean;
  /** The stage has drawn its first layout. Until then, the flight cannot start. */
  ready: boolean;
  /** When the current phase began. */
  since: number;
  /** When the next automatic face change is due. */
  nextAt: number;
}

export type ShowEvent =
  | { type: 'ready' }
  /** The tiles move to a new layout, without a change of the face. */
  | { type: 'move'; now: number }
  | { type: 'progress'; share: number; now: number }
  | { type: 'tick'; now: number }
  | { type: 'go'; face: number; now: number }
  | { type: 'step'; by: 1 | -1; now: number }
  | { type: 'pause'; now: number }
  | { type: 'busy'; busy: boolean; now: number }
  | { type: 'skip'; now: number }
  | { type: 'faces'; faces: number; face: number; now: number }
  | { type: 'replay'; now: number };

export const ADVANCE_MS = 8000;
export const RESUME_MS = 3000;
export const FLIGHT_SHARE = 0.6;
export const FLIGHT_WAIT_MS = 3000;
export const INTRO_MS = 3500;
export const MORPH_MS = 1800;

export function startShow(o: {
  faces: number;
  face: number;
  paused: boolean;
  reduced: boolean;
  skipIntro: boolean;
  now: number;
}): Show {
  const { now, ...rest } = o;
  return { ...rest, phase: 'loading', ready: false, busy: false, since: now, nextAt: now + ADVANCE_MS };
}

const atRest = (s: Show, now: number): Show => ({ ...s, phase: 'rest', since: now, nextAt: now + ADVANCE_MS });
const toIntro = (s: Show, now: number): Show => ({ ...s, phase: 'intro', since: now });
const fly = (s: Show, now: number): Show => (s.skipIntro || s.reduced ? atRest(s, now) : toIntro(s, now));

function changeFace(s: Show, face: number, now: number): Show {
  if (face === s.face || face < 0 || face >= s.faces) return s;
  return s.phase === 'loading' ? { ...s, face } : { ...s, face, phase: 'morph', since: now };
}

function tick(s: Show, now: number): Show {
  if (s.phase === 'loading') return s.ready && now - s.since >= FLIGHT_WAIT_MS ? fly(s, now) : s;
  if (s.phase === 'intro') return now - s.since >= INTRO_MS ? atRest(s, now) : s;
  if (s.phase === 'morph') return now - s.since >= MORPH_MS ? atRest(s, now) : s;
  const still = s.faces < 2 || s.paused || s.reduced || s.busy;
  return still || now < s.nextAt ? s : changeFace(s, (s.face + 1) % s.faces, now);
}

/** Returns the same object when nothing changes. */
export function showReducer(s: Show, e: ShowEvent): Show {
  switch (e.type) {
    case 'ready':
      return s.ready ? s : { ...s, ready: true };
    case 'move':
      return s.phase === 'rest' ? { ...s, phase: 'morph', since: e.now } : s;
    case 'progress':
      return s.phase === 'loading' && s.ready && e.share >= FLIGHT_SHARE ? fly(s, e.now) : s;
    case 'tick':
      return tick(s, e.now);
    case 'go':
      return changeFace(s, e.face, e.now);
    case 'step':
      return changeFace(s, (s.face + e.by + s.faces) % s.faces, e.now);
    case 'pause':
      return { ...s, paused: !s.paused, nextAt: e.now + ADVANCE_MS };
    case 'busy':
      if (e.busy === s.busy) return s;
      return { ...s, busy: e.busy, nextAt: e.busy ? s.nextAt : e.now + RESUME_MS };
    case 'skip':
      return s.phase === 'intro' ? atRest(s, e.now) : s;
    case 'faces': {
      const face = Math.max(0, Math.min(e.face, e.faces - 1));
      if (face === s.face && e.faces === s.faces) return s;
      return { ...s, faces: e.faces, face, nextAt: e.now + ADVANCE_MS };
    }
    case 'replay':
      return s.reduced ? atRest(s, e.now) : toIntro(s, e.now);
  }
}
