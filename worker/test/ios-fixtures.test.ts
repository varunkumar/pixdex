import { describe, expect, it } from 'vitest';
import { ingestPhotoSchema } from '../src/db/photos';
import { facesSchema } from '../src/routes/ingest-faces';
// @ts-expect-error Vite raw import, resolved by the test runner
import photoText from '../../ios/PixdeX/Tests/Fixtures/photo-payload.json?raw';
// @ts-expect-error Vite raw import, resolved by the test runner
import facesText from '../../ios/PixdeX/Tests/Fixtures/faces-payload.json?raw';

// The iPhone app tests encode their payloads and compare them with these same files.
const fixture = (name: string): unknown => JSON.parse(name === 'photo-payload.json' ? photoText : facesText);

describe('iPhone app fixtures', () => {
  it('photo-payload.json is accepted by ingestPhotoSchema and keeps every field', () => {
    const raw = fixture('photo-payload.json') as Record<string, unknown>;
    const parsed = ingestPhotoSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(Object.keys(parsed.data).sort()).toEqual(Object.keys(raw).sort());
  });

  it('faces-payload.json is accepted by the faces schema and keeps every field', () => {
    const raw = fixture('faces-payload.json') as { faces: unknown[] };
    const parsed = facesSchema.safeParse(raw);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.faces).toHaveLength(raw.faces.length);
  });
});
