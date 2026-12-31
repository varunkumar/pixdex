/**
 * Dev-only mock of the same-origin `/api/*` read API, for checking the UI in a real browser without the Worker.
 *
 *   PIXDEX_MOCK=1 npm run dev
 *
 * Enabled only by that env var (read in Node by vite.config.ts, never shown to the client bundle). With it on, the
 * dev server needs no `.env`: no WORKER_URL, READ_TOKEN or any other secret, and nothing reaches the real Worker,
 * D1 or R2. All names are fictional dummies and thumbnails are generated SVG landscapes (no real photos or people).
 * This file lives outside `src/` and is never imported by app code, so `npm run build` never contains it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import type {
  AccessRequest,
  Fact,
  KnownPersonSummary,
  MosaicPhoto,
  GalaxyData,
  TogetherData,
  PersonSummary,
  SerializedFace,
  SerializedPhoto,
  TimelineGroup,
} from '../src/types/api.ts';
import type { AlbumPlace, JourneyAlbumPhotos, JourneyBody, JourneyPhoto } from '../src/journey/types.ts';
import type { Framing } from '../src/services/framing.ts';
import { colorSlug, paletteFromRgb } from '../shared/colors.ts';

/** Dummy photo shapes (portrait, square, 4:3, 3:2, panorama) so the masonry grid has something to lay out. */
const MOCK_SIZES: [number, number][] = [
  [1600, 1067],
  [1067, 1600],
  [1600, 1600],
  [1600, 1200],
  [1200, 1600],
  [2400, 1000],
  [1600, 1067],
];
function mockSize(i: number): { width: number; height: number } {
  const [width, height] = MOCK_SIZES[i % MOCK_SIZES.length];
  return { width, height };
}

const EMAIL = 'demo.viewer@example.com';

const OWN: PersonSummary[] = [
  { id: 'own-asha', name: 'Asha Rao', faceCount: 40, photoCount: 31, canEdit: true, cover: null },
  { id: 'own-ravi', name: 'Ravi Menon', faceCount: 22, photoCount: 18, canEdit: true, cover: null },
  { id: 'own-arjun', name: 'Arjun Mehta', faceCount: 12, photoCount: 9, canEdit: true, cover: null },
  { id: 'own-meera', name: 'Meera Iyer', faceCount: 7, photoCount: 6, canEdit: true, cover: null },
  { id: 'own-unnamed', name: null, faceCount: 5, photoCount: 4, canEdit: true, cover: null },
];

/** More invented people, so that the galaxy has groups to show. */
const CROWD: PersonSummary[] = [
  'Lila Nair', 'Sanjay Pillai', 'Nila Das', 'Vikram Bose', 'Priya Sen', 'Mohan Lal', 'Kiran Joshi', 'Dev Anand',
  'Anu Thomas', 'Farah Ali', 'Joel Dsouza', 'Mira Paul', 'Sam Roy', 'Ishaan Gill', 'Zoya Khan', 'Neel Shah',
  'Rhea Kapur', 'Omar Sheikh', 'Kavya Reddy', 'Uma Rao', 'Bala Krishnan', 'Tia Fernandes', 'Yash Verma',
].map((name, i) => ({ id: `gal-${i}`, name, faceCount: 8 + ((i * 7) % 30), photoCount: 8 + ((i * 7) % 30), canEdit: true, cover: null }));

const KNOWN: KnownPersonSummary[] = [
  { id: 'Q900001', name: 'Rohan Kapoor', aliases: ['RK', 'Rocky'], photoCount: 14 },
  { id: 'Q900002', name: 'Kabir Sen', aliases: ['KS', 'Kabbu'], photoCount: 11 },
  { id: 'Q900003', name: 'Tara Menon', aliases: ['Taru'], photoCount: 8 },
  { id: 'Q900004', name: 'Neel Varma', aliases: ['NV', 'Neelu'], photoCount: 6 },
  { id: 'Q900005', name: 'Ganesh Rao', aliases: ['Gani'], photoCount: 5 },
  { id: 'Q900006', name: 'Anika Shah', aliases: ['Ani'], photoCount: 4 },
  // Shares a name with the own person "Arjun Mehta".
  { id: 'Q900007', name: 'Arjun Mehta', aliases: [], photoCount: 3 },
];

/** In-memory access requests for the admin page demo; decisions move rows between tabs until the dev server restarts. */
const REQUESTS: AccessRequest[] = [
  { id: 1, email: 'priya.demo@example.com', note: 'Friend of the family, would love to see the Kabini photos.', status: 'pending', createdAt: '2026-11-14T09:30:00Z', decidedAt: null },
  { id: 2, email: 'a-very-long-demo-address-for-layout-checks@subdomain.example.com', note: 'x'.repeat(200), status: 'pending', createdAt: '2026-11-13T18:05:00Z', decidedAt: null },
  { id: 3, email: 'rohan.demo@example.com', note: null, status: 'pending', createdAt: '2026-11-12T07:10:00Z', decidedAt: null },
  { id: 4, email: 'meera.demo@example.com', note: '<b>not bold</b> & friends', status: 'approved', createdAt: '2026-11-08T11:00:00Z', decidedAt: '2026-11-09T10:00:00Z' },
  { id: 5, email: 'spam.demo@example.com', note: 'buy now', status: 'denied', createdAt: '2026-11-07T11:00:00Z', decidedAt: '2026-11-07T12:00:00Z' },
  { id: 6, email: 'old.demo@example.com', note: null, status: 'revoked', createdAt: '2026-10-01T11:00:00Z', decidedAt: '2026-11-01T12:00:00Z' },
];

/** Dummy unnamed faces (three groups); ignoring and restoring flips them until the dev server restarts. */
const FACE_GROUPS = [4, 2, 1];
const FACES: SerializedFace[] = FACE_GROUPS.flatMap((size, g) =>
  Array.from({ length: size }, (_, i) => ({
    id: `mock-face-${g}-${i}`,
    photoId: `mock-face-photo-${g}-${i}`,
    thumbnailUrl: `/thumbnails/mock-face-${g}-${i}`,
    cropUrl: null,
    bbox: { x: 0.25, y: 0.15, w: 0.5, h: 0.6 },
    detScore: 0.99,
    personId: null,
    personName: null,
    status: 'unassigned' as const,
    matchScore: null,
    ignored: false,
  })),
);

const NEXT_STATUS = { approve: 'approved', deny: 'denied', revoke: 'revoked' } as const;

/** Auto matches already confirmed or rejected, kept until the dev server restarts. */
const REVIEWED = new Set<string>();
const AUTO_PAGE = 48;

/** One dummy auto match per photo of the person (up to 60), weakest first, cut from the photo's thumbnail. */
function autoFacesOf(personId: string): SerializedFace[] {
  const person = OWN.find((p) => p.id === personId);
  return LIBRARY.filter((m) => m.people.includes(personId))
    .flatMap((m) => [0, 1].map((n) => ({ m, n })))
    .slice(0, 60)
    .map(({ m, n }, i) => ({
      id: `auto-${personId}-${m.photo.id}-${n}`,
      photoId: m.photo.id,
      thumbnailUrl: `/thumbnails/${m.photo.id}`,
      cropUrl: null,
      bbox: { x: 0.2 + n * 0.3, y: 0.2, w: 0.3, h: 0.45 },
      detScore: 0.99,
      personId,
      personName: person?.name ?? null,
      status: 'auto' as const,
      matchScore: 0.5 + i / 200,
      ignored: false,
    }));
}

/** One dummy face of the person on each asked photo that shows them; every second one is still an auto match. */
function personFacesOf(personId: string, photoIds: string[]): SerializedFace[] {
  const person = OWN.find((p) => p.id === personId);
  return LIBRARY.filter((m) => m.people.includes(personId) && photoIds.includes(m.photo.id)).map((m, i) => ({
    id: `person-${personId}-${m.photo.id}`,
    photoId: m.photo.id,
    thumbnailUrl: `/thumbnails/${m.photo.id}`,
    cropUrl: null,
    bbox: { x: 0.2, y: 0.2, w: 0.3, h: 0.45 },
    detScore: 0.99,
    personId,
    personName: person?.name ?? null,
    status: i % 2 === 0 ? ('auto' as const) : ('confirmed' as const),
    matchScore: i % 2 === 0 ? 0.6 : null,
    ignored: false,
  }));
}

/** The dummy library by month, newest first, at most 8 photos shown per month. */
function timelineMonths(): TimelineGroup[] {
  const months = new Map<string, SerializedPhoto[]>();
  const dated = LIBRARY.map((m) => m.photo).filter((p) => p.dateTime);
  for (const p of dated.sort((a, b) => b.dateTime!.localeCompare(a.dateTime!))) {
    const key = p.dateTime!.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), p]);
  }
  return [...months].map(([key, all]) => ({ key, total: all.length, shown: Math.min(all.length, 8), photos: all.slice(0, 8) }));
}

/** Saved cover framing per album, kept until the dev server restarts. */
const FRAMINGS = new Map<string, Framing & { hash: string }>();

/** The dummy viewer's favourites (the Worker keeps one list for each user). Two start marked, to show the album. */
const FAVOURITES_ALBUM = '@favourites';
const FAVORITES = new Set<string>();


/** Dummy species, keyed by scientific name (what `species=` filters on). */
const SPECIES = [
  { scientific: 'Panthera pardus', common: 'Leopard' },
  { scientific: 'Pavo cristatus', common: 'Indian Peafowl' },
  { scientific: 'Haliastur indus', common: 'Brahminy Kite' },
  { scientific: 'Axis axis', common: 'Chital' },
  { scientific: 'Alcedo atthis', common: 'Common Kingfisher' },
];

interface Theme {
  name: string;
  month: number;
  /** Gradient colours, top left to bottom right, and the hue of the soft sun. */
  from: string;
  to: string;
  subjects: string[];
  tags: string[];
  captions: string[];
  scene: string;
}
const THEMES: Theme[] = [
  {
    name: 'Savanna Sunrise (Jan 2026)',
    month: 1,
    from: '#f4a259',
    to: '#5b1f1a',
    subjects: ['Lion', 'African elephant', 'Giraffe', 'Zebra'],
    tags: ['savanna', 'wildlife', 'golden hour', 'telephoto'],
    captions: ['Between the trees', 'Morning mist', 'Golden hour', 'Long shadows'],
    scene: 'savanna',
  },
  {
    name: 'Misty Forest Trek',
    month: 2,
    from: '#72b896',
    to: '#0e2f2a',
    subjects: ['Red fox', 'Sambar deer', 'Great horned owl', 'Grey langur'],
    tags: ['forest', 'wildlife', 'mist', 'trail'],
    captions: ['First light on the trail', 'Under the canopy', 'Still morning', 'Fern and fog'],
    scene: 'misty forest',
  },
  {
    name: 'Coastal Weekend',
    month: 3,
    from: '#6ec1f5',
    to: '#14305a',
    subjects: ['Brown pelican', 'Sea gull', 'Ghost crab', 'Fishing boat'],
    tags: ['beach', 'coast', 'sea', 'sunny'],
    captions: ['Low tide', 'Salt wind', 'Pier at noon', 'Waves and wings'],
    scene: 'coast',
  },
  {
    name: 'Family Reunion',
    month: 4,
    from: '#dc86b4',
    to: '#3a1f55',
    subjects: ['Person', 'Birthday cake', 'Children playing', 'Group photo'],
    tags: ['family', 'celebration', 'indoor', 'portrait'],
    captions: ['Everyone together', 'Cake time', 'Garden games', 'Cousins'],
    scene: 'garden',
  },
];
// More albums so the albums page has several pages of whole rows (the first four are the README ones).
const MORE: [string, number, string, string, string[], string[], string][] = [
  ['Mountain Weekend', 5, '#8fb8de', '#1f3552', ['Pine marten', 'Himalayan monal', 'Hiker'], ['mountain', 'trail', 'clouds', 'hiking'], 'mountain'],
  ['Birthday Party', 5, '#f2b36d', '#5a2a3c', ['Birthday cake', 'Balloons', 'Children playing'], ['family', 'celebration', 'indoor', 'candles'], 'living room'],
  ['Temple Visit', 6, '#e6c27a', '#4a2a14', ['Temple gopuram', 'Lamp', 'Devotee'], ['temple', 'architecture', 'festival', 'stone'], 'temple courtyard'],
  ['Backwater Boat Ride', 6, '#7fc9c0', '#15404a', ['Kingfisher', 'Houseboat', 'Egret'], ['backwaters', 'boat', 'calm', 'palm'], 'backwaters'],
  ['Summer Camp', 7, '#a7d676', '#26441e', ['Campfire', 'Tent', 'Children playing'], ['camp', 'outdoor', 'friends', 'summer'], 'campsite'],
  ['Diwali Lights', 11, '#f0a15c', '#3b1a3f', ['Diya', 'Rangoli', 'Sparkler'], ['festival', 'lights', 'night', 'family'], 'courtyard'],
  ['Rainy Season', 8, '#9db4c9', '#1f2d3d', ['Peacock', 'Umbrella', 'Frog'], ['rain', 'monsoon', 'green', 'puddle'], 'garden'],
  ['School Annual Day', 12, '#c99ae0', '#2c1a4f', ['Stage', 'Dancer', 'Group photo'], ['school', 'stage', 'costume', 'event'], 'auditorium'],
  ['Forest Safari', 9, '#d9b36b', '#3a2c12', ['Tiger', 'Spotted deer', 'Gaur'], ['safari', 'wildlife', 'jungle', 'jeep'], 'dry forest'],
  ['Hampi Ruins', 10, '#e8b27c', '#4a2a1c', ['Stone chariot', 'Boulders', 'Monkey'], ['ruins', 'heritage', 'boulders', 'sunset'], 'ruins'],
  ['Wedding Weekend', 12, '#f4a6b8', '#4a1f3a', ['Bride and groom', 'Mehendi', 'Group photo'], ['wedding', 'celebration', 'ceremony', 'family'], 'wedding hall'],
  ['Tea Estate Trek', 3, '#9ccf95', '#143a25', ['Tea pickers', 'Mist', 'Hornbill'], ['tea', 'hills', 'mist', 'trail'], 'tea estate'],
  ['Beach Bonfire', 4, '#f5a56a', '#1b2a52', ['Bonfire', 'Friends', 'Crab'], ['beach', 'night', 'friends', 'waves'], 'beach'],
  ['New Year Eve', 12, '#8e8be6', '#161a3f', ['Fireworks', 'Friends', 'Cake'], ['party', 'night', 'celebration', 'lights'], 'rooftop'],
];
for (const [name, month, from, to, subjects, tags, scene] of MORE) {
  THEMES.push({
    name,
    month,
    from,
    to,
    subjects,
    tags,
    scene,
    captions: ['Golden light', 'Together', 'Quiet moment', 'Just after sunrise'],
  });
}
const ALBUMS = THEMES.map((t) => t.name);

/** Small deterministic PRNG so the dummy library is identical on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

interface MockPhoto {
  species: string[];
  /** Dominant colors of the generated thumbnail's gradient (slug names). */
  palette: { name: string; hex: string; share: number }[];
  photo: SerializedPhoto;
  people: string[];
  known: string[];
}

function buildLibrary(): MockPhoto[] {
  const rand = rng(42);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const out: MockPhoto[] = [];
  for (let i = 0; i < 270; i++) {
    const people = OWN.filter(() => rand() < 0.22).map((p) => p.id);
    const known = KNOWN.filter(() => rand() < 0.15).map((k) => k.id);
    const theme = THEMES[i % THEMES.length];
    const subject = pick(theme.subjects);
    // Most photos sit in the album's own month of 2026, the rest are older, so the timeline has some spread.
    const recent = rand() < 0.75;
    const year = recent ? 2026 : 2018 + Math.floor(rand() * 8);
    const month = recent ? theme.month : 1 + Math.floor(rand() * 12);
    const day = 1 + Math.floor(rand() * 28);
    const pad = (n: number) => String(n).padStart(2, '0');
    const dated = rand() > 0.08;
    const tags = [subject.toLowerCase(), pick(theme.tags), pick(theme.tags)].filter((t, k, a) => a.indexOf(t) === k);
    const id = `mock-${pad(i)}`;
    out.push({
      people,
      known,
      species: SPECIES.filter((_, k) => (i + k) % 9 === 0).map((s) => s.scientific),
      palette: themePalette(theme),
      photo: {
        id,
        canEdit: true,
        path: null,
        driveFileId: null,
        source: 'local',
        filename: `IMG_${String(i + 1000).padStart(4, '0')}.jpg`,
        dateTime: dated ? `${year}-${pad(month)}-${pad(day)}T10:00:00` : null,
        ...mockSize(i),
        format: 'jpeg',
        fileSize: 1_000_000,
        subjects: tags,
        colors: [],
        patterns: [],
        tags,
        season: null,
        environment: null,
        album: theme.name,
        description: `A ${subject.toLowerCase()} in the ${theme.scene}, softly lit, with a clean out-of-focus background.`,
        suggestedHashtags: [],
        instagramSuggested: null,
        thumbnailUrl: `/thumbnails/${id}`,
        shortCaption: theme.captions[Math.floor(i / THEMES.length) % theme.captions.length],
        aestheticScore: 1 + ((i * 3 + Math.floor(i / 4)) % 10),
        combinedScore: 1 + ((i * 3 + Math.floor(i / 4)) % 10),
      },
    });
  }
  return out;
}

const LIBRARY = buildLibrary();
// photoCount matches the dummy library, so a list count and a search total agree.
for (const p of OWN) p.photoCount = LIBRARY.filter((m) => m.people.includes(p.id)).length;
// One person has a cover (their newest photo), so the Cover badge shows on their page.
const newestOfAsha = LIBRARY.filter((m) => m.people.includes('own-asha'))
  .map((m) => m.photo)
  .sort((a, b) => (b.dateTime ?? '').localeCompare(a.dateTime ?? ''))[0];
if (newestOfAsha) OWN[0].cover = personFacesOf('own-asha', [newestOfAsha.id])[0];
// Each own person has a cover with a drawn face crop, so the mosaic portrait can be checked by eye.
for (const p of OWN) {
  const newest = p.cover ?? personFacesOf(p.id, LIBRARY.filter((m) => m.people.includes(p.id)).slice(0, 1).map((m) => m.photo.id))[0];
  p.cover = { ...newest, cropUrl: `/faces/cover-${p.id}/crop` };
}
for (const p of CROWD) p.cover = { ...OWN[0].cover!, id: `face-${p.id}`, personId: p.id, personName: p.name, cropUrl: `/faces/cover-${p.id}/crop` };
for (const k of KNOWN) k.photoCount = LIBRARY.filter((m) => m.known.includes(k.id)).length;

/** The colors of a theme's gradient, with the shared method: a 2x1 image of its two colours. */
function themePalette(t: Theme): { name: string; hex: string; share: number }[] {
  const rgb = [t.from, t.to].flatMap((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)));
  return paletteFromRgb(rgb, 2, 1).map((c) => ({ ...c, name: colorSlug(c.name) }));
}

function list(v: string | null): string[] {
  return v ? v.split(',').filter(Boolean) : [];
}

function search(params: URLSearchParams): { results: SerializedPhoto[]; total: number } {
  const q = (params.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const album = params.get('album');
  const people = list(params.get('people'));
  const known = list(params.get('known'));
  const species = params.get('species');
  const from = params.get('from');
  const to = params.get('to');
  const onThisDay = params.get('onThisDay');
  const colors = list(params.get('colors'));
  const limit = Math.min(100, Math.max(1, Number(params.get('limit') ?? 30) || 30));
  const offset = Math.max(0, Number(params.get('offset') ?? 0) || 0);
  const sort = params.get('sort') ?? 'date';

  const matched = LIBRARY.filter((m) => {
    const p = m.photo;
    const date = p.dateTime?.slice(0, 10) ?? null;
    if (album === FAVOURITES_ALBUM ? !FAVORITES.has(p.id) : album && p.album !== album) return false;
    if (!people.every((id) => m.people.includes(id))) return false;
    if (!known.every((id) => m.known.includes(id))) return false;
    if (species && !species.split(',').every((n) => speciesOf(m).some((s) => s.scientific === n))) return false;
    if (!colors.every((c) => m.palette.some((p) => p.name === c))) return false;
    if (from && (!date || date < from)) return false;
    if (to && (!date || date > to)) return false;
    if (onThisDay && (!date || date.slice(5) !== onThisDay)) return false;
    const text = `${p.description} ${p.tags.join(' ')} ${p.album}`.toLowerCase();
    return q.every((w) => text.includes(w));
  }).map((m) => m.photo);

  const sorted = [...matched].sort((a, b) => {
    if (sort === 'name') return (a.filename ?? '').localeCompare(b.filename ?? '');
    if (sort === 'rating') return (b.combinedScore ?? 0) - (a.combinedScore ?? 0);
    return (b.dateTime ?? '').localeCompare(a.dateTime ?? '');
  });
  return { results: sorted.slice(offset, offset + limit).map(withFlag), total: matched.length };
}

/** The photo as the Worker sends it: with the caller's favourite flag. */
const withFlag = (p: SerializedPhoto): SerializedPhoto => ({ ...p, favorite: FAVORITES.has(p.id) });

/** The Favourites entry of the album list: the newest favourite is the cover. */
function favouritesEntry() {
  const mine = LIBRARY.map((m) => m.photo)
    .filter((p) => FAVORITES.has(p.id))
    .sort((a, b) => (b.dateTime ?? '').localeCompare(a.dateTime ?? ''));
  return {
    name: FAVOURITES_ALBUM,
    photoCount: mine.length,
    coverPhotoId: mine[0]?.id ?? null,
    coverThumbnailUrl: mine[0]?.thumbnailUrl ?? null,
    coverFraming: null,
    latestDate: mine[0]?.dateTime ?? null,
    role: 'owner' as const,
    virtual: true as const,
  };
}

/** Skin, hair and background of each drawn face. */
const FACE_COLOURS: [string, string, string][] = [
  ['#e2ad84', '#2a170e', '#35507a'],
  ['#b07a52', '#17100c', '#d8b25c'],
  ['#f1c9a5', '#8a4b22', '#2f6b58'],
  ['#8a5a3b', '#111111', '#c9d3e6'],
  ['#d9a47a', '#8d8d8d', '#6a2f55'],
];

function faceSvg(id: string): string {
  const index = Math.max(0, [...OWN, ...CROWD].findIndex((p) => id === `cover-${p.id}`));
  const [skin, hair, background] = FACE_COLOURS[index % FACE_COLOURS.length];
  const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string) =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 100 100">` +
    `<rect width="100" height="100" fill="${background}"/>` +
    // The colours repeat after 5 people, so each later person has an own shirt.
    ellipse(50, 108, 40, 28, index < FACE_COLOURS.length ? '#20242e' : `hsl(${(index * 47) % 360},40%,45%)`) +
    ellipse(50, 44, 33, 36, hair) +
    ellipse(50, 53, 26, 32, skin) +
    ellipse(50, 27, 27, 13, hair) +
    ellipse(40, 50, 3.6, 3, '#1d1410') +
    ellipse(60, 50, 3.6, 3, '#1d1410') +
    `<path d="M40,65 Q50,75 60,65" fill="none" stroke="#7a3b33" stroke-width="2.6"/></svg>`
  );
}

/** Photos of the asked people: shared photos first, then newest first. */
function mosaicPhotos(ids: string[]): MosaicPhoto[] {
  const count = (m: MockPhoto) => ids.filter((id) => m.people.includes(id)).length;
  return LIBRARY.filter((m) => count(m) > 0)
    .sort((a, b) => count(b) - count(a) || (b.photo.dateTime ?? '').localeCompare(a.photo.dateTime ?? ''))
    .slice(0, 400)
    .map((m) => ({ id: m.photo.id, thumbnailUrl: m.photo.thumbnailUrl! }));
}

/** Invented links between 3 groups, one separate pair and a few people alone, from 2012 to 2026. */
function galaxy(): GalaxyData {
  const ids = [...OWN, ...CROWD].map((p) => p.id);
  const years = (photos: number, seed: number): [number, number][] => {
    const first = 2012 + (seed % 9);
    const last = seed % 4 === 0 ? Math.min(2026, first + 4) : 2026;
    const each = Math.max(1, Math.floor(photos / (last - first + 1)));
    return Array.from({ length: Math.min(photos, last - first + 1) }, (_, i) => [first + i, each]);
  };
  const withTotal = (list: [number, number][]) => ({ photos: list.reduce((sum, [, n]) => sum + n, 0), years: list });
  const links: GalaxyData['links'] = [];
  const add = (a: number, b: number, photos: number) =>
    links.push({ a: ids[a], b: ids[b], ...withTotal(years(photos, a * 3 + b)) });
  let base = 0;
  for (const size of [9, 8, 6]) {
    for (let i = 1; i < size; i++) {
      add(base, base + i, 20 + ((i * 53) % 180));
      if (i > 1) add(base + i - 1, base + i, 8 + ((i * 31) % 70));
      if (i > 3) add(base + i - 3, base + i, 4 + ((i * 17) % 30));
    }
    base += size;
  }
  add(0, 9, 24);
  add(2, 18, 8);
  add(23, 24, 22);
  const people = ids.map((id, i) => {
    const own = links.filter((l) => l.a === id || l.b === id);
    const most = Math.max(6 + (i % 5), ...own.map((l) => l.photos));
    return { id, ...withTotal(years(most + 10, i)) };
  });
  return { people, links };
}

/** Some library photos for a link of the galaxy. */
function together(a: string, b: string): TogetherData {
  const link = galaxy().links.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  if (!link) return { total: 0, photos: [] };
  const count = Math.min(12, link.photos);
  const photos = Array.from({ length: count }, (_, i) => {
    const m = LIBRARY[(i * 7 + a.length + b.charCodeAt(b.length - 1)) % LIBRARY.length];
    const year = link.years[Math.floor((i * link.years.length) / count)]?.[0] ?? null;
    return { id: m.photo.id, thumbnailUrl: m.photo.thumbnailUrl!, year };
  });
  return { total: link.photos, photos };
}

/** A themed placeholder in the photo's own shape: album colours, a soft sun, a dark hill and the subject as a label. */
function thumbnailSvg(id: string): string {
  const index = Number(/(\d+)$/.exec(id)?.[1] ?? 0);
  const { width: w, height: ht } = mockSize(index);
  const photo = LIBRARY.find((m) => m.photo.id === id)?.photo;
  const theme = THEMES.find((t) => t.name === photo?.album) ?? THEMES[index % THEMES.length];
  const label = photo ? (photo.subjects[0] ?? '') : '';
  const subject = label ? label[0].toUpperCase() + label.slice(1) : '';
  const W = 400;
  const H = Math.round((W * ht) / w);
  // Sun position and hill shape vary a little per photo, deterministically.
  const sx = 0.2 + ((index * 37) % 60) / 100;
  const sy = 0.2 + ((index * 17) % 25) / 100;
  const hill = H * (0.78 + ((index * 7) % 8) / 100);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${theme.from}"/><stop offset="1" stop-color="${theme.to}"/></linearGradient>` +
    `<radialGradient id="s"><stop offset="0" stop-color="#fff" stop-opacity="0.95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>` +
    `<rect width="${W}" height="${H}" fill="url(#g)"/>` +
    `<circle cx="${Math.round(W * sx)}" cy="${Math.round(H * sy)}" r="${Math.round(Math.min(W, H) * 0.17)}" fill="url(#s)"/>` +
    `<path d="M0,${hill} C${W * 0.3},${hill - H * 0.08} ${W * 0.6},${hill + H * 0.06} ${W},${hill - H * 0.03} L${W},${H} L0,${H} Z" fill="#000" fill-opacity="0.32"/>` +
    (subject
      ? `<text x="${W / 2}" y="${H - 12}" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#fff" fill-opacity="0.75">${subject}</text>`
      : '') +
    `</svg>`
  );
}

/** The newest dated photo is the album's cover (undated last), so the card date matches the album name. */
function coverOf(album: string): SerializedPhoto | undefined {
  return LIBRARY.filter((m) => m.photo.album === album)
    .map((m) => m.photo)
    .sort((x, y) => (y.dateTime ?? '').localeCompare(x.dateTime ?? ''))[0];
}

// One shared-with-you album, to show the viewer state.
const viewerOnly = (album: string) => ALBUMS.indexOf(album) === 2;

/** PUT /albums/framing, answering like the Worker (200, 400, 403, 404, 409). */
function putFraming(req: IncomingMessage, res: ServerResponse): true {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw) ?? {};
    } catch {
      body = {};
    }
    const { album, contentHash, x, y, zoom } = body;
    const within = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && v >= min && v <= max;
    const named = typeof album === 'string' && typeof contentHash === 'string';
    if (!named || !within(x, 0, 100) || !within(y, 0, 100) || !within(zoom, 1, 3))
      return sendJson(res, 400, { error: 'Invalid framing' });
    const cover = coverOf(album);
    if (!cover) return sendJson(res, 404, { error: 'Not found' });
    if (viewerOnly(album)) return sendJson(res, 403, { error: 'Forbidden' });
    if (cover.thumbnailUrl !== `/thumbnails/${contentHash}`)
      return sendJson(res, 409, { error: 'The album cover has changed' });
    const coverFraming = x === 50 && y === 50 && zoom === 1 ? null : { x, y, zoom };
    if (coverFraming) FRAMINGS.set(album, { hash: contentHash, ...coverFraming });
    else FRAMINGS.delete(album);
    return sendJson(res, 200, { album, coverFraming });
  });
  return true;
}

function sendJson(res: ServerResponse, status: number, body: unknown): true {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
  return true;
}

/** Invented dashboard facts, one list for each topic. */
const INSIGHTS: Record<string, Fact[]> = {
  time: [
    { id: 'top-month', data: { counts: [30, 28, 60, 45, 52, 110, 40, 35, 48, 55, 38, 70], total: 611 } },
    { id: 'top-weekday', data: { counts: [90, 60, 55, 130, 70, 80, 126], total: 611 } },
    { id: 'records', data: { busiest: { date: '2025-03-12', count: 96 }, gap: { days: 74, from: '2024-07-01', to: '2024-09-13' } } },
    { id: 'shifts', data: { older: { from: 2018, to: 2021, month: 12 }, newer: { from: 2022, to: 2025, month: 3 } } },
  ],
  gear: [
    { id: 'top-lens', data: { lens: 'Demo 150-600mm', hits: 64, photos: 240, knownLensPhotos: 480 } },
    { id: 'hit-rate', data: { lenses: [{ lens: 'Demo 150-600mm', hits: 64, photos: 240 }, { lens: 'Demo 70-200mm', hits: 21, photos: 140 }, { lens: 'Demo 18-55mm', hits: 8, photos: 100 }] } },
    { id: 'recipe', data: { weekday: 0, slot: 6, focal: '400-plus', hits: 31, photos: 100, allHits: 80, allPhotos: 611 } },
    { id: 'zoom', data: { lens: 'Demo 150-600mm', min: 150, max: 600, atMax: 149, photos: 240, buckets: [{ from: 150, to: 240, photos: 40 }, { from: 240, to: 330, photos: 14 }, { from: 330, to: 420, photos: 18 }, { from: 420, to: 510, photos: 19 }, { from: 510, to: 600, photos: 149 }] } },
    { id: 'burst', data: { years: [{ year: 2022, photos: 120, moments: 60 }, { year: 2023, photos: 150, moments: 50 }, { year: 2025, photos: 300, moments: 50 }] } },
    { id: 'progress', data: { years: [{ year: 2022, photos: 120, hits: 11, camera: 'Demo One' }, { year: 2023, photos: 150, hits: 18, camera: 'Demo One' }, { year: 2025, photos: 300, hits: 63, camera: 'Demo Two' }] } },
    { id: 'cameras', data: { total: 5, cameras: [{ camera: 'Demo Compact', first: '2015-02-01', last: '2018-06-01', photos: 80 }, { camera: 'Demo One', first: '2018-01-01', last: '2024-01-01', photos: 270 }, { camera: 'Demo Two', first: '2024-02-01', last: '2025-12-01', photos: 300 }] } },
  ],
  wildlife: [
    { id: 'life-list', data: { total: 84, year: 2025, newInYear: 12, once: 19, byYear: [{ year: 2021, total: 22 }, { year: 2022, total: 40 }, { year: 2023, total: 55 }, { year: 2024, total: 72 }, { year: 2025, total: 84 }] } },
    { id: 'best-chance', data: { items: [{ species: 'Sandpiper', photos: 41, month: 3, slot: 6, slots: [{ slot: 6, photos: 12 }, { slot: 8, photos: 7 }, { slot: 16, photos: 4 }] }, { species: 'Heron', photos: 33, month: 11, slot: 16, slots: [{ slot: 16, photos: 9 }] }] } },
  ],
  people: [
    { id: 'together', data: { pairs: [{ a: { id: 'own-asha', name: 'Asha Rao' }, b: { id: 'own-ravi', name: 'Ravi Menon' }, photos: 18 }, { a: { id: 'own-asha', name: 'Asha Rao' }, b: { id: 'own-meera', name: 'Meera Iyer' }, photos: 12 }] } },
    { id: 'missed', data: { person: { id: 'own-meera', name: 'Meera Iyer' }, lastDate: '2024-08-02', photos: 22 } },
  ],
  places: [
    { id: 'travel', data: { km: 1380, place: 'Demo Harbor, IN', date: '2019-05-02', gpsPhotos: 66 } },
    { id: 'places', data: { year: 2025, newCount: 3, top: [{ place: 'Demo Town, IN', days: 31, photos: 200 }, { place: 'Demo Hills, IN', days: 9, photos: 48 }, { place: 'Demo Lake, IN', days: 5, photos: 20 }], gpsPhotos: 66 } },
  ],
};

/** Two invented earlier years made of library photos, dated around `date`. */
function onThisDay(date: string) {
  const [year, rest] = [Number(date.slice(0, 4)), date.slice(4)];
  const pick = (back: number, from: number, count: number) => ({
    year: year - back,
    photos: LIBRARY.slice(from, from + count).map((m) => ({ ...m.photo, dateTime: `${year - back}${rest}T06:00:00` })),
  });
  return { date, years: [pick(2, 0, 7), pick(6, 8, 4)] };
}

/** Reads a JSON request body; a body that does not parse is {}. */
function readJson(req: IncomingMessage, then: (body: Record<string, unknown>) => void): true {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    let body: unknown;
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      body = {};
    }
    then(body && typeof body === 'object' ? (body as Record<string, unknown>) : {});
  });
  return true;
}

/** Album places (PUT /albums/place). "Coastal Weekend" has GPS photos instead; "Family Reunion" has no place yet. */
const PLACES = new Map<string, AlbumPlace>([
  [ALBUMS[0], { name: 'Serengeti, Tanzania', lat: -2.333, lon: 34.833 }],
  [ALBUMS[1], { name: 'Great Smoky Mountains, United States', lat: 35.611, lon: -83.489 }],
]);
/** Three stops on the California coast for the GPS album. */
const COAST: [number, number, string][] = [
  [36.6002, -121.8947, 'Monterey, US'],
  [36.5552, -121.9233, 'Carmel-by-the-Sea, US'],
  [36.2704, -121.8081, 'Big Sur, US'],
];

function journeyPhoto(m: MockPhoto, k: number): JourneyPhoto {
  const gps = m.photo.album === ALBUMS[2] ? COAST[Math.floor((k * COAST.length) / 70) % COAST.length] : null;
  return {
    id: m.photo.id,
    contentHash: m.photo.id,
    dateTime: m.photo.dateTime,
    lat: gps ? gps[0] + ((k % 5) - 2) * 0.002 : null,
    lon: gps ? gps[1] + ((k % 3) - 1) * 0.002 : null,
    place: gps ? gps[2] : null,
    score: m.photo.combinedScore ?? null,
  };
}

function journeyAlbum(name: string): JourneyAlbumPhotos {
  const photos = LIBRARY.filter((m) => m.photo.album === name)
    .sort((a, b) => (a.photo.dateTime ?? '~').localeCompare(b.photo.dateTime ?? '~'))
    .map(journeyPhoto);
  return {
    name,
    date: coverOf(name)?.dateTime ?? null,
    place: PLACES.get(name) ?? null,
    gps: photos.filter((p) => p.lat !== null),
    top: [...photos].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.id.localeCompare(b.id)).slice(0, 10),
  };
}

/** Invented map centers for each mock album (by album index). The last one sits near 180 to try the wrapped view. */
const MAP_CENTERS: [number, number][] = [
  [-2.333, 34.833],
  [35.611, -83.489],
  [36.5552, -121.9233],
  [12.97, 77.59],
  [-17.8, 179.6],
];

/** A stable invented GPS point for the photo at library index i. About 1 in 5 photos has no GPS. */
function mapPointOf(m: MockPhoto, i: number): [string, number, number] | null {
  if (i % 5 === 4) return null;
  const [lat, lon] = MAP_CENTERS[Math.max(0, ALBUMS.indexOf(m.photo.album ?? '')) % MAP_CENTERS.length];
  const r = rng(i + 7);
  const wrap = (v: number) => (v > 180 ? v - 360 : v);
  return [m.photo.id, Number((lat + (r() - 0.5) * 0.6).toFixed(5)), Number(wrap(lon + (r() - 0.5) * 0.9).toFixed(5))];
}

/** GET /map/points with the album, people and known filters, best score first. */
function mapPoints(params: URLSearchParams) {
  const album = params.get('album');
  const people = list(params.get('people'));
  const known = list(params.get('known'));
  const points = LIBRARY.flatMap((m, i) => {
    if (album === FAVOURITES_ALBUM ? !FAVORITES.has(m.photo.id) : album && m.photo.album !== album) return [];
    if (!people.every((id) => m.people.includes(id)) || !known.every((id) => m.known.includes(id))) return [];
    const p = mapPointOf(m, i);
    return p ? [{ p, score: m.photo.combinedScore ?? -1 }] : [];
  })
    .sort((a, b) => b.score - a.score || a.p[0].localeCompare(b.p[0]))
    .map((x) => x.p);
  return { points, truncated: false };
}

/** Journeys of the dev session, kept until the dev server restarts. The mock does not check the body shape. */
const JOURNEYS = new Map<string, JourneyBody & { id: string; updatedAt: number }>();

/** The journey routes and PUT /albums/place, answering like the Worker. Returns false for other paths. */
function journeyRoutes(req: IncomingMessage, res: ServerResponse, path: string, url: URL, method: string): boolean {
  if (method === 'PUT' && path === '/albums/place')
    return readJson(req, ({ album, place }) => {
      if (typeof album !== 'string' || !ALBUMS.includes(album)) return sendJson(res, 404, { error: 'Not found' });
      if (viewerOnly(album)) return sendJson(res, 403, { error: 'Forbidden' });
      if (place) PLACES.set(album, place as AlbumPlace);
      else PLACES.delete(album);
      sendJson(res, 200, { album, place: place ?? null });
    });
  if (method === 'GET' && path === '/journeys/photos') {
    const names = url.searchParams.getAll('albums').filter(Boolean);
    if (names.length === 0 || names.length > 10) return sendJson(res, 400, { error: 'Give 1 to 10 albums' });
    if (names.some((n) => !ALBUMS.includes(n))) return sendJson(res, 404, { error: 'Not found' });
    return sendJson(res, 200, { albums: names.map(journeyAlbum) });
  }
  if (method === 'GET' && path === '/journeys')
    return sendJson(res, 200, {
      journeys: [...JOURNEYS.values()]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(({ id, title, albums, updatedAt }) => ({ id, title, albums, updatedAt })),
    });
  if (method === 'POST' && path === '/journeys')
    return readJson(req, (body) => {
      const id = `journey-${JOURNEYS.size + 1}-${Date.now().toString(36)}`;
      JOURNEYS.set(id, { ...(body as unknown as JourneyBody), id, updatedAt: Date.now() });
      sendJson(res, 201, { id });
    });
  const one = /^\/journeys\/([^/]+)$/.exec(path);
  if (!one) return false;
  const id = decodeURIComponent(one[1]);
  const found = JOURNEYS.get(id);
  if (!found) return sendJson(res, 404, { error: 'Not found' });
  if (method === 'GET') return sendJson(res, 200, { ...found, hiddenAlbums: [] });
  if (method === 'DELETE') {
    JOURNEYS.delete(id);
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (method === 'PUT')
    return readJson(req, (body) => {
      JOURNEYS.set(id, { ...(body as unknown as JourneyBody), id, updatedAt: Date.now() });
      res.statusCode = 204;
      res.end();
    });
  return false;
}

/** Species the owner set by hand (photo id to a name, or null for "Not an animal"). Kept until the dev server restarts. */
const SPECIES_OVERRIDE = new Map<string, SpeciesName | null>();
const SPECIES_COVER = new Map<string, string>();
/** The viewer's framing of each species cover: `{ x, y, zoom }` for the cover photo it was saved with. */
const SPECIES_FRAMING = new Map<string, { photoId: string; x: number; y: number; zoom: number }>();
interface SpeciesName {
  common: string;
  scientific: string;
}

/** The effective species of a mock photo: the override wins. */
function speciesOf(m: MockPhoto): SpeciesName[] {
  if (SPECIES_OVERRIDE.has(m.photo.id)) {
    const o = SPECIES_OVERRIDE.get(m.photo.id);
    return o ? [o] : [];
  }
  return m.species.flatMap((sci) => SPECIES.filter((s) => s.scientific === sci));
}

function speciesCard(s: SpeciesName) {
  const have = LIBRARY.filter((m) => speciesOf(m).some((x) => x.scientific === s.scientific));
  if (have.length === 0) return null;
  const coverId = SPECIES_COVER.get(s.scientific);
  const framed = SPECIES_FRAMING.get(s.scientific);
  const cover = have.find((m) => m.photo.id === coverId) ?? have.reduce((a, b) => ((b.photo.combinedScore ?? 0) > (a.photo.combinedScore ?? 0) ? b : a));
  return {
    ...s,
    photoCount: have.length,
    albumCount: new Set(have.map((m) => m.photo.album)).size,
    cover: {
      photoId: cover.photo.id,
      thumbnailUrl: `/thumbnails/${cover.photo.id}`,
      framing: framed && framed.photoId === cover.photo.id ? { x: framed.x, y: framed.y, zoom: framed.zoom } : null,
    },
  };
}

function shuffled<T>(xs: T[]): T[] {
  return xs.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

function honeycombRounds(species: string | null) {
  const album = !!species;
  const all = LIBRARY.flatMap((m) => speciesOf(m).map((s) => ({ m, s }))).filter((x) => !species || x.s.scientific === species);
  const names = [...new Set((album ? LIBRARY.map((m) => m.photo.album) : SPECIES.map((s) => s.common)))];
  return shuffled(all)
    .slice(0, 10)
    .map(({ m, s }) => {
      const answer = album ? m.photo.album : s.common;
      const choices = shuffled([answer, ...shuffled(names.filter((n) => n !== answer)).slice(0, 3)]);
      return {
        photo: { id: m.photo.id, album: m.photo.album, source: 'local', thumbnailUrl: `/thumbnails/${m.photo.id}`, rating: m.photo.combinedScore ?? null },
        answer,
        choices,
      };
    });
}

/** The species routes, answering like the Worker. Returns false for other paths. */
function speciesRoutes(req: IncomingMessage, res: ServerResponse, path: string, url: URL, method: string): boolean {
  if (path === '/photos/species' && (method === 'PUT' || method === 'DELETE'))
    return readJson(req, ({ photoIds, species }) => {
      const ids = Array.isArray(photoIds) ? (photoIds as string[]) : [];
      if (ids.length === 0 || ids.some((id) => !LIBRARY.some((m) => m.photo.id === id))) return sendJson(res, 404, { error: 'Not found' });
      for (const id of ids) {
        if (method === 'DELETE') SPECIES_OVERRIDE.delete(id);
        else SPECIES_OVERRIDE.set(id, (species as SpeciesName | null) ?? null);
      }
      sendJson(res, 200, { updated: ids.length });
    });
  const gone = path.match(/^\/species\/([^/]+)$/);
  if (method === 'DELETE' && gone) {
    const sci = decodeURIComponent(gone[1]);
    let updated = 0;
    for (const m of LIBRARY) {
      const rest = speciesOf(m).filter((x) => x.scientific !== sci);
      if (rest.length !== speciesOf(m).length) {
        SPECIES_OVERRIDE.set(m.photo.id, rest[0] ?? null);
        updated++;
      }
    }
    return sendJson(res, 200, { updated, remaining: false });
  }
  if (method === 'GET' && path === '/species/suggest') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const list = SPECIES.filter((s) => s.common.toLowerCase().includes(q) || s.scientific.toLowerCase().includes(q));
    return sendJson(res, 200, { species: list.slice(0, 10) });
  }
  if (method === 'GET' && path === '/species/honeycomb') return sendJson(res, 200, { rounds: honeycombRounds(url.searchParams.get('species')) });
  if (method === 'GET' && path === '/species') {
    if (url.searchParams.get('all') === '1') {
      const all = SPECIES.flatMap((s) => speciesCard(s) ?? []).map((c) => ({ scientific: c.scientific, common: c.common, photoCount: c.photoCount }));
      return sendJson(res, 200, { species: all });
    }
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const limit = Number(url.searchParams.get('limit') ?? 24);
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const list = SPECIES.flatMap((s) => {
      const c = speciesCard(s);
      return c && (c.common.toLowerCase().includes(q) || c.scientific.toLowerCase().includes(q)) ? [c] : [];
    }).sort((a, b) => (url.searchParams.get('sort') === 'count' ? b.photoCount - a.photoCount : 0) || a.common.localeCompare(b.common));
    return sendJson(res, 200, { species: list.slice(offset, offset + limit), total: list.length });
  }
  const one = /^\/species\/([^/]+)(\/cover(?:\/framing)?)?$/.exec(path);
  if (!one) return false;
  const sci = decodeURIComponent(one[1]);
  const known = SPECIES.find((s) => s.scientific === sci);
  const card = known ? speciesCard(known) : null;
  if (!card) return sendJson(res, 404, { error: 'Not found' });
  if (method === 'GET' && !one[2]) return sendJson(res, 200, { ...card, canEdit: true });
  if (method === 'PUT' && one[2])
    return readJson(req, (body) => {
      const { photoId } = body;
      const ok = LIBRARY.some((m) => m.photo.id === photoId && speciesOf(m).some((x) => x.scientific === sci));
      if (!ok) return sendJson(res, 404, { error: 'Not found' });
      SPECIES_COVER.set(sci, photoId as string);
      // A new cover clears the framing; the framing route sets it again below.
      if (SPECIES_FRAMING.get(sci)?.photoId !== photoId) SPECIES_FRAMING.delete(sci);
      if (one[2] === '/cover/framing') {
        const { x, y, zoom } = body as { x: number; y: number; zoom: number };
        SPECIES_FRAMING.set(sci, { photoId: photoId as string, x, y, zoom });
      }
      sendJson(res, 200, { photoId });
    });
  return false;
}

/** Answers one `/api/*` request; returns false only for paths outside `/api`. */
export function handleMock(req: IncomingMessage, res: ServerResponse): boolean {
  const url = new URL(req.url ?? '/', 'http://mock.local');
  if (!url.pathname.startsWith('/api/')) return false;
  const path = url.pathname.slice('/api'.length);
  const method = req.method ?? 'GET';

  const decision = /^\/admin\/requests\/(\d+)\/(approve|deny|revoke)$/.exec(path);
  if (method === 'POST' && decision) {
    const found = REQUESTS.find((r) => r.id === Number(decision[1]));
    if (!found) return sendJson(res, 404, { error: 'Not found' });
    found.status = NEXT_STATUS[decision[2] as keyof typeof NEXT_STATUS];
    found.decidedAt = new Date().toISOString();
    return sendJson(res, 200, { request: found });
  }
  if (method === 'PUT' && path === '/albums/framing') return putFraming(req, res);
  if ((path === '/albums/place' || path.startsWith('/journeys')) && journeyRoutes(req, res, path, url, method)) return true;
  const fav = /^\/favorites\/([^/]+)$/.exec(path);
  if (fav && (method === 'PUT' || method === 'DELETE')) {
    const id = decodeURIComponent(fav[1]);
    if (!LIBRARY.some((m) => m.photo.id === id)) return sendJson(res, 404, { error: 'Not found' });
    if (method === 'PUT') FAVORITES.add(id);
    else FAVORITES.delete(id);
    return sendJson(res, 200, { id, favorite: method === 'PUT' });
  }
  if (method === 'POST' && path === '/insights/refresh') return sendJson(res, 200, { removed: 6 });
  const flip = /^\/faces\/(ignore|restore)$/.exec(path);
  if (method === 'POST' && flip) {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const ids = new Set((JSON.parse(raw || '{}') as { faceIds?: string[] }).faceIds ?? []);
      const ignored = flip[1] === 'ignore';
      const changed = FACES.filter((f) => ids.has(f.id) && f.ignored !== ignored);
      for (const f of changed) f.ignored = ignored;
      sendJson(res, 200, ignored ? { ignored: changed.length } : { restored: changed.length });
    });
    return true;
  }
  if (method === 'POST' && /^\/people\/[^/]+\/auto-faces\/review$/.test(path)) {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const { confirm = [], reject = [] } = JSON.parse(raw || '{}') as { confirm?: string[]; reject?: string[] };
      const take = (ids: string[]) => ids.filter((id) => !REVIEWED.has(id) && REVIEWED.add(id));
      sendJson(res, 200, { confirmed: take(confirm), rejected: take(reject) });
    });
    return true;
  }
  if (path.startsWith('/species') || path === '/photos/species') {
    if (speciesRoutes(req, res, path, url, method)) return true;
  }
  if (method !== 'GET')
    return sendJson(res, 405, {
      error: 'The dev mock is read-only apart from admin decisions, cover framing, album places, journeys, ignoring faces, face review and species',
    });
  if (path === '/people/review-queue') {
    const people = OWN.map((p) => ({ id: p.id, count: autoFacesOf(p.id).filter((f) => !REVIEWED.has(f.id)).length }))
      .filter((p) => p.count > 0)
      .sort((a, b) => b.count - a.count);
    return sendJson(res, 200, { people });
  }
  const auto = /^\/people\/([^/]+)\/auto-faces$/.exec(path);
  if (auto) {
    // Same keyset as the Worker, with the face id standing in for the rowid.
    const [score, after] = (url.searchParams.get('cursor') ?? '-1|').split('|');
    const rest = autoFacesOf(decodeURIComponent(auto[1])).filter(
      (f) => !REVIEWED.has(f.id) && (f.matchScore! > Number(score) || (f.matchScore === Number(score) && f.id > after)),
    );
    const faces = rest.slice(0, AUTO_PAGE);
    const last = faces[faces.length - 1];
    return sendJson(res, 200, { faces, nextCursor: faces.length === AUTO_PAGE ? `${last.matchScore}|${last.id}` : null });
  }
  if (path === '/me') return sendJson(res, 200, { email: EMAIL, admin: true });
  if (path === '/admin/requests') {
    const wanted = url.searchParams.get('status');
    const pendingCount = REQUESTS.filter((r) => r.status === 'pending').length;
    const requests = REQUESTS.filter((r) => !wanted || r.status === wanted).sort((a, b) => b.id - a.id);
    return sendJson(res, 200, { requests, pendingCount, queueFull: pendingCount >= 3 });
  }
  // A large album for the carousel, also for a small mock album: 1,200 photos in pages of 500.
  if (path === '/albums/carousel') {
    const from = Number(url.searchParams.get('after') ?? 0);
    const to = Math.min(1200, from + 500);
    const photos = Array.from({ length: to - from }, (_, i) => ({ id: `slide-${from + i}`, hash: `slide-${from + i}` }));
    return sendJson(res, 200, { total: 1200, photos, next: to < 1200 ? String(to) : null });
  }
  // `PIXDEX_MOCK_THUMBS=<folder of .jpg files>` gives the carousel pictures of a real size and format.
  const folder = process.env.PIXDEX_MOCK_THUMBS;
  const slide = folder ? /^\/thumbnails\/slide-(\d+)$/.exec(path) : null;
  if (slide) {
    const files = readdirSync(folder!).filter((f) => f.endsWith('.jpg')).sort();
    res.setHeader('Content-Type', 'image/jpeg');
    res.end(readFileSync(join(folder!, files[Number(slide[1]) % files.length])));
    return true;
  }
  if (path === '/people/galaxy') return sendJson(res, 200, galaxy());
  if (path === '/people/together')
    return sendJson(res, 200, together(url.searchParams.get('a') ?? '', url.searchParams.get('b') ?? ''));
  if (path === '/people/mosaic') {
    const ids = [...new Set(list(url.searchParams.get('ids')))];
    if (ids.length === 0 || ids.length > 4) return sendJson(res, 400, { error: 'ids must list 1 to 4 ids' });
    return sendJson(res, 200, { photos: mosaicPhotos(ids) });
  }
  const crop = /^\/faces\/([^/]+)\/crop$/.exec(path);
  if (crop) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'no-store');
    res.end(faceSvg(decodeURIComponent(crop[1])));
    return true;
  }
  const personFaces = /^\/people\/([^/]+)\/faces$/.exec(path);
  if (personFaces) {
    const personId = decodeURIComponent(personFaces[1]);
    return sendJson(res, 200, { faces: personFacesOf(personId, list(url.searchParams.get('photos'))) });
  }
  if (path === '/people') return sendJson(res, 200, { people: [...OWN, ...CROWD] });
  if (path === '/people/known') return sendJson(res, 200, { known: KNOWN });
  if (path === '/people/groups') {
    const groups = FACE_GROUPS.map((_, g) => ({ faces: FACES.filter((f) => !f.ignored && f.id.startsWith(`mock-face-${g}-`)) })).filter(
      (g) => g.faces.length > 0,
    );
    return sendJson(res, 200, { groups, scanned: groups.reduce((n, g) => n + g.faces.length, 0), nextCursor: null });
  }
  if (path === '/people/ignored') return sendJson(res, 200, { faces: FACES.filter((f) => f.ignored), nextCursor: null });
  if (path === '/albums' && !url.searchParams.has('limit')) return sendJson(res, 200, { albums: ALBUMS });
  if (path === '/albums') {
    const albums = ALBUMS.map((name, i) => {
      const cover = coverOf(name)!;
      const saved = FRAMINGS.get(name);
      return {
        name,
        photoCount: LIBRARY.filter((m) => m.photo.album === name).length,
        coverPhotoId: cover.id,
        coverThumbnailUrl: cover.thumbnailUrl ?? null,
        coverFraming:
          saved && cover.thumbnailUrl === `/thumbnails/${saved.hash}` ? { x: saved.x, y: saved.y, zoom: saved.zoom } : null,
        latestDate: cover.dateTime,
        // One shared-out album (avatar stack with +N) and one shared-with-you album, to show both states.
        ...(viewerOnly(name)
          ? { role: 'viewer' as const, ownerEmail: 'priya.nair@example.com' }
          : {
              role: 'owner' as const,
              sharedWith: i === 0 ? ['asha.rao@example.com', 'ravi.menon@example.com', 'meera.iyer@example.com', 'nikhil.s@example.com'] : [],
            }),
      };
    });
    // Same paging as the Worker: an optional `name`, then `limit` and `offset`.
    const named = url.searchParams.get('name');
    const matching = named ? albums.filter((a) => a.name === named) : albums;
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 12, 1), 48);
    const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0);
    // Like the Worker: Favourites is always answered by name. Once it has a photo it is item 0 of the list:
    // it takes one slot of page 1 and counts in `total`.
    const mine = favouritesEntry();
    if (named === FAVOURITES_ALBUM) return sendJson(res, 200, { albums: [mine], total: albums.length });
    const items = !named && mine.photoCount > 0 ? [mine, ...matching] : matching;
    return sendJson(res, 200, { albums: items.slice(offset, offset + limit), total: albums.length + (items.length - matching.length) });
  }
  if (path === '/albums/contents') {
    const asked = url.searchParams.get('name');
    const inAlbum = LIBRARY.filter((m) => (asked === FAVOURITES_ALBUM ? FAVORITES.has(m.photo.id) : m.photo.album === asked));
    const count = (has: (m: MockPhoto) => boolean) => inAlbum.filter(has).length;
    const face = (id: string, name: string | null, status: 'confirmed' | 'unassigned', has: (m: MockPhoto) => boolean) => {
      const m = inAlbum.find(has);
      if (!m) return null;
      return {
        id: `cover-${id}`,
        photoId: m.photo.id,
        thumbnailUrl: `/thumbnails/${m.photo.id}`,
        cropUrl: null,
        bbox: { x: 0.3, y: 0.2, w: 0.3, h: 0.3 },
        detScore: 0.99,
        personId: status === 'confirmed' ? id : null,
        personName: name,
        status,
        matchScore: null,
      };
    };
    const people = OWN.slice(0, 3)
      .map((p) => ({ id: p.id, name: p.name, canEdit: true, photoCount: count((m) => m.people.includes(p.id)), cover: face(p.id, p.name, 'confirmed', (m) => m.people.includes(p.id)) }))
      .filter((p) => p.photoCount > 0);
    const known = KNOWN.slice(0, 1)
      .map((k) => ({ id: k.id, name: k.name, photoCount: count((m) => m.known.includes(k.id)), cover: face(k.id, null, 'unassigned', (m) => m.known.includes(k.id)) }))
      .filter((k) => k.photoCount > 0);
    const species = SPECIES.flatMap((s) => {
      const first = inAlbum.find((m) => m.species.includes(s.scientific));
      if (!first) return [];
      return [{ ...s, photoCount: count((m) => m.species.includes(s.scientific)), coverPhotoId: first.photo.id, thumbnailUrl: `/thumbnails/${first.photo.id}` }];
    });
    const hasGps = inAlbum.some((m) => mapPointOf(m, LIBRARY.indexOf(m)) !== null);
    return sendJson(res, 200, { people, known, species, hasGps });
  }
  if (path === '/insights/on-this-day') return sendJson(res, 200, onThisDay(url.searchParams.get('date') ?? ''));
  const insight = /^\/insights\/([^/]+)$/.exec(path);
  if (insight) return sendJson(res, 200, { day: new Date().toISOString().slice(0, 10), facts: INSIGHTS[insight[1]] ?? [] });
  // One photo for the detail page: the library entry plus invented camera data, and three faces (auto, confirmed, unnamed).
  const photoRoute = /^\/photos\/([^/]+?)(\/faces)?$/.exec(path);
  if (photoRoute && method === 'GET') {
    const entry = LIBRARY.find((m) => m.photo.id === photoRoute[1]) ?? LIBRARY[0];
    if (photoRoute[2]) {
      const face = (n: number, over: Partial<SerializedFace>): SerializedFace => ({
        id: `detail-face-${n}`,
        photoId: entry.photo.id,
        thumbnailUrl: `/thumbnails/${entry.photo.id}`,
        cropUrl: null,
        bbox: { x: 0.1 + n * 0.28, y: 0.2, w: 0.2, h: 0.3 },
        detScore: 0.99,
        personId: null,
        personName: null,
        status: 'unassigned',
        matchScore: null,
        ignored: false,
        ...over,
      });
      return sendJson(res, 200, {
        faces: [
          face(0, { personId: 'own-asha', personName: 'Asha Rao', status: 'confirmed' }),
          face(1, { personId: 'own-ravi', personName: 'Ravi Menon', status: 'auto', matchScore: 0.8 }),
          face(2, {}),
        ],
      });
    }
    return sendJson(res, 200, {
      ...entry.photo,
      width: 4000,
      height: 3000,
      format: 'jpeg',
      fileSize: 9_703_582,
      cameraModel: 'NIKON Z 8',
      lensModel: 'VR 200-500mm f/5.6E',
      focalLength: 500,
      fNumber: 5.6,
      exposureTime: 1 / 250,
      iso: 2500,
      colors: ['orange'],
      patterns: ['stripes'],
      tags: ['big cat', 'wildlife'],
      subjects: ['tiger'],
      season: 'winter',
      environment: 'Dry deciduous forest with tall grass.',
      description: 'A tiger rests on a sunlit rock above the grass.',
      suggestedCaption: 'Stripes for days.',
      suggestedHashtags: ['tiger'],
      canEdit: true,
      userRating: 4,
      combinedScore: 7.8,
      favorite: false,
      palette: entry.palette,
    });
  }
  if (path === '/search') return sendJson(res, 200, search(url.searchParams));
  // One page of month groups from the dummy library, whatever the zoom, so the Timeline has something to lay out.
  if (path === '/map/points') return sendJson(res, 200, mapPoints(url.searchParams));
  if (path === '/map/photos') {
    const ids = list(url.searchParams.get('ids')).slice(0, 60);
    const photos = ids.flatMap((id) => LIBRARY.filter((m) => m.photo.id === id).map((m) => withFlag(m.photo)));
    return sendJson(res, 200, { photos });
  }
  if (path === '/timeline') return sendJson(res, 200, { groups: timelineMonths().slice(0, 6), nextCursor: null });
  if (path === '/timeline/buckets')
    return sendJson(res, 200, { buckets: timelineMonths().map((g) => ({ month: g.key, total: g.total })), undated: 0 });
  // The same SVG stands in for the original, so the album hero has an image every browser can decode.
  if (path.startsWith('/thumbnails/') || path.startsWith('/originals/')) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'no-store');
    res.end(thumbnailSvg(decodeURIComponent(path.split('/').pop() ?? '')));
    return true;
  }
  const photo = /^\/photos\/([^/]+)$/.exec(path);
  if (photo) {
    const found = LIBRARY.find((m) => m.photo.id === decodeURIComponent(photo[1]));
    if (found) return sendJson(res, 200, withFlag(found.photo));
  }
  const photoFaces = /^\/photos\/([^/]+)\/faces$/.exec(path);
  if (photoFaces) {
    // Every library photo shows the first two dummy faces, so the photo page controls can be tried.
    const own = FACES.filter((f) => f.photoId === decodeURIComponent(photoFaces[1]));
    return sendJson(res, 200, { faces: own.length ? own : FACES.slice(0, 2) });
  }
  // Anything else is a clear 404 from the mock, never a fall-through to the real proxy.
  return sendJson(res, 404, { error: `Not mocked: ${path}` });
}

/** Vite plugin: registers the mock directly in configureServer, so it runs before Vite's own `/api` proxy. */
export function mockApiPlugin(): Plugin {
  return {
    name: 'pixdex-mock-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!handleMock(req, res)) next();
      });
      server.config.logger.info('  PixdeX mock API enabled (PIXDEX_MOCK=1): /api/* answered with dummy data');
    },
  };
}
