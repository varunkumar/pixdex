import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkerApiClient } from '../WorkerApiClient';

describe('WorkerApiClient species methods', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let client: WorkerApiClient;
  const ok = (body: unknown) => ({ ok: true, type: 'basic', json: async () => body });
  const json = { 'Content-Type': 'application/json' };

  beforeEach(() => {
    fetchMock = vi.fn();
    client = new WorkerApiClient('/api', fetchMock as unknown as typeof fetch, () => false);
  });

  it('listSpecies GETs the list with sort, q, limit and offset', async () => {
    fetchMock.mockResolvedValue(ok({ species: [], total: 0 }));
    await client.listSpecies({ sort: 'count', q: 'tiger cat', limit: 24, offset: 48 });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/species?sort=count&q=tiger+cat&limit=24&offset=48');
  });

  it('getSpecies encodes a scientific name with a slash, a space and non-ASCII letters', async () => {
    fetchMock.mockResolvedValue(ok({ scientific: 'a' }));
    await client.getSpecies('Axis axis / chital ñ');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/species/Axis%20axis%20%2F%20chital%20%C3%B1');
  });

  it('setSpeciesCover PUTs the photo id to the cover path', async () => {
    fetchMock.mockResolvedValue({ ok: true, type: 'basic' });
    await client.setSpeciesCover('Panthera tigris', 'p1');
    expect(fetchMock).toHaveBeenCalledWith('/api/species/Panthera%20tigris/cover', { method: 'PUT', headers: json, body: '{"photoId":"p1"}' });
  });

  it('setSpeciesCoverFraming PUTs the photo id and the framing to the framing path', async () => {
    fetchMock.mockResolvedValue({ ok: true, type: 'basic' });
    await client.setSpeciesCoverFraming('Panthera tigris', 'p1', { x: 20, y: 70, zoom: 1.5 });
    expect(fetchMock).toHaveBeenCalledWith('/api/species/Panthera%20tigris/cover/framing', {
      method: 'PUT',
      headers: json,
      body: '{"photoId":"p1","x":20,"y":70,"zoom":1.5}',
    });
  });

  it('removeSpecies DELETEs the encoded name until nothing remains and adds up the counts', async () => {
    fetchMock.mockResolvedValueOnce(ok({ updated: 200, remaining: true })).mockResolvedValueOnce(ok({ updated: 5, remaining: false }));
    expect(await client.removeSpecies('Axis axis')).toBe(205);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith('/api/species/Axis%20axis', { method: 'DELETE', headers: json, body: '{}' });
  });

  it('setPhotoSpecies PUTs the ids and the species, or null for "Not an animal"', async () => {
    fetchMock.mockResolvedValue(ok({ updated: 2 }));
    expect(await client.setPhotoSpecies(['a', 'b'], { common: 'Tiger', scientific: 'Panthera tigris' })).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith('/api/photos/species', {
      method: 'PUT',
      headers: json,
      body: '{"photoIds":["a","b"],"species":{"common":"Tiger","scientific":"Panthera tigris"}}',
    });
    await client.setPhotoSpecies(['a'], null);
    expect(fetchMock.mock.calls[1][1].body).toBe('{"photoIds":["a"],"species":null}');
  });

  it('resetPhotoSpecies DELETEs with the ids in the body', async () => {
    fetchMock.mockResolvedValue(ok({ updated: 1 }));
    await client.resetPhotoSpecies(['a']);
    expect(fetchMock).toHaveBeenCalledWith('/api/photos/species', { method: 'DELETE', headers: json, body: '{"photoIds":["a"]}' });
  });

  it('suggestSpecies GETs the encoded query and returns the list', async () => {
    fetchMock.mockResolvedValue(ok({ species: [{ common: 'Tiger', scientific: 'Panthera tigris' }] }));
    expect(await client.suggestSpecies('tig er')).toEqual([{ common: 'Tiger', scientific: 'Panthera tigris' }]);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/species/suggest?q=tig%20er');
  });

  it('honeycombRounds GETs random rounds, or rounds of one species', async () => {
    fetchMock.mockResolvedValue(ok({ rounds: [] }));
    expect(await client.honeycombRounds()).toEqual([]);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/species/honeycomb');
    await client.honeycombRounds('Axis axis / chital');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/species/honeycomb?species=Axis%20axis%20%2F%20chital');
  });
});
