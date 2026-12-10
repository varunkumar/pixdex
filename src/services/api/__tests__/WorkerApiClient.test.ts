import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blankJourney } from '../../../journey/stops';
import { WorkerApiClient } from '../WorkerApiClient';

describe('WorkerApiClient', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let client: WorkerApiClient;

  beforeEach(() => {
    fetchMock = vi.fn();
    client = new WorkerApiClient('/api', fetchMock as unknown as typeof fetch, () => false);
  });

  it('updatePhoto PATCHes the review and returns the updated photo', async () => {
    fetchMock.mockResolvedValue({ ok: true, type: 'basic', json: async () => ({ id: 'p1', userRating: 4 }) });
    const photo = await client.updatePhoto('p1', { userRating: 4 });
    expect(photo.userRating).toBe(4);
    expect(fetchMock).toHaveBeenCalledWith('/api/photos/p1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: '{"userRating":4}',
    });
  });

  it('setFavorite PUTs to the encoded photo id to add a favourite', async () => {
    fetchMock.mockResolvedValue({ ok: true, type: 'basic' });
    await client.setFavorite('a/b c', true);
    expect(fetchMock).toHaveBeenCalledWith('/api/favorites/a%2Fb%20c', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: undefined,
    });
  });

  it('setFavorite DELETEs to remove a favourite and rejects with the status of a refusal', async () => {
    fetchMock.mockResolvedValue({ ok: true, type: 'basic' });
    await client.setFavorite('p1', false);
    expect(fetchMock).toHaveBeenCalledWith('/api/favorites/p1', expect.objectContaining({ method: 'DELETE' }));
    fetchMock.mockResolvedValue({ ok: false, type: 'basic', status: 409 });
    await expect(client.setFavorite('p1', true)).rejects.toMatchObject({ status: 409 });
  });

  it('setAlbumFraming PUTs the cover hash and the framing', async () => {
    fetchMock.mockResolvedValue({ ok: true, type: 'basic' });
    await client.setAlbumFraming('Kanha', 'abc', { x: 20, y: 70, zoom: 1.5 });
    expect(fetchMock).toHaveBeenCalledWith('/api/albums/framing', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '{"album":"Kanha","contentHash":"abc","x":20,"y":70,"zoom":1.5}',
    });
  });

  describe('journeys', () => {
    const body = { title: 'Trip', albums: ['Park'], data: blankJourney(['Park']).data };
    const ok = (json: unknown = {}) => fetchMock.mockResolvedValue({ ok: true, type: 'basic', json: async () => json });
    const call = () => fetchMock.mock.calls[0] as [string, RequestInit | undefined];

    it('listJourneys GETs the list', async () => {
      ok({ journeys: [{ id: 'j1', title: 'Trip', albums: ['Park'], updatedAt: 1 }] });
      expect(await client.listJourneys()).toEqual([{ id: 'j1', title: 'Trip', albums: ['Park'], updatedAt: 1 }]);
      expect(call()[0]).toBe('/api/journeys');
    });

    it('getJourney GETs the encoded id', async () => {
      ok({ id: 'a b' });
      await client.getJourney('a b');
      expect(call()[0]).toBe('/api/journeys/a%20b');
    });

    it('createJourney POSTs the body and returns the id', async () => {
      ok({ id: 'j9' });
      expect(await client.createJourney(body)).toBe('j9');
      expect(call()).toEqual(['/api/journeys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }]);
    });

    it('saveJourney PUTs the body', async () => {
      ok();
      await client.saveJourney('j1', body);
      expect(call()[0]).toBe('/api/journeys/j1');
      expect(call()[1]?.method).toBe('PUT');
    });

    it('deleteJourney DELETEs', async () => {
      ok();
      await client.deleteJourney('j1');
      expect(call()).toEqual(['/api/journeys/j1', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: undefined }]);
    });

    it('getJourneyPhotos GETs the encoded album list', async () => {
      ok({ albums: [] });
      expect(await client.getJourneyPhotos(['A,1', 'B'])).toEqual([]);
      expect(call()[0]).toBe('/api/journeys/photos?albums=A%2C1&albums=B');
    });

    it('getMapPoints sends the filters', async () => {
      ok({ points: [['a', 1, 2]], truncated: false });
      expect(await client.getMapPoints({ album: 'K & A', people: ['p1', 'p2'], known: ['Q1'] })).toEqual({ points: [['a', 1, 2]], truncated: false });
      expect(call()[0]).toBe('/api/map/points?album=K+%26+A&people=p1%2Cp2&known=Q1');
    });

    it('getMapPoints with no filter has no query', async () => {
      ok({ points: [], truncated: false });
      await client.getMapPoints({});
      expect(call()[0]).toBe('/api/map/points');
    });

    it('getMapPhotos GETs the ids and gives the photos', async () => {
      ok({ photos: [{ id: 'a' }] });
      expect(await client.getMapPhotos(['a', 'b'])).toEqual([{ id: 'a' }]);
      expect(call()[0]).toBe('/api/map/photos?ids=a%2Cb');
    });
  });

  it('setAlbumPlace PUTs the album and the place', async () => {
    fetchMock.mockResolvedValue({ ok: true, type: 'basic' });
    await client.setAlbumPlace('Park', { name: 'Central Park', lat: 40.78, lon: -73.97 });
    expect(fetchMock).toHaveBeenCalledWith('/api/albums/place', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '{"album":"Park","place":{"name":"Central Park","lat":40.78,"lon":-73.97}}',
    });
  });

  it('setAlbumFraming rejects with the status of a refusal', async () => {
    fetchMock.mockResolvedValue({ ok: false, type: 'basic', status: 409 });
    await expect(client.setAlbumFraming('Kanha', 'abc', { x: 20, y: 70, zoom: 1.5 })).rejects.toMatchObject({
      message: 'Could not save: 409',
      status: 409,
    });
  });

  it('decideAccessRequest POSTs a JSON body {} with the JSON content type and returns the request', async () => {
    const request = { id: 7, email: 'a@example.com', status: 'approved' };
    fetchMock.mockResolvedValue({ ok: true, type: 'basic', json: async () => ({ request }) });
    await expect(client.decideAccessRequest(7, 'approve')).resolves.toEqual(request);
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/requests/7/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  });

  it('listAccessRequests passes the optional status', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ requests: [], pendingCount: 0, queueFull: false })));
    await client.listAccessRequests('denied');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/requests?status=denied');
  });

  it('updatePhoto throws on a failed save', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400 });
    await expect(client.updatePhoto('p1', { userRating: 4 })).rejects.toThrow('Could not save: 400');
  });

  it('search() builds the query string, and returns results', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ results: [{ id: 'p1', thumbnailUrl: '/thumbnails/h1' }] }), { status: 200 })
    );

    const results = await client.search({ q: 'big cat', album: 'Kanha' });

    expect(results).toEqual([{ id: 'p1', thumbnailUrl: '/thumbnails/h1' }]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/search?q=big+cat&album=Kanha');
    expect(init).toEqual({ redirect: 'manual' });
  });

  it('calls the default fetch unbound (window.fetch throws "Illegal invocation" otherwise)', async () => {
    const strictFetch = vi.fn(function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(new Response(JSON.stringify({ results: [], total: 0 }), { status: 200 }));
    });
    vi.stubGlobal('fetch', strictFetch);

    const defaultClient = new WorkerApiClient('/api');
    await expect(defaultClient.search({})).resolves.toEqual([]);
    vi.unstubAllGlobals();
  });

  it('getAlbums() returns the albums array', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ albums: ['Kanha', 'Kaziranga'] }), { status: 200 }));
    expect(await client.getAlbums()).toEqual(['Kanha', 'Kaziranga']);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/albums?names=1');
  });

  it('getAlbumsPage() requests limit and offset and returns the page', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ albums: [], total: 0 }), { status: 200 }));
    const page = await client.getAlbumsPage({ limit: 12, offset: 24 });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/albums?limit=12&offset=24');
    expect(page).toEqual({ albums: [], total: 0 });
  });

  it('getAlbumsPage() always sends a limit so the worker returns the rich shape', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ albums: [], total: 0 }), { status: 200 }));
    await client.getAlbumsPage();
    expect(fetchMock.mock.calls[0][0]).toBe('/api/albums?limit=12');
  });

  it('searchPage() forwards sort=date', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ results: [], total: 0 }), { status: 200 }));
    await client.searchPage({ album: 'Kanha', sort: 'date', limit: 12, offset: 0 });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/search?album=Kanha&sort=date&limit=12&offset=0');
  });

  it('getPhoto() returns the photo or throws on 404', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ id: 'p1' }), { status: 200 }));
    expect(await client.getPhoto('p1')).toEqual({ id: 'p1' });

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(client.getPhoto('missing')).rejects.toThrow(/404/);
  });

  it('getDailyPick() returns the daily-pick payload', async () => {
    const payload = { photo: { id: 'p1' }, reason: 'r', suggestedCaption: 'c', suggestedHashtags: ['x'] };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }));
    expect(await client.getDailyPick()).toEqual(payload);
  });

  it('thumbnailUrl() joins the base URL with the relative path and carries no token', () => {
    expect(client.thumbnailUrl({ thumbnailUrl: '/thumbnails/h1' })).toBe('/api/thumbnails/h1');
  });

  it('thumbnailUrl() returns an empty string when there is no thumbnail', () => {
    expect(client.thumbnailUrl({ thumbnailUrl: undefined })).toBe('');
  });

  it('reports an expired sign-in when the redirect leads somewhere fetch cannot follow', async () => {
    // Cloudflare Access answers an expired session with a cross-origin redirect to its login page.
    fetchMock
      .mockResolvedValueOnce({ type: 'opaqueredirect', ok: false, status: 0 } as unknown as Response)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(client.getDailyPick()).rejects.toThrow(/session has expired/i);
  });

  it('follows a redirect that fetch can follow (Access refreshing a live session) instead of failing', async () => {
    fetchMock
      .mockResolvedValueOnce({ type: 'opaqueredirect', ok: false, status: 0 } as unknown as Response)
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'p1' }), { status: 200 }));
    await expect(client.getPhoto('p1')).resolves.toEqual({ id: 'p1' });
    expect(fetchMock.mock.calls[1][0]).toBe('/api/photos/p1');
  });

  it('reloads the page once so Access can refresh the session when its redirect cannot be followed', async () => {
    const reload = vi.fn(() => true);
    const c = new WorkerApiClient('/api', fetchMock as unknown as typeof fetch, reload);
    fetchMock
      .mockResolvedValueOnce({ type: 'opaqueredirect', ok: false, status: 0 } as unknown as Response)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(c.getDailyPick()).rejects.toThrow(/session has expired/i);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('names the path when the network request itself fails', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(client.getDailyPick()).rejects.toThrow(/\/daily-pick.*Failed to fetch/);
  });

  describe('people and faces', () => {
    const ok = (body: unknown) => ({ ok: true, type: 'basic', status: 200, json: async () => body });
    const face = { id: 'f1', personId: null };
    const jsonInit = (method: string, body: unknown) => ({
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    it('getPeople unwraps the people list', async () => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ people: [{ id: 'a' }] }), { status: 200 }));
      await expect(client.getPeople()).resolves.toEqual([{ id: 'a' }]);
      expect(fetchMock.mock.calls[0][0]).toBe('/api/people');
    });

    it('getFaceGroups sends the cursor', async () => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ groups: [], scanned: 3, nextCursor: '9' }), { status: 200 })
      );
      const res = await client.getFaceGroups('5');
      expect(res).toEqual({ groups: [], scanned: 3, nextCursor: '9' });
      expect(fetchMock.mock.calls[0][0]).toBe('/api/people/groups?cursor=5');
    });

    it('getFaceGroups without a cursor sends none', async () => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ groups: [], scanned: 0, nextCursor: null })));
      await client.getFaceGroups();
      expect(fetchMock.mock.calls[0][0]).toBe('/api/people/groups');
    });

    it('getPhotoFaces unwraps the faces', async () => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ faces: [face] }), { status: 200 }));
      await expect(client.getPhotoFaces('p 1')).resolves.toEqual([face]);
      expect(fetchMock.mock.calls[0][0]).toBe('/api/photos/p%201/faces');
    });

    it('createPerson POSTs the name and face ids', async () => {
      fetchMock.mockResolvedValue(ok({ id: 'n1', name: 'Asha' }));
      await expect(client.createPerson('Asha', ['f1'])).resolves.toEqual({ id: 'n1', name: 'Asha' });
      expect(fetchMock).toHaveBeenCalledWith('/api/people', jsonInit('POST', { name: 'Asha', faceIds: ['f1'] }));
    });

    it('renamePerson PATCHes the name', async () => {
      fetchMock.mockResolvedValue(ok({ id: 'n1', name: 'B' }));
      await client.renamePerson('n1', 'B');
      expect(fetchMock).toHaveBeenCalledWith('/api/people/n1', jsonInit('PATCH', { name: 'B' }));
    });

    it('setPersonLabel PUTs the name and clearPersonLabel DELETEs the label', async () => {
      fetchMock.mockResolvedValue(ok({ id: 'n1', name: 'Mum' }));
      await client.setPersonLabel('n1', 'Mum');
      expect(fetchMock).toHaveBeenCalledWith('/api/people/n1/label', jsonInit('PUT', { name: 'Mum' }));
      fetchMock.mockResolvedValue({ ok: true, type: 'basic', status: 204 });
      await expect(client.clearPersonLabel('n1')).resolves.toBeUndefined();
      expect(fetchMock.mock.calls[1][0]).toBe('/api/people/n1/label');
      expect(fetchMock.mock.calls[1][1].method).toBe('DELETE');
    });

    it('deletePerson DELETEs and tolerates an empty 204 body', async () => {
      fetchMock.mockResolvedValue({ ok: true, type: 'basic', status: 204 });
      await expect(client.deletePerson('n1')).resolves.toBeUndefined();
      expect(fetchMock.mock.calls[0][0]).toBe('/api/people/n1');
      expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
    });

    it('assignFaces POSTs the face ids to the person', async () => {
      fetchMock.mockResolvedValue(ok({ personId: 'n1', assigned: 2 }));
      await client.assignFaces('n1', ['f1', 'f2']);
      expect(fetchMock).toHaveBeenCalledWith('/api/people/n1/faces', jsonInit('POST', { faceIds: ['f1', 'f2'] }));
    });

    it('setPersonCover POSTs the face id to the person', async () => {
      fetchMock.mockResolvedValue(ok({ coverFaceId: 'f1' }));
      await client.setPersonCover('n 1', 'f1');
      expect(fetchMock).toHaveBeenCalledWith('/api/people/n%201/cover', jsonInit('POST', { faceId: 'f1' }));
    });

    it('assignFace POSTs the person id and returns the face', async () => {
      fetchMock.mockResolvedValue(ok(face));
      await expect(client.assignFace('f1', 'n1')).resolves.toEqual(face);
      expect(fetchMock).toHaveBeenCalledWith('/api/faces/f1/assign', jsonInit('POST', { personId: 'n1' }));
    });

    it('rejectFace POSTs the person id and returns the face', async () => {
      fetchMock.mockResolvedValue(ok(face));
      await expect(client.rejectFace('f1', 'n1')).resolves.toEqual(face);
      expect(fetchMock).toHaveBeenCalledWith('/api/faces/f1/reject', jsonInit('POST', { personId: 'n1' }));
    });

    it('unassignFace POSTs and returns the face', async () => {
      fetchMock.mockResolvedValue(ok(face));
      await expect(client.unassignFace('f1')).resolves.toEqual(face);
      expect(fetchMock.mock.calls[0][0]).toBe('/api/faces/f1/unassign');
      expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    });

    it('matchPerson POSTs apply and cursor', async () => {
      const res = { auto: [], suggestions: [], scanned: 1, nextCursor: null };
      fetchMock.mockResolvedValue(ok(res));
      await expect(client.matchPerson('n1', { apply: true, cursor: '7' })).resolves.toEqual(res);
      expect(fetchMock).toHaveBeenCalledWith('/api/people/n1/match', jsonInit('POST', { apply: true, cursor: '7' }));
    });

    it('matchPersonAll follows the cursor until it is null and sums the matches', async () => {
      fetchMock
        .mockResolvedValueOnce(ok({ auto: [face, face], suggestions: [], scanned: 300, nextCursor: '300' }))
        .mockResolvedValueOnce(ok({ auto: [face], suggestions: [], scanned: 40, nextCursor: null }));
      const onPage = vi.fn();
      await expect(client.matchPersonAll('n1', onPage)).resolves.toEqual({ matched: 3, truncated: false });
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ apply: true });
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ apply: true, cursor: '300' });
      expect(onPage).toHaveBeenNthCalledWith(1, 300, 2);
      expect(onPage).toHaveBeenNthCalledWith(2, 340, 3);
    });

    it('matchPersonAll sends `from` with every page', async () => {
      fetchMock
        .mockResolvedValueOnce(ok({ auto: [], suggestions: [], scanned: 0, nextCursor: 'm0' }))
        .mockResolvedValueOnce(ok({ auto: [face], suggestions: [], scanned: 1, nextCursor: null }));
      await client.matchPersonAll('n1', undefined, ['n2']);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ apply: true, from: ['n2'] });
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ apply: true, from: ['n2'], cursor: 'm0' });
    });

    it('matchPersonAll stops after 150 pages and reports it was truncated', async () => {
      fetchMock.mockResolvedValue(ok({ auto: [], suggestions: [], scanned: 1, nextCursor: 'more' }));
      await expect(client.matchPersonAll('n1')).resolves.toEqual({ matched: 0, truncated: true });
      expect(fetchMock).toHaveBeenCalledTimes(150);
    });

    it('search sends people as a comma list', async () => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ results: [], total: 0 })));
      await client.search({ people: ['a', 'b'] });
      expect(fetchMock.mock.calls[0][0]).toBe('/api/search?people=a%2Cb');
    });

    it('getKnownPeople unwraps the known list', async () => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ known: [{ id: 'k1', name: 'A', aliases: [], photoCount: 2 }] })));
      await expect(client.getKnownPeople()).resolves.toEqual([{ id: 'k1', name: 'A', aliases: [], photoCount: 2 }]);
      expect(fetchMock.mock.calls[0][0]).toBe('/api/people/known');
    });

    it('search sends known as a comma list', async () => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ results: [], total: 0 })));
      await client.search({ people: ['a'], known: ['k1', 'k2'] });
      expect(fetchMock.mock.calls[0][0]).toBe('/api/search?people=a&known=k1%2Ck2');
    });

    it('a failed write throws with the status', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 409 });
      await expect(client.renamePerson('n1', 'B')).rejects.toThrow('409');
    });
  });

  it('searchPage() serializes the date range and on-this-day filters', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ results: [], total: 0 }), { status: 200 }));
    await client.searchPage({ q: 'x', from: '2025-06-01', to: '2025-06-30' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/search?q=x&from=2025-06-01&to=2025-06-30');
    await client.searchPage({ onThisDay: '06-15' });
    expect(fetchMock.mock.calls[1][0]).toBe('/api/search?onThisDay=06-15');
  });

  it('getTimeline() builds the query with comma-joined people', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ groups: [], nextCursor: null }), { status: 200 }));
    const res = await client.getTimeline({
      zoom: 'month',
      album: 'Kanha',
      people: ['a', 'b'],
      from: '2025-01-01',
      to: '2025-12-31',
      cursor: '2025-05',
      groups: 6,
    });
    expect(res).toEqual({ groups: [], nextCursor: null });
    expect(fetchMock.mock.calls[0][0]).toBe(
      '/api/timeline?zoom=month&album=Kanha&people=a%2Cb&from=2025-01-01&to=2025-12-31&cursor=2025-05&groups=6'
    );
  });

  it('getTimeline() sends known as a comma list', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ groups: [], nextCursor: null }), { status: 200 }));
    await client.getTimeline({ zoom: 'month', known: ['k1', 'k2'] });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/timeline?zoom=month&known=k1%2Ck2');
  });

  it('getTimelineBuckets() builds the query and works without params', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ buckets: [], undated: 0 }), { status: 200 }));
    await client.getTimelineBuckets({ album: 'Kanha', people: ['a', 'b'] });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/timeline/buckets?album=Kanha&people=a%2Cb');
    await client.getTimelineBuckets();
    expect(fetchMock.mock.calls[1][0]).toBe('/api/timeline/buckets');
    await client.getTimelineBuckets({ known: ['k1', 'k2'] });
    expect(fetchMock.mock.calls[2][0]).toBe('/api/timeline/buckets?known=k1%2Ck2');
  });

  it('getMosaicPhotos asks for the people and returns the photos', async () => {
    const photos = [{ id: 'p1', thumbnailUrl: '/thumbnails/h1' }];
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ photos })));
    await expect(client.getMosaicPhotos(['a', 'b c'])).resolves.toEqual(photos);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/people/mosaic?ids=a,b%20c');
  });

  it('a refused read carries its status', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 429 }));
    await expect(client.getMosaicPhotos(['a'])).rejects.toMatchObject({ status: 429 });
  });

  it('getGalaxy and getTogether ask their routes', async () => {
    fetchMock.mockImplementation(async () => new Response('{"people":[],"links":[]}'));
    await expect(client.getGalaxy()).resolves.toEqual({ people: [], links: [] });
    await client.getTogether('a', 'b c');
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(['/api/people/galaxy', '/api/people/together?a=a&b=b%20c']);
  });
});
