import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { handleMock } from '../dev/mockApi';
import type { MosaicPhoto, PersonSummary } from '../src/types/api';

function get(url: string): { status: number; body: string; type: string } {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    body: '',
    setHeader: (name: string, value: string) => void (headers[name.toLowerCase()] = value),
    end(body: string) {
      this.body = body;
    },
  };
  handleMock({ url, method: 'GET' } as IncomingMessage, res as unknown as ServerResponse);
  return { status: res.statusCode, body: res.body, type: headers['content-type'] };
}

describe('mock mosaic data', () => {
  it('answers the mosaic route with ids and thumbnail addresses only', () => {
    const res = get('/api/people/mosaic?ids=own-asha');
    expect(res.status).toBe(200);
    const { photos } = JSON.parse(res.body) as { photos: MosaicPhoto[] };
    expect(photos.length).toBeGreaterThanOrEqual(12);
    expect(photos.length).toBeLessThanOrEqual(400);
    for (const photo of photos) expect(Object.keys(photo).sort()).toEqual(['id', 'thumbnailUrl']);
  });

  it('refuses an empty list and more than 4 people', () => {
    expect(get('/api/people/mosaic?ids=').status).toBe(400);
    expect(get('/api/people/mosaic?ids=a,b,c,d,e').status).toBe(400);
  });

  it('gives each own person a cover with a different drawn face', () => {
    const { people } = JSON.parse(get('/api/people').body) as { people: PersonSummary[] };
    const crops = people.map((person) => get(`/api${person.cover!.cropUrl}`));
    for (const crop of crops) expect(crop.type).toBe('image/svg+xml');
    expect(new Set(crops.map((crop) => crop.body)).size).toBe(people.length);
  });
});
