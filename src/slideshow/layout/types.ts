export const LOOKS = [
  { id: 'drift', name: 'Depth drift' },
  { id: 'table', name: 'Memory table' },
  { id: 'river', name: 'Story river' },
] as const;
export type Look = (typeof LOOKS)[number]['id'];
export const isLook = (value: unknown): value is Look => LOOKS.some((look) => look.id === value);

/** The shorter side of every frame, in scene units. */
export const SHORT_SIDE = 1080;

/**
 * One shape of a frame, back to front. `x` and `y` are its centre. `photo` is the index of a photo of the show, or -1.
 * A `photo` has a border of `border` units in `colour`; a `panel` is a flat rounded shape; a `dot` is a soft light
 * that adds to what is below. `blur` is a number of picture halvings. `glow` and `shadow` are sizes around the shape.
 */
export interface Sprite {
  kind: 'photo' | 'panel' | 'dot';
  photo: number;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  radius: number;
  border: number;
  alpha: number;
  blur: number;
  glow: number;
  shadow: number;
  colour: [number, number, number];
}

export interface Frame {
  width: number;
  height: number;
  /** The time of the background, in seconds. */
  seconds: number;
  /** How far the camera moved, in scene units, for the background. */
  scroll: [number, number];
  sprites: Sprite[];
}
