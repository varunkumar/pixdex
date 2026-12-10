import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { paletteFromImage } from '../src/colors';

describe('paletteFromImage', () => {
  it('gives slug names and the method version for a JPEG', async () => {
    const jpeg = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 220, g: 30, b: 30 } } }).jpeg().toBuffer();
    const p = await paletteFromImage(jpeg);
    expect(p.version).toBe(1);
    expect(p.colors).toHaveLength(1);
    expect(p.colors[0]).toMatchObject({ name: 'red', share: 100 });
    expect(p.colors[0].hex).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('ignores an alpha channel', async () => {
    const png = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 40, g: 90, b: 220, alpha: 0.5 } } }).png().toBuffer();
    expect((await paletteFromImage(png)).colors.map((c) => c.name)).toEqual(['blue']);
  });
});
