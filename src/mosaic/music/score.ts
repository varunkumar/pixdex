/** The compositions of the tracks, as notes. Pure: no audio objects. */
import { INTRO_MS } from '../timeline';
import { PHRASES, type TrackId } from './tracks';

export type Voice =
  | 'marimba' | 'keys' | 'piano' | 'pad' | 'bell' | 'bass' | 'kick' | 'clap' | 'hat'
  | 'flute' | 'tanpura' | 'sitar' | 'tabla' | 'bayan' | 'dhol' | 'tak' | 'manjira';

export interface Note {
  /** Seconds from the start of the part. */
  at: number;
  voice: Voice;
  /** MIDI number. Drums ignore it. */
  midi: number;
  gain: number;
  /** Held time in seconds, for the voices that hold. */
  len: number;
  pan?: number;
  /** MIDI number from which a flute slides into the note. */
  from?: number;
}

export type Part = { kind: 'intro' } | { kind: 'phrase'; index: number; ms: number; last: boolean };

type Put = (voice: Voice, at: number, midi: number, gain: number, len?: number, pan?: number, from?: number) => void;

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "C4" or "Bb3" to a MIDI number. */
const midi = (name: string) => {
  const [, letter, accidental, octave] = name.match(/^([A-G])([#b]?)(\d)$/)!;
  return 12 * (Number(octave) + 1) + STEP[letter] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
};

const CHORDS = {
  C: ['C4', 'E4', 'G4'],
  F: ['C4', 'F4', 'A4'],
  G: ['B3', 'D4', 'G4'],
  Am: ['C4', 'E4', 'A4'],
  Dm: ['D4', 'F4', 'A4'],
  Bb: ['Bb3', 'D4', 'F4'],
  Gm: ['Bb3', 'D4', 'G4'],
  /** The home note of the Indian tracks. Their harmony does not change. */
  D: ['D4', 'F#4', 'A4'],
};
type Chord = keyof typeof CHORDS;
const ROOTS: Record<Chord, string> = { C: 'C2', F: 'F2', G: 'G2', Am: 'A2', Dm: 'D2', Bb: 'Bb1', Gm: 'G2', D: 'D2' };
const notes = (chord: Chord) => CHORDS[chord].map(midi);
const root = (chord: Chord) => midi(ROOTS[chord]);

interface Track {
  beats: number;
  /** One list of chords for each phrase, one chord for each bar. */
  chords: Chord[][];
  /** One melody for each phrase: "beat:note:length", beats from the start of the phrase. */
  tune: string[];
  intro(put: Put): void;
  /** The sound at the start of a phrase. */
  mark(put: Put, chord: Chord): void;
  /** The backing of one bar that starts at `at`. */
  bar(put: Put, chord: Chord, at: number, beat: number, inPhrase: number): void;
  /** `before` is the note of the melody before this one. */
  melody(put: Put, at: number, note: number, len: number, beats: number, before?: number): void;
  ending(put: Put, at: number): void;
}

const INTRO = INTRO_MS / 1000;

/** Larger steps than this start fresh: a flute slides only to a near note. */
const SLIDE = 4;

/** Percussion places of one bar, in beats: [beat, gain]. */
type Hits = [number, number][];
const hits = (put: Put, voice: Voice, list: Hits, at: number, beat: number, note = 0, pan?: number) => {
  for (const [offset, gain] of list) put(voice, at + offset * beat, note, gain, 0, pan);
};

const TRACK: Record<TrackId, Track> = {
  sunshine: {
    beats: 4,
    chords: [['C', 'F', 'G'], ['Am', 'F', 'G'], ['C', 'F', 'G'], ['Am', 'Dm', 'G']],
    tune: [
      '0:E5:1 1:G5:1 2:C6:1.5 4:A5:1 5:F5:1 6:A5:2 8:G5:1 9:D5:1 10:G5:2',
      '0:C6:1 1:A5:1 2:E5:1.5 4:F5:1 5:A5:1 6:C6:2 8:B5:1 9:A5:1 10:G5:2',
      '0:E5:.5 .5:G5:.5 1:C6:1 2:E6:1.5 4:C6:1 5:A5:1 6:F5:2 8:D5:1 9:G5:1 10:B5:2',
      '0:C6:1.5 2:A5:1.5 4:F5:1 5:A5:1 6:D6:2 8:B5:1 9:G5:1 10:D5:2',
    ],
    intro(put) {
      ['G4', 'C5', 'E5', 'G5'].forEach((n, i) => put('marimba', (i * INTRO) / 4, midi(n), 0.3));
    },
    mark: (put, chord) => put('bell', 0, notes(chord)[0] + 24, 0.12),
    bar(put, chord, at, beat) {
      for (const off of [0, 1.5, 3]) for (const n of notes(chord)) put('keys', at + off * beat, n, 0.09, 0.7 * beat);
      put('bass', at, root(chord), 0.35, 1.4 * beat);
      put('bass', at + 2 * beat, root(chord) + 7, 0.28, 1.4 * beat);
      for (let k = 0; k < 4; k++) {
        if (k % 2 === 0) put('kick', at + k * beat, 0, 0.4);
        else put('clap', at + k * beat, 0, 0.16);
        put('hat', at + (k + 0.5) * beat, 0, 0.09);
      }
    },
    melody: (put, at, note, _len, beats) => put('marimba', at, note, 0.26 + 0.02 * Math.min(beats, 1)),
    ending(put, at) {
      for (const n of notes('C')) put('keys', at, n, 0.14, 1.5);
      put('marimba', at, midi('C6'), 0.3);
      put('bass', at, midi('C2'), 0.4, 1.5);
      put('kick', at, 0, 0.4);
    },
  },
  forever: {
    beats: 3,
    chords: [['F', 'Am', 'Bb'], ['Gm', 'C', 'C'], ['Dm', 'Am', 'Bb'], ['Gm', 'C', 'F']],
    tune: [
      '0:A4:2 2:C5:1 3:E5:2 5:C5:1 6:D5:3',
      '0:Bb4:2 2:D5:1 3:C5:3 6:G4:3',
      '0:F5:2 2:E5:1 3:C5:2 5:A4:1 6:Bb4:2 8:D5:1',
      '0:D5:2 2:Bb4:1 3:G4:2 5:E4:1 6:F4:3',
    ],
    intro(put) {
      for (const n of notes('F')) put('pad', 0, n, 0.05, INTRO);
      put('bell', 1.6, midi('C6'), 0.08);
    },
    mark: (put, chord) => put('bell', 0, notes(chord)[2] + 12, 0.07),
    bar(put, chord, at, beat) {
      const [, middle, top] = notes(chord);
      for (const n of notes(chord)) put('pad', at, n, 0.038, 3 * beat);
      put('piano', at, root(chord) + 12, 0.2, 2.8 * beat, -0.2);
      put('piano', at + beat, middle, 0.1, beat, -0.25);
      put('piano', at + 2 * beat, top, 0.1, beat, -0.1);
    },
    melody: (put, at, note, len) => put('piano', at, note, 0.32, len, 0.15),
    ending(put, at) {
      notes('F').forEach((n, i) => {
        put('pad', at, n, 0.045, 1.8);
        put('piano', at + i * 0.12, n + 12, 0.14, 2);
      });
      put('piano', at, midi('F2'), 0.2, 2);
    },
  },
  celebration: {
    beats: 4,
    chords: [['C', 'G', 'Am', 'F'], ['C', 'G', 'F', 'G'], ['Am', 'F', 'C', 'G'], ['F', 'G', 'Am', 'G']],
    tune: [
      '0:G5:.5 .5:G5:.5 1.5:E5:.5 2:G5:1 3:C6:1 4:B5:1.5 5.5:D6:.5 6:B5:2 8:C6:.5 8.5:C6:.5 9.5:A5:.5 10:C6:1 11:E6:1 12:C6:1 13:A5:1 14:F5:2',
      '0:E5:1 1:G5:1 2:C6:2 4:D6:1 5:B5:1 6:G5:2 8:A5:1 9:C6:1 10:F6:2 12:D6:1.5 13.5:B5:.5 14:G5:2',
      '0:E6:.5 .5:E6:.5 1.5:C6:.5 2:A5:2 4:C6:.5 4.5:C6:.5 5.5:A5:.5 6:F5:2 8:G5:1 9:C6:1 10:E6:2 12:D6:1 13:B5:1 14:G5:2',
      '0:A5:1 1:C6:1 2:F6:2 4:G6:1.5 5.5:D6:.5 6:B5:2 8:C6:1 9:E6:1 10:A5:2 12:B5:.5 12.5:C6:.5 13:D6:1 14:G6:2',
    ],
    intro(put) {
      for (let i = 0; i < 8; i++) put('clap', (INTRO * i) / 8, 0, 0.03 + i * 0.022);
    },
    mark: (put, chord) => put('bell', 0, notes(chord)[0] + 24, 0.12),
    bar(put, chord, at, beat) {
      for (let k = 0; k < 4; k++) {
        put('kick', at + k * beat, 0, 0.5);
        if (k % 2 === 1) put('clap', at + k * beat, 0, 0.22);
        put('hat', at + (k + 0.5) * beat, 0, 0.14);
        put('hat', at + (k + 0.75) * beat, 0, 0.06, 0, 0.35);
        put('bass', at + (k + 0.5) * beat, root(chord) + (k === 3 ? 12 : 0), 0.34, 0.5 * beat);
        for (const n of notes(chord)) put('keys', at + (k + 0.5) * beat, n + 12, 0.055, 0.3 * beat);
      }
      for (const n of notes(chord)) put('pad', at, n, 0.018, 4 * beat);
    },
    melody(put, at, note, len) {
      put('marimba', at, note, 0.24);
      put('keys', at, note - 12, 0.08, len * 0.8, 0.25);
    },
    ending(put, at) {
      for (const n of notes('C')) {
        put('keys', at, n + 12, 0.13, 1.5);
        put('pad', at, n, 0.03, 1.5);
      }
      put('bell', at, midi('C6'), 0.18);
      put('bass', at, midi('C2'), 0.45, 1.5);
      put('kick', at, 0, 0.55);
      put('clap', at, 0, 0.25);
    },
  },
  // A bamboo flute over a drone, with the five notes of raga Bhupali on D.
  serenity: {
    beats: 4,
    chords: [['D', 'D', 'D'], ['D', 'D', 'D'], ['D', 'D', 'D'], ['D', 'D', 'D']],
    tune: [
      '0:A4:2 2:B4:1 3:D5:3 6:E5:1 7:F#5:3 10:E5:1 11:D5:1',
      '0:E5:1 1:F#5:1 2:A5:3 5:F#5:1 6:E5:2 8:D5:1 9:B4:1 10:D5:2',
      '0:F#5:2 2:A5:1 3:B5:1 4:D6:3 7:B5:1 8:A5:2 10:F#5:2',
      '0:E5:2 2:F#5:1 3:E5:1 4:D5:2 6:B4:1 7:A4:1 8:B4:1 9:D5:3',
    ],
    intro(put) {
      ['A3', 'D4', 'D4', 'D3'].forEach((n, i) => put('tanpura', i * 0.5, midi(n), 0.12));
      put('flute', 1.3, midi('A4'), 0.16, 1.1);
    },
    mark: (put) => put('manjira', 0, 0, 0.05),
    bar(put, _chord, at, beat) {
      ['A3', 'D4', 'D4', 'D3'].forEach((n, i) => put('tanpura', at + i * beat, midi(n), 0.1, 0, i % 2 === 0 ? -0.3 : 0.3));
      for (const n of ['D3', 'A3']) put('pad', at, midi(n), 0.025, 4 * beat);
    },
    melody(put, at, note, len, _beats, before) {
      const slide = before !== undefined && Math.abs(before - note) <= SLIDE ? before : undefined;
      put('flute', at, note, 0.3, len * 0.97, 0, slide);
    },
    ending(put, at) {
      put('flute', at, midi('D5'), 0.3, 1.5, 0, midi('E5'));
      for (const n of ['D3', 'A3', 'D4']) put('tanpura', at, midi(n), 0.12);
      for (const n of ['D3', 'A3']) put('pad', at, midi(n), 0.035, 1.5);
      put('manjira', at, 0, 0.08);
    },
  },
  // A dhol and tabla groove with a plucked tune.
  festival: {
    beats: 4,
    chords: [['D', 'D', 'D', 'D'], ['D', 'D', 'D', 'D'], ['D', 'D', 'D', 'D'], ['D', 'D', 'D', 'D']],
    tune: [
      '0:D5:.5 .75:D5:.25 1:E5:.5 2:F#5:1 4:A5:.5 4.75:F#5:.25 5:E5:.5 6:D5:1 8:B4:.5 9:D5:.5 10:E5:1 12:F#5:.5 13:E5:.5 14:D5:1',
      '0:A5:1 1.5:B5:.5 2:A5:1 4:F#5:.5 5:A5:.5 6:E5:1 8:F#5:1 9.5:E5:.5 10:D5:1 12:B4:.5 12.75:B4:.25 13:D5:.5 14:E5:1',
      '0:D6:.5 .75:D6:.25 1:B5:.5 2:A5:1 4:B5:.5 5:A5:.5 6:F#5:1 8:A5:.5 9:F#5:.5 10:E5:1 12:D5:.5 13:E5:.5 14:F#5:1',
      '0:E5:.5 1:F#5:.5 2:A5:1 4:B5:1 5.5:A5:.5 6:F#5:1 8:E5:.5 8.75:E5:.25 9:F#5:.5 10:E5:1 12:D5:.5 13:B4:.5 14:D5:1',
    ],
    intro(put) {
      // A roll that grows into the first beat.
      for (let i = 0; i < 12; i++) put(i % 2 === 0 ? 'tak' : 'tabla', (INTRO * i) / 12, midi('D5'), 0.05 + i * 0.016);
      put('dhol', INTRO * 0.75, 0, 0.35);
    },
    mark: (put) => put('manjira', 0, 0, 0.1),
    bar(put, _chord, at, beat, inPhrase) {
      hits(put, 'dhol', [[0, 0.44], [1.5, 0.26], [2, 0.4]], at, beat);
      hits(put, 'tak', [[0.75, 0.18], [1, 0.26], [2.75, 0.18], [3, 0.26], [3.5, 0.2]], at, beat, 0, 0.3);
      hits(put, 'tabla', [[0.5, 0.14], [1.75, 0.1], [2.5, 0.14]], at, beat, midi('D5'), -0.3);
      hits(put, 'bayan', [[1, 0.22], [3.25, 0.2]], at, beat);
      hits(put, 'manjira', [[0.5, 0.035], [1.5, 0.035], [2.5, 0.035], [3.5, 0.035]], at, beat, 0, -0.4);
      // A fill closes the last bar of a phrase.
      if (inPhrase === 3) hits(put, 'tak', [[3.25, 0.14], [3.75, 0.24]], at, beat, 0, 0.3);
    },
    melody: (put, at, note, len) => put('sitar', at, note, 0.17, len),
    ending(put, at) {
      put('dhol', at, 0, 0.48);
      put('tak', at, 0, 0.3);
      put('tabla', at, midi('D5'), 0.25);
      put('manjira', at, 0, 0.14);
      put('sitar', at, midi('D5'), 0.22, 1.2);
    },
  },
};

/** A face of 5 s and its movement of 2 s: the time that the bars of a track are written for. */
const WRITTEN_MS = 7000;

/** The whole number of bars that is nearest to the written bar length. */
export const barsFor = (id: TrackId, ms: number) => Math.max(1, Math.round(ms / (WRITTEN_MS / TRACK[id].chords[0].length)));

export function partNotes(id: TrackId, part: Part): Note[] {
  const track = TRACK[id];
  const list: Note[] = [];
  const put: Put = (voice, at, note, gain, len = 0, pan, from) =>
    list.push({ voice, at, midi: note, gain, len, ...(pan === undefined ? {} : { pan }), ...(from === undefined ? {} : { from }) });
  if (part.kind === 'intro') {
    track.intro(put);
    return list;
  }
  const perPhrase = track.chords[0].length;
  // The last part needs one bar of music before its final chord.
  const bars = Math.max(part.last ? 2 : 1, barsFor(id, part.ms));
  const barLength = part.ms / 1000 / bars;
  const beat = barLength / track.beats;
  const start = (part.index % PHRASES) * perPhrase;
  track.mark(put, track.chords[part.index % PHRASES][0]);
  let before: number | undefined;
  for (let i = 0; i < bars; i++) {
    const at = i * barLength;
    if (part.last && i === bars - 1) {
      track.ending(put, at);
      break;
    }
    // A long time continues into the bars of the next phrase.
    const bar = (start + i) % (PHRASES * perPhrase);
    const phrase = Math.floor(bar / perPhrase);
    const inPhrase = bar % perPhrase;
    track.bar(put, track.chords[phrase][inPhrase], at, beat, inPhrase);
    for (const text of track.tune[phrase].split(' ')) {
      const [from, name, length] = text.split(':');
      const offset = Number(from) - inPhrase * track.beats;
      if (offset < 0 || offset >= track.beats) continue;
      track.melody(put, at + offset * beat, midi(name), Number(length) * beat, Number(length), before);
      before = midi(name);
    }
  }
  return list;
}
