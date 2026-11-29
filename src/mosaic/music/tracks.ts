/** The tracks that a viewer can pick. Keep this file small: the page loads it, the composer loads in its worker. */
export const TRACKS = [
  { id: 'sunshine', name: 'Sunshine' },
  { id: 'forever', name: 'Forever' },
  { id: 'celebration', name: 'Celebration' },
  { id: 'serenity', name: 'Serenity' },
  { id: 'festival', name: 'Festival' },
] as const;

export type TrackId = (typeof TRACKS)[number]['id'];

export const isTrack = (value: unknown): value is TrackId => TRACKS.some((t) => t.id === value);

export const SAMPLE_RATE = 44100;
/** The time after a part ends, for notes and the room to ring out. */
export const TAIL_MS = 3000;
/** The number of different phrases of each track. */
export const PHRASES = 4;
