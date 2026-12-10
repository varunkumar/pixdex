import type { AlbumPlace } from '../types/api';

export type { AlbumPlace };
/** A point as [longitude, latitude], the order of MapLibre and GeoJSON. */
export type LngLat = [number, number];
export type LegMode = 'walk' | 'car' | 'train' | 'flight';
export type StopKind = 'gps' | 'album' | 'manual';
export type Pace = 0.7 | 1 | 1.4;

export interface JourneyPick {
  photoId: string;
  album: string;
}

export interface JourneyStop {
  id: string;
  kind: StopKind;
  name: string;
  lat: number | null;
  lon: number | null;
  album: string | null;
  picks: JourneyPick[];
  /** The owner's time at the stop, or null for the default. */
  seconds: number | null;
}

export interface JourneyLeg {
  mode: LegMode;
  seconds: number | null;
  km: number;
  /** True when the road server failed and the line is the soft fallback curve. */
  approx: boolean;
  line: LngLat[];
}

export interface JourneyLook {
  theme: 'light' | 'dark';
  car: 'sedan' | 'suv';
  /** `train` is missing in journeys saved before the train mode: see `trainColor`. */
  colors: { car: string; plane: string; walk: string; train?: string };
}

export type CardSeconds = 1.5 | 2 | 3;

/** The opening or the closing card of the video. */
export interface JourneyCard {
  on: boolean;
  /** Null for the default: the title (opening) or "Until next time" (closing). */
  text: string | null;
  /** The line under the opening title. Null or missing for the date range. Not used by the closing card. */
  sub?: string | null;
  /** Show the stops, the distance and (closing) the days. */
  stats: boolean;
  /** Not scaled by the pace. */
  seconds: CardSeconds;
  /** The opening photo: one of the picked photos, or null for the first pick of stop 1. Not used by the closing card. */
  photoId: string | null;
}

export interface JourneyCards {
  open: JourneyCard;
  close: JourneyCard;
}

/** The saved journey. The Worker checks the same shape (worker/src/db/journeys.ts). */
export interface JourneyData {
  version: 1;
  stops: JourneyStop[];
  legs: JourneyLeg[];
  look: JourneyLook;
  pace: Pace;
  /** Missing in journeys saved before the cards: see `cardsOf`. */
  cards?: JourneyCards;
}

export interface Journey {
  id: string;
  title: string;
  albums: string[];
  data: JourneyData;
  /** Albums that the viewer can no longer see. Their picks are hidden and kept by the Worker. */
  hiddenAlbums: string[];
}

/** What the client sends to create or save a journey. */
export interface JourneyBody {
  title: string;
  albums: string[];
  data: JourneyData;
}

export interface JourneySummary {
  id: string;
  title: string;
  albums: string[];
  updatedAt: number;
}

export interface JourneyPhoto {
  id: string;
  contentHash: string;
  dateTime: string | null;
  lat: number | null;
  lon: number | null;
  place: string | null;
  score: number | null;
}

export interface JourneyAlbumPhotos {
  name: string;
  date: string | null;
  place: AlbumPlace | null;
  gps: JourneyPhoto[];
  top: JourneyPhoto[];
}

export const MAX_STOPS = 10;
export const MAX_ALBUMS = 10;
export const MAX_PICKS = 2;
