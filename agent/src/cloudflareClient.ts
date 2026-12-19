import type { AgentConfig } from './config';
import type { CameraExif } from './exif';

import type { KnownPerson } from './known/gallery';

const CHECK_HASHES_BATCH_SIZE = 500;
const EMBEDDING_ID_BYTES = 36;
const EMBEDDING_BYTES = 2048;

export interface FacePayload {
  bbox: { x: number; y: number; w: number; h: number };
  detScore: number;
  embedding: string;
  /** A confident match against the local known-personalities gallery; omitted when there is none. */
  known?: { id: string; score: number };
}

export interface IngestPhotoPayload {
  id: string;
  /** The album owner (lowercase); the Worker stamps it on the album when it is the first photo and rejects a different owner. */
  ownerEmail: string;
  contentHash: string;
  source: 'local' | 'google_drive' | 'google_photos';
  path?: string;
  driveFileId?: string;
  filename: string;
  dateTime?: string;
  width?: number;
  height?: number;
  format?: string;
  fileSize?: number;
  subjects: string[];
  colors: string[];
  patterns: string[];
  tags: string[];
  season?: string;
  environment?: string;
  album?: string;
  description: string;
  suggestedCaption: string;
  suggestedHashtags: string[];
  modelProvider: string;
  modelName: string;
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  focalLength?: number;
  fNumber?: number;
  exposureTime?: number;
  iso?: number;
  latitude?: number;
  longitude?: number;
  hasWatermark?: boolean;
  /** 1-10 rating of how good the photo looks; omitted when the model gave none. */
  aestheticScore?: number;
  /** 3-4 word title; omitted when the model gave none. */
  shortCaption?: string;
  /** Dominant colors from the thumbnail (shared/colors.ts); absent keeps the stored ones. */
  palette?: { version: number; colors: { name: string; hex: string; share: number }[] };
  /** Species found by the species model; absent keeps what the photo already has. An empty list means scanned, nothing found. */
  species?: SpeciesEntry[];
  speciesModel?: string;
  /** "Town, CC", or '' when none is near; absent keeps the stored one while the GPS position is the same. */
  place?: string;
}

/** One animal found in a photo. box is [x0, y0, x1, y1] as fractions of the image. */
export interface SpeciesEntry {
  common: string;
  scientific: string;
  score: number;
  box?: [number, number, number, number];
}

/** A photo the Worker says still needs a species scan (local by path or Google Drive by file id). */
export interface PendingSpeciesPhoto {
  contentHash: string;
  source: 'local' | 'google_drive';
  path: string | null;
  driveFileId: string | null;
  album: string | null;
  filename: string;
  latitude: number | null;
  longitude: number | null;
  /** The vision model's subjects, for choosing what is worth scanning. */
  subjects: string[];
}

export class CloudflareClient {
  constructor(
    private config: AgentConfig,
    private fetchFn: typeof fetch = fetch
  ) {}

  private authHeaders(contentType: string): Record<string, string> {
    return {
      Authorization: `Bearer ${this.config.INGEST_TOKEN}`,
      'Content-Type': contentType,
    };
  }

  async checkHashes(hashes: string[]): Promise<Set<string>> {
    const known = new Set<string>();

    for (let i = 0; i < hashes.length; i += CHECK_HASHES_BATCH_SIZE) {
      const batch = hashes.slice(i, i + CHECK_HASHES_BATCH_SIZE);
      const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/check-hashes`, {
        method: 'POST',
        headers: this.authHeaders('application/json'),
        body: JSON.stringify({ hashes: batch }),
      });
      if (!response.ok) {
        throw new Error(`check-hashes failed: ${response.status}`);
      }
      const body = (await response.clone().json()) as { known: string[] };
      body.known.forEach((h) => known.add(h));
    }

    return known;
  }

  /** Hashes that are indexed but not yet face-scanned with this model. */
  async facesPending(hashes: string[], model: string): Promise<Set<string>> {
    const pending = new Set<string>();

    for (let i = 0; i < hashes.length; i += CHECK_HASHES_BATCH_SIZE) {
      const batch = hashes.slice(i, i + CHECK_HASHES_BATCH_SIZE);
      const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/faces/pending`, {
        method: 'POST',
        headers: this.authHeaders('application/json'),
        body: JSON.stringify({ hashes: batch, model }),
      });
      if (!response.ok) {
        throw new Error(`ingest/faces/pending failed: ${response.status}`);
      }
      const body = (await response.clone().json()) as { pending: string[] };
      body.pending.forEach((h) => pending.add(h));
    }

    return pending;
  }

  /** One page of indexed local photos not yet face-scanned with this model (content hash and source path). */
  async facesUnscanned(
    model: string,
    opts: { cursor?: number; pathPrefix?: string; limit?: number; missingCrops?: boolean } = {}
  ): Promise<{ items: { contentHash: string; path: string }[]; nextCursor: number | null }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/faces/unscanned`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ model, ...opts }),
    });
    if (!response.ok) {
      throw new Error(`ingest/faces/unscanned failed: ${response.status}`);
    }
    return (await response.json()) as { items: { contentHash: string; path: string }[]; nextCursor: number | null };
  }

  /** One page (at most 100) of indexed photos, local or Google Drive, not yet species-scanned with this model. */
  /** Photos with a GPS position and no place yet, paged by cursor. */
  async placesPending(
    cursor: number,
    limit: number
  ): Promise<{ items: { contentHash: string; latitude: number; longitude: number }[]; nextCursor: number | null }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/places/pending`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ cursor, limit }),
    });
    if (!response.ok) {
      throw new Error(`ingest/places/pending failed: ${response.status}`);
    }
    return (await response.json()) as { items: { contentHash: string; latitude: number; longitude: number }[]; nextCursor: number | null };
  }

  /** Sets the place of up to 100 indexed photos. */
  async ingestPlaces(photos: { contentHash: string; place: string }[]): Promise<{ updated: number; unknown: number }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/places`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ photos }),
    });
    if (!response.ok) {
      throw new Error(`ingest/places failed: ${response.status}`);
    }
    return (await response.json()) as { updated: number; unknown: number };
  }

  async speciesPending(
    model: string,
    opts: { cursor?: number; album?: string; limit?: number } = {}
  ): Promise<{ items: PendingSpeciesPhoto[]; nextCursor: number | null }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/species/pending`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ model, limit: 100, ...opts }),
    });
    if (!response.ok) {
      throw new Error(`ingest/species/pending failed: ${response.status}`);
    }
    return (await response.json()) as { items: PendingSpeciesPhoto[]; nextCursor: number | null };
  }

  /** One page (at most 100) of indexed photos whose colors are missing or from another method version. */
  async colorsPending(
    version: number,
    opts: { cursor?: number; album?: string } = {}
  ): Promise<{ items: { contentHash: string; album: string | null; filename: string }[]; nextCursor: number | null }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/colors/pending`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ version, limit: 100, ...opts }),
    });
    if (!response.ok) {
      throw new Error(`ingest/colors/pending failed: ${response.status}`);
    }
    return (await response.json()) as { items: { contentHash: string; album: string | null; filename: string }[]; nextCursor: number | null };
  }

  /** Per album: photo count and how many still need colors with this method version. */
  async colorsSummary(version: number): Promise<{ album: string | null; total: number; pending: number }[]> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/colors/summary`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ version }),
    });
    if (!response.ok) {
      throw new Error(`ingest/colors/summary failed: ${response.status}`);
    }
    return ((await response.json()) as { albums: { album: string | null; total: number; pending: number }[] }).albums;
  }

  /** Sets the colors of up to 100 photos by content hash (an empty list marks a photo done, no color reached 10%). */
  async ingestColors(
    version: number,
    photos: { contentHash: string; colors: { name: string; hex: string; share: number }[] }[]
  ): Promise<{ updated: number; unknown: number }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/colors`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ version, photos }),
    });
    if (!response.ok) {
      throw new Error(`ingest/colors failed: ${response.status}`);
    }
    return (await response.json()) as { updated: number; unknown: number };
  }

  /** The stored thumbnail of a photo, or null when there is none (404). */
  async downloadThumbnail(contentHash: string): Promise<Buffer | null> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/thumbnail/${encodeURIComponent(contentHash)}`, {
      headers: { Authorization: `Bearer ${this.config.INGEST_TOKEN}` },
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`ingest/thumbnail failed: ${response.status}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  /** Per album: photo count and how many still need a species scan with this model. */
  async speciesSummary(model: string): Promise<{ album: string | null; total: number; pending: number }[]> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/species/summary`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ model }),
    });
    if (!response.ok) {
      throw new Error(`ingest/species/summary failed: ${response.status}`);
    }
    return ((await response.json()) as { albums: { album: string | null; total: number; pending: number }[] }).albums;
  }

  /** Sets the species of up to 100 photos by content hash (an empty list marks a photo scanned with nothing found). */
  async ingestSpecies(model: string, photos: { contentHash: string; species: SpeciesEntry[] }[]): Promise<{ updated: number; unknown: number }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/species`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ model, photos }),
    });
    if (!response.ok) {
      throw new Error(`ingest/species failed: ${response.status}`);
    }
    return (await response.json()) as { updated: number; unknown: number };
  }

  /**
   * Replaces a photo's detected faces (an empty list marks it scanned). Returns the id each posted
   * face was stored under (a kept confirmed face keeps its own id), or null if the hash is unknown.
   */
  async ingestFaces(contentHash: string, model: string, faces: FacePayload[]): Promise<{ faceIds: string[] } | null> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/faces`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ contentHash, model, faces }),
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`ingest/faces failed: ${response.status}`);
    }
    const body = (await response.json()) as { faceIds?: string[] };
    return { faceIds: body.faceIds ?? [] };
  }

  /** Uploads the sharp crop (JPEG bytes) of one stored face. */
  async putFaceCrop(faceId: string, jpeg: Buffer): Promise<void> {
    const response = await this.fetchFn(
      `${this.config.CLOUDFLARE_API_BASE_URL}/ingest/faces/${encodeURIComponent(faceId)}/crop`,
      { method: 'PUT', headers: this.authHeaders('image/jpeg'), body: jpeg }
    );
    if (!response.ok) {
      throw new Error(`ingest/faces/crop failed: ${response.status}`);
    }
  }

  /** Upserts the known-people list (at most 500 per call on the Worker); returns the count upserted. */
  async upsertKnownPeople(people: KnownPerson[]): Promise<number> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/known-people`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ people }),
    });
    if (!response.ok) {
      throw new Error(`ingest/known-people failed: ${response.status}`);
    }
    return ((await response.json()) as { upserted: number }).upserted;
  }

  /** Backs up the known gallery file's bytes as one R2 object (the Worker never parses it). */
  async putKnownGallery(bytes: Buffer | Uint8Array): Promise<void> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/known-gallery`, {
      method: 'PUT',
      headers: this.authHeaders('application/json'),
      body: bytes,
    });
    if (!response.ok) {
      throw new Error(`ingest/known-gallery put failed: ${response.status}`);
    }
  }

  /** Whether the R2 backup exists and its size (one R2 head on the Worker, no body). */
  async knownGalleryStatus(): Promise<{ exists: boolean; size: number | null }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/known-gallery/status`, {
      headers: { Authorization: `Bearer ${this.config.INGEST_TOKEN}` },
    });
    if (!response.ok) {
      throw new Error(`ingest/known-gallery status failed: ${response.status}`);
    }
    return (await response.json()) as { exists: boolean; size: number | null };
  }

  /** The backed-up known gallery bytes, or undefined when none is stored (404). */
  async getKnownGallery(): Promise<Buffer | undefined> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/known-gallery`, {
      headers: { Authorization: `Bearer ${this.config.INGEST_TOKEN}` },
    });
    if (response.status === 404) return undefined;
    if (!response.ok) {
      throw new Error(`ingest/known-gallery get failed: ${response.status}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  /**
   * One page of stored face embeddings (binary: per face 36 ASCII id bytes then 2048 float32 bytes).
   * Follow nextCursor (the X-Next-Cursor header), never the body length: an empty page can carry a cursor.
   */
  async faceEmbeddingsPage(
    model: string,
    opts: { cursor?: number; rescore?: boolean; limit?: number } = {}
  ): Promise<{ faces: { id: string; embedding: Float32Array }[]; nextCursor?: number }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/faces/embeddings`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ model, ...opts }),
    });
    if (!response.ok) {
      throw new Error(`ingest/faces/embeddings failed: ${response.status}`);
    }
    const header = response.headers.get('X-Next-Cursor');
    const nextCursor = header === null ? undefined : Number(header);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const record = EMBEDDING_ID_BYTES + EMBEDDING_BYTES;
    if (bytes.byteLength % record !== 0) {
      throw new Error(`ingest/faces/embeddings returned ${bytes.byteLength} bytes, not a multiple of ${record}`);
    }
    const decoder = new TextDecoder('ascii');
    const faces: { id: string; embedding: Float32Array }[] = [];
    for (let off = 0; off < bytes.byteLength; off += record) {
      const id = decoder.decode(bytes.subarray(off, off + EMBEDDING_ID_BYTES));
      // Copy: the slice offset is not 4-byte aligned for a Float32Array view.
      const embedding = new Float32Array(bytes.slice(off + EMBEDDING_ID_BYTES, off + record).buffer);
      faces.push({ id, embedding });
    }
    return { faces, nextCursor };
  }

  /** Sets (or clears, with knownId null) known matches on up to 200 faces; returns the rows updated. */
  async setFaceKnown(matches: { faceId: string; knownId: string | null; score?: number }[]): Promise<number> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/faces/known`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ matches }),
    });
    if (!response.ok) {
      throw new Error(`ingest/faces/known failed: ${response.status}`);
    }
    return ((await response.json()) as { updated: number }).updated;
  }

  async ingestPhoto(payload: IngestPhotoPayload): Promise<void> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/photo`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(`ingest/photo failed: ${response.status}`);
    }
  }

  /** Sets camera/EXIF columns on an already-indexed photo; false if the hash is unknown. */
  async updateExif(contentHash: string, camera: CameraExif): Promise<boolean> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/exif`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ contentHash, ...camera }),
    });
    if (response.status === 404) return false;
    if (!response.ok) {
      throw new Error(`ingest/exif failed: ${response.status}`);
    }
    return true;
  }

  /** Re-points indexed local photos from folder `from` to `to`; with `dryRun` it only counts them. */
  async relocatePhotos(from: string, to: string, dryRun = false): Promise<{ matched: number; updated: number }> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/relocate`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ from, to, dryRun }),
    });
    if (!response.ok) {
      throw new Error(`ingest/relocate failed: ${response.status}`);
    }
    return (await response.json()) as { matched: number; updated: number };
  }

  /**
   * Switches indexed local photos to Google Drive, matched by content hash. With `dryRun` it only counts them.
   * Send at most 100 items per call (the Worker limit).
   */
  async relinkPhotos(
    items: { hash: string; driveFileId: string }[],
    dryRun = false
  ): Promise<{ matched: number; updated: number; alreadyDrive: number }> {
    if (items.length === 0) return { matched: 0, updated: 0, alreadyDrive: 0 };
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/relink`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ items, dryRun }),
    });
    if (!response.ok) {
      throw new Error(`ingest/relink failed: ${response.status}`);
    }
    return (await response.json()) as { matched: number; updated: number; alreadyDrive: number };
  }

  /** Sets the aesthetic score and/or short caption on an already-indexed photo; false if the hash is unknown. */
  async updateRating(contentHash: string, rating: { score?: number; shortCaption?: string }): Promise<boolean> {
    const response = await this.fetchFn(`${this.config.CLOUDFLARE_API_BASE_URL}/ingest/rating`, {
      method: 'POST',
      headers: this.authHeaders('application/json'),
      body: JSON.stringify({ contentHash, ...rating }),
    });
    if (response.status === 404) return false;
    if (!response.ok) {
      throw new Error(`ingest/rating failed: ${response.status}`);
    }
    return true;
  }

  async uploadThumbnail(contentHash: string, bytes: Buffer): Promise<void> {
    const response = await this.fetchFn(
      `${this.config.CLOUDFLARE_API_BASE_URL}/ingest/thumbnail/${contentHash}`,
      {
        method: 'PUT',
        headers: this.authHeaders('image/jpeg'),
        body: bytes,
      }
    );
    if (!response.ok) {
      throw new Error(`ingest/thumbnail failed: ${response.status}`);
    }
  }
}
