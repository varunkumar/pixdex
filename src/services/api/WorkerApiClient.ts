import type {
  AlbumContents,
  AlbumsPageResponse,
  AlbumsResponse,
  DailyPickResponse,
  FaceGroupsResponse,
  InsightsResponse,
  InsightTopic,
  OnThisDayResponse,
  KnownPersonSummary,
  AccessRequest,
  AccessRequestsResponse,
  MeResponse,
  MatchResponse,
  PersonSummary,
  PhotoReviewPatch,
  SearchResponse,
  SerializedFace,
  MapPointsResponse,
  SerializedPhoto,
  TimelineBucketsResponse,
  TimelineResponse,
  TimelineZoom,
  MosaicPhoto,
  CarouselPage,
  GalaxyData,
  TogetherData,
  AlbumPlace,
  SpeciesSummary,
  SpeciesDetail,
  SpeciesChoice,
  HoneycombRound,
} from '../../types/api';
import type { Journey, JourneyAlbumPhotos, JourneyBody, JourneySummary } from '../../journey/types';
import type { Framing } from '../framing';

export type PhotoSort = 'date' | 'name' | 'rating';
export type AlbumSort = 'date' | 'name' | 'count' | 'rating';

export interface SearchParams {
  q?: string;
  album?: string;
  people?: string[];
  /** Known personality ids (AND with people, combined cap 5). */
  known?: string[];
  /** Scientific names: photos with all of them, in any album you can see. */
  species?: string | string[];
  /** Dominant color slugs, at most 3 (AND). Without `q` and `sort`, the most of the first color comes first. */
  colors?: string[];
  sort?: PhotoSort;
  limit?: number;
  offset?: number;
  /** Inclusive `YYYY-MM-DD` bounds on the photo date. */
  from?: string;
  to?: string;
  /** `MM-DD`: photos taken on that day of any year. */
  onThisDay?: string;
}

// The Worker takes at most this many face ids per ignore or restore.
const FACE_BATCH = 200;

// Safety valve for matchPersonAll: 150 pages of 100 faces.
const MATCH_ALL_MAX_PAGES = 150;

const RELOAD_KEY = 'pixdex:session-reload-at';
const RELOAD_COOLDOWN_MS = 30_000;

// Reload at most once per cooldown so a genuinely dead session cannot loop.
function reloadOncePerWindow(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_COOLDOWN_MS) return false;
    window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/** A write that did not happen; `status` is the Worker's answer, absent when none arrived. */
export class SaveError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export type SpeciesName = { scientific: string; common: string; photoCount: number };

export class WorkerApiClient {
  constructor(
    private baseUrl: string,
    // Wrapped so fetch is called unbound: invoking window.fetch as a method of
    // this class throws "Illegal invocation" in browsers.
    private fetchFn: typeof fetch = (...args) => fetch(...args),
    // Called when Access wants the browser to re-authenticate. Returns whether it
    // started a reload. A full navigation can follow Access's cross-origin hops
    // (usually silently, with no sign-in prompt) where fetch cannot.
    private reloadForSession: () => boolean = reloadOncePerWindow
  ) {}

  private async getJson<T>(path: string): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let response: Response;
    try {
      // Look at redirects before following them: Cloudflare Access answers an expired
      // sign-in with a cross-origin redirect, which fetch can only report as the
      // unhelpful "Failed to fetch".
      response = await this.fetchFn(url, { redirect: 'manual' });
    } catch (err) {
      throw new Error(`Request to ${path} failed: ${err instanceof Error ? err.message : 'network error'}`, { cause: err });
    }
    if (response.type === 'opaqueredirect') {
      // Access also redirects live sessions in-origin to refresh them. Follow it: only a
      // redirect that cannot be followed (the cross-origin login page) is an expired session.
      try {
        response = await this.fetchFn(url);
      } catch {
        this.reloadForSession();
        throw new Error('Your session has expired. Reload the page to sign in again.');
      }
    }
    if (!response.ok) {
      throw Object.assign(new Error(`Request to ${path} failed: ${response.status}`), { status: response.status });
    }
    return (await response.json()) as T;
  }

  async search(params: SearchParams): Promise<SerializedPhoto[]> {
    return (await this.searchPage(params)).results;
  }

  async searchPage(params: SearchParams): Promise<SearchResponse> {
    const query = new URLSearchParams();
    if (params.q) query.set('q', params.q);
    if (params.album) query.set('album', params.album);
    if (params.people?.length) query.set('people', params.people.join(','));
    if (params.known?.length) query.set('known', params.known.join(','));
    if (params.species?.length) query.set('species', [params.species].flat().join(','));
    if (params.colors?.length) query.set('colors', params.colors.join(','));
    if (params.sort) query.set('sort', params.sort);
    if (params.limit != null) query.set('limit', String(params.limit));
    if (params.offset != null) query.set('offset', String(params.offset));
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.onThisDay) query.set('onThisDay', params.onThisDay);

    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.getJson<SearchResponse>(`/search${suffix}`);
  }

  async getTimeline(p: {
    zoom: TimelineZoom;
    album?: string;
    people?: string[];
    known?: string[];
    from?: string;
    to?: string;
    cursor?: string;
    groups?: number;
  }): Promise<TimelineResponse> {
    const query = new URLSearchParams({ zoom: p.zoom });
    if (p.album) query.set('album', p.album);
    if (p.people?.length) query.set('people', p.people.join(','));
    if (p.known?.length) query.set('known', p.known.join(','));
    if (p.from) query.set('from', p.from);
    if (p.to) query.set('to', p.to);
    if (p.cursor) query.set('cursor', p.cursor);
    if (p.groups != null) query.set('groups', String(p.groups));
    return this.getJson<TimelineResponse>(`/timeline?${query.toString()}`);
  }

  async getTimelineBuckets(
    p: { album?: string; people?: string[]; known?: string[] } = {}
  ): Promise<TimelineBucketsResponse> {
    const query = new URLSearchParams();
    if (p.album) query.set('album', p.album);
    if (p.people?.length) query.set('people', p.people.join(','));
    if (p.known?.length) query.set('known', p.known.join(','));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.getJson<TimelineBucketsResponse>(`/timeline/buckets${suffix}`);
  }

  /** The species of the visible photos: one page, with the total for the paging bar. */
  async listSpecies(p: { sort: 'name' | 'count'; q: string; limit: number; offset: number }): Promise<{ species: SpeciesSummary[]; total: number }> {
    const params = new URLSearchParams({ sort: p.sort, q: p.q, limit: String(p.limit), offset: String(p.offset) });
    return this.getJson(`/species?${params}`);
  }

  /** The names of all visible species, for the search box. */
  async listSpeciesNames(): Promise<SpeciesName[]> {
    return (await this.getJson<{ species: SpeciesName[] }>('/species?all=1')).species;
  }

  /** One species by scientific name. Rejects with 404 when the viewer sees no photo of it. */
  async getSpecies(scientific: string): Promise<SpeciesDetail> {
    return this.getJson<SpeciesDetail>(`/species/${encodeURIComponent(scientific)}`);
  }

  /** The viewer's own cover for a species. */
  async setSpeciesCover(scientific: string, photoId: string): Promise<void> {
    await this.sendJson('PUT', `/species/${encodeURIComponent(scientific)}/cover`, { photoId });
  }

  /** The viewer's own cover for a species and where it sits in its square frame. */
  async setSpeciesCoverFraming(scientific: string, photoId: string, framing: Framing): Promise<void> {
    await this.sendJson('PUT', `/species/${encodeURIComponent(scientific)}/cover/framing`, { photoId, ...framing });
  }

  /** Sets the species of photos (album owner only): one or a list. null or [] is "Not an animal".
   * With `replace` (a scientific name), only that species changes and the photos keep their others. Returns how many changed. */
  async setPhotoSpecies(photoIds: string[], species: SpeciesChoice | SpeciesChoice[] | null, replace?: string): Promise<number> {
    const response = await this.sendJson('PUT', '/photos/species', { photoIds, species, replace });
    return ((await response.json()) as { updated: number }).updated;
  }

  /** Clears the override of photos, so the model species show again. Returns how many changed. */
  async resetPhotoSpecies(photoIds: string[]): Promise<number> {
    const response = await this.sendJson('DELETE', '/photos/species', { photoIds });
    return ((await response.json()) as { updated: number }).updated;
  }

  /** Removes a species from all photos in albums the viewer owns, 200 photos for each call. Returns how many changed. */
  async removeSpecies(scientific: string): Promise<number> {
    let total = 0;
    for (;;) {
      const response = await this.sendJson('DELETE', `/species/${encodeURIComponent(scientific)}`, {});
      const body = (await response.json()) as { updated: number; remaining: boolean };
      total += body.updated;
      if (!body.remaining || body.updated === 0) return total;
    }
  }

  /** Species names for the picker. */
  async suggestSpecies(q: string): Promise<SpeciesChoice[]> {
    return (await this.getJson<{ species: SpeciesChoice[] }>(`/species/suggest?q=${encodeURIComponent(q)}`)).species;
  }

  /** Up to 10 random Honeycomb rounds. With a species the player guesses the album of its photos. */
  async honeycombRounds(species?: string): Promise<HoneycombRound[]> {
    const suffix = species === undefined ? '' : `?species=${encodeURIComponent(species)}`;
    return (await this.getJson<{ rounds: HoneycombRound[] }>(`/species/honeycomb${suffix}`)).rounds;
  }

  /** The people, known personalities and species in one album (tiles for the album tabs). */
  async getAlbumContents(album: string): Promise<AlbumContents> {
    return this.getJson<AlbumContents>(`/albums/contents?name=${encodeURIComponent(album)}`);
  }

  /** Album names only, for dropdowns. */
  async getAlbums(): Promise<string[]> {
    const { albums } = await this.getJson<AlbumsResponse>('/albums?names=1');
    return albums;
  }

  async getAlbumsPage(
    params: { limit?: number; offset?: number; sort?: AlbumSort; name?: string } = {}
  ): Promise<AlbumsPageResponse> {
    // A limit is always sent: the worker returns the rich shape only when asked for a page.
    const query = new URLSearchParams({ limit: String(params.limit ?? 12) });
    if (params.offset != null) query.set('offset', String(params.offset));
    if (params.sort) query.set('sort', params.sort);
    if (params.name) query.set('name', params.name);
    return this.getJson<AlbumsPageResponse>(`/albums?${query.toString()}`);
  }

  async getMe(): Promise<MeResponse> {
    return this.getJson<MeResponse>('/me');
  }

  async listAccessRequests(status?: AccessRequest['status']): Promise<AccessRequestsResponse> {
    const suffix = status ? `?status=${status}` : '';
    return this.getJson<AccessRequestsResponse>(`/admin/requests${suffix}`);
  }

  /** Sends a JSON body {} so the Pages Function accepts the POST (it requires the JSON content type). */
  async decideAccessRequest(id: number, action: 'approve' | 'deny' | 'revoke'): Promise<AccessRequest> {
    const response = await this.sendJson('POST', `/admin/requests/${id}/${action}`, {});
    return ((await response.json()) as { request: AccessRequest }).request;
  }

  /** Replaces the album's share list; returns the normalized emails the Worker stored. */
  async setAlbumShares(album: string, emails: string[]): Promise<string[]> {
    const response = await this.sendJson('PUT', '/albums/shares', { album, emails });
    return ((await response.json()) as { album: string; emails: string[] }).emails;
  }

  async setAlbumCover(album: string, photoId: string): Promise<void> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/albums/cover`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ album, photoId }),
      });
    } catch (err) {
      throw new Error(`Could not set cover: ${err instanceof Error ? err.message : 'network error'}`, { cause: err });
    }
    if (!response.ok) throw new Error(`Could not set cover: ${response.status}`);
  }

  /** Saves where the album's cover sits in the banner; refused (409) once the cover is another photo. */
  async setAlbumFraming(album: string, contentHash: string, framing: Framing): Promise<void> {
    await this.sendJson('PUT', '/albums/framing', { album, contentHash, ...framing });
  }

  /** Saves the place of an album with no GPS (owner only). Null clears it. */
  async setAlbumPlace(album: string, place: AlbumPlace | null): Promise<void> {
    await this.sendJson('PUT', '/albums/place', { album, place });
  }

  /** The caller's own journeys, newest first (at most 50). */
  async listJourneys(): Promise<JourneySummary[]> {
    return (await this.getJson<{ journeys: JourneySummary[] }>('/journeys')).journeys;
  }

  async getJourney(id: string): Promise<Journey> {
    return this.getJson<Journey>(`/journeys/${encodeURIComponent(id)}`);
  }

  /** Returns the id of the new journey. */
  async createJourney(body: JourneyBody): Promise<string> {
    const response = await this.sendJson('POST', '/journeys', body);
    return ((await response.json()) as { id: string }).id;
  }

  async saveJourney(id: string, body: JourneyBody): Promise<void> {
    await this.sendJson('PUT', `/journeys/${encodeURIComponent(id)}`, body);
  }

  async deleteJourney(id: string): Promise<void> {
    await this.sendJson('DELETE', `/journeys/${encodeURIComponent(id)}`);
  }

  /** Date, place, GPS photos and best photos of each album. One `albums` param each: a name can hold a comma. */
  async getJourneyPhotos(albums: string[]): Promise<JourneyAlbumPhotos[]> {
    const query = albums.map((a) => `albums=${encodeURIComponent(a)}`).join('&');
    return (await this.getJson<{ albums: JourneyAlbumPhotos[] }>(`/journeys/photos?${query}`)).albums;
  }

  /** [id, lat, lon] of each GPS photo the viewer can see, best score first. */
  async getMapPoints(p: { album?: string; people?: string[]; known?: string[] }): Promise<MapPointsResponse> {
    const query = new URLSearchParams();
    if (p.album) query.set('album', p.album);
    if (p.people?.length) query.set('people', p.people.join(','));
    if (p.known?.length) query.set('known', p.known.join(','));
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.getJson<MapPointsResponse>(`/map/points${suffix}`);
  }

  /** The photos of one map grid page, in the order of the ids. Photo ids hold no comma. */
  async getMapPhotos(ids: string[]): Promise<SerializedPhoto[]> {
    const query = new URLSearchParams({ ids: ids.join(',') });
    return (await this.getJson<{ photos: SerializedPhoto[] }>(`/map/photos?${query.toString()}`)).photos;
  }

  /** Adds or removes the caller's own favourite. Idempotent. A refusal rejects with the status (409 at the cap). */
  async setFavorite(photoId: string, on: boolean): Promise<void> {
    await this.sendJson(on ? 'PUT' : 'DELETE', `/favorites/${encodeURIComponent(photoId)}`);
  }

  private async sendJson(method: string, path: string, body?: unknown): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new SaveError(`Could not save: ${err instanceof Error ? err.message : 'network error'}`);
    }
    if (!response.ok) throw new SaveError(`Could not save: ${response.status}`, response.status);
    return response;
  }

  async updatePhoto(id: string, patch: PhotoReviewPatch): Promise<SerializedPhoto> {
    const response = await this.sendJson('PATCH', `/photos/${encodeURIComponent(id)}`, patch);
    return (await response.json()) as SerializedPhoto;
  }

  async getPeople(): Promise<PersonSummary[]> {
    return (await this.getJson<{ people: PersonSummary[] }>('/people')).people;
  }

  async getKnownPeople(): Promise<KnownPersonSummary[]> {
    return (await this.getJson<{ known: KnownPersonSummary[] }>('/people/known')).known;
  }

  async getFaceGroups(cursor?: string): Promise<FaceGroupsResponse> {
    const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return this.getJson(`/people/groups${suffix}`);
  }

  async getPhotoFaces(photoId: string): Promise<SerializedFace[]> {
    return (await this.getJson<{ faces: SerializedFace[] }>(`/photos/${encodeURIComponent(photoId)}/faces`)).faces;
  }

  /** One person's confirmed and auto faces on a page of photos (at most 48), in one request. */
  async getPersonFaces(personId: string, photoIds: string[]): Promise<SerializedFace[]> {
    const path = `/people/${encodeURIComponent(personId)}/faces?photos=${photoIds.map(encodeURIComponent).join(',')}`;
    return (await this.getJson<{ faces: SerializedFace[] }>(path)).faces;
  }

  /** Photos of 1 to 4 people for the mosaic tiles. The server limits how often one viewer can ask. */
  async getMosaicPhotos(personIds: string[]): Promise<MosaicPhoto[]> {
    const path = `/people/mosaic?ids=${personIds.map(encodeURIComponent).join(',')}`;
    return (await this.getJson<{ photos: MosaicPhoto[] }>(path)).photos;
  }

  /** One page of an album for the carousel. `after` is the `next` of the page before. */
  async getCarouselPage(album: string, after?: string): Promise<CarouselPage> {
    const from = after ? `&after=${encodeURIComponent(after)}` : '';
    return this.getJson<CarouselPage>(`/albums/carousel?name=${encodeURIComponent(album)}${from}`);
  }

  /** People and links of the galaxy. The server limits how often it calculates them. */
  async getGalaxy(): Promise<GalaxyData> {
    return this.getJson<GalaxyData>('/people/galaxy');
  }

  /** Photos of two people for a link of the galaxy. The faces of `a` drive the query, so give the smaller person. */
  async getTogether(a: string, b: string): Promise<TogetherData> {
    return this.getJson<TogetherData>(`/people/together?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`);
  }

  async createPerson(name: string, faceIds?: string[]): Promise<{ id: string; name: string }> {
    const response = await this.sendJson('POST', '/people', { name, faceIds });
    return (await response.json()) as { id: string; name: string };
  }

  async renamePerson(id: string, name: string): Promise<void> {
    await this.sendJson('PATCH', `/people/${encodeURIComponent(id)}`, { name });
  }

  /** Sets the caller's own private name for a person they can see but do not own. */
  async setPersonLabel(id: string, name: string): Promise<void> {
    await this.sendJson('PUT', `/people/${encodeURIComponent(id)}/label`, { name });
  }

  /** Clears the caller's private name for a person. */
  async clearPersonLabel(id: string): Promise<void> {
    await this.sendJson('DELETE', `/people/${encodeURIComponent(id)}/label`);
  }

  async deletePerson(id: string): Promise<void> {
    await this.sendJson('DELETE', `/people/${encodeURIComponent(id)}`);
  }

  async assignFaces(personId: string, faceIds: string[]): Promise<void> {
    await this.sendJson('POST', `/people/${encodeURIComponent(personId)}/faces`, { faceIds });
  }

  /** Makes one of the person's own faces their cover (avatar). */
  async setPersonCover(personId: string, faceId: string): Promise<void> {
    await this.sendJson('POST', `/people/${encodeURIComponent(personId)}/cover`, { faceId });
  }

  async assignFace(faceId: string, personId: string): Promise<SerializedFace> {
    const response = await this.sendJson('POST', `/faces/${encodeURIComponent(faceId)}/assign`, { personId });
    return (await response.json()) as SerializedFace;
  }

  async rejectFace(faceId: string, personId: string): Promise<SerializedFace> {
    const response = await this.sendJson('POST', `/faces/${encodeURIComponent(faceId)}/reject`, { personId });
    return (await response.json()) as SerializedFace;
  }

  async unassignFace(faceId: string): Promise<SerializedFace> {
    const response = await this.sendJson('POST', `/faces/${encodeURIComponent(faceId)}/unassign`);
    return (await response.json()) as SerializedFace;
  }

  async ignoreFaces(faceIds: string[]): Promise<void> {
    await this.postFaceBatches('/faces/ignore', faceIds);
  }

  async restoreFaces(faceIds: string[]): Promise<void> {
    await this.postFaceBatches('/faces/restore', faceIds);
  }

  private async postFaceBatches(path: string, faceIds: string[]): Promise<void> {
    for (let i = 0; i < faceIds.length; i += FACE_BATCH) {
      await this.sendJson('POST', path, { faceIds: faceIds.slice(i, i + FACE_BATCH) });
    }
  }

  /** Ignored faces in the caller's own albums, newest first, a cursor page at a time. */
  async getIgnoredFaces(cursor?: string): Promise<{ faces: SerializedFace[]; nextCursor: string | null }> {
    const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return this.getJson(`/people/ignored${suffix}`);
  }

  /** The caller's people with auto matches waiting for review, most first. */
  async getReviewQueue(): Promise<{ id: string; count: number }[]> {
    return (await this.getJson<{ people: { id: string; count: number }[] }>('/people/review-queue')).people;
  }

  /** A person's auto-matched faces in the caller's albums, weakest match first, a cursor page at a time. */
  async getAutoFaces(personId: string, cursor?: string): Promise<{ faces: SerializedFace[]; nextCursor: string | null }> {
    const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    return this.getJson(`/people/${encodeURIComponent(personId)}/auto-faces${suffix}`);
  }

  /** Confirms and rejects reviewed auto matches; returns the ids actually changed (a changed face is skipped). */
  async reviewAutoFaces(
    personId: string,
    review: { confirm: string[]; reject: string[] }
  ): Promise<{ confirmed: string[]; rejected: string[] }> {
    const response = await this.sendJson('POST', `/people/${encodeURIComponent(personId)}/auto-faces/review`, review);
    return (await response.json()) as { confirmed: string[]; rejected: string[] };
  }

  async matchPerson(personId: string, opts: { apply?: boolean; cursor?: string; from?: string[] } = {}): Promise<MatchResponse> {
    const response = await this.sendJson('POST', `/people/${encodeURIComponent(personId)}/match`, opts);
    return (await response.json()) as MatchResponse;
  }

  /**
   * Applies auto matches page by page until the worker reports no more pages. Without `from` every candidate is
   * checked; with it, only unnamed faces and the auto matches of those people.
   */
  async matchPersonAll(
    personId: string,
    onPage?: (scanned: number, matched: number) => void,
    from?: string[]
  ): Promise<{ matched: number; truncated: boolean }> {
    let cursor: string | undefined;
    let scanned = 0;
    let matched = 0;
    let truncated = false;
    for (let page = 0; page < MATCH_ALL_MAX_PAGES; page++) {
      const res = await this.matchPerson(personId, { apply: true, ...(from && { from }), ...(cursor && { cursor }) });
      scanned += res.scanned;
      matched += res.auto.length;
      onPage?.(scanned, matched);
      if (!res.nextCursor) break;
      cursor = res.nextCursor;
      if (page === MATCH_ALL_MAX_PAGES - 1) truncated = true;
    }
    return { matched, truncated };
  }

  async getPhoto(id: string): Promise<SerializedPhoto> {
    return this.getJson<SerializedPhoto>(`/photos/${id}`);
  }

  async getDailyPick(): Promise<DailyPickResponse> {
    return this.getJson<DailyPickResponse>('/daily-pick');
  }

  getInsights(topic: InsightTopic): Promise<InsightsResponse> {
    return this.getJson<InsightsResponse>(`/insights/${topic}`);
  }

  /** `date` is the browser's local day, YYYY-MM-DD. */
  getOnThisDay(date: string): Promise<OnThisDayResponse> {
    return this.getJson<OnThisDayResponse>(`/insights/on-this-day?date=${date}`);
  }

  /** Forgets the viewer's cached facts. `removed` is 0 when all of them are only a few minutes old. */
  async refreshInsights(): Promise<{ removed: number }> {
    const response = await this.sendJson('POST', '/insights/refresh', {});
    return (await response.json()) as { removed: number };
  }

  thumbnailUrl(photo: Pick<SerializedPhoto, 'thumbnailUrl'>): string {
    if (!photo.thumbnailUrl) return '';
    // Same-origin proxy URL: the Pages Function adds the read token server-side.
    return `${this.baseUrl}${photo.thumbnailUrl}`;
  }
}

// Same-origin read proxy (functions/api/[[path]].ts); holds the read token server-side.
export const workerApiClient = new WorkerApiClient('/api');
