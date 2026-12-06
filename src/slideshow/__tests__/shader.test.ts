import { describe, expect, it } from 'vitest';
import { buildFrame, visiblePhotos } from '../layout';
import { packSprites } from '../pack';
import { MAX_PICKS } from '../picks';
import { scenesFor, showMs } from '../timeline';
import { LAYERS, layerPx, SHADER, SPRITE_FLOATS, UNIFORM_FLOATS } from '../shader';

describe('slideshow shader', () => {
  it('has a uniform block of the size that the renderer writes', () => {
    const body = SHADER.slice(SHADER.indexOf('struct Uniforms {') + 17, SHADER.indexOf('}', SHADER.indexOf('struct Uniforms')));
    const floats = body.split(',').reduce((sum, line) => sum + (line.includes('vec2f') ? 2 : line.includes('f32') ? 1 : 0), 0);
    expect(floats).toBe(UNIFORM_FLOATS);
  });

  it('names no variable with a reserved word, and brackets a mix of operators', () => {
    expect(SHADER).not.toMatch(/\b(let|var) (cast|from|of|move|target|match|filter|sample)\b/);
    expect(SHADER).not.toMatch(/\* \d+u \^/);
  });

  it('has a layer of its own for each photo of a moment', () => {
    const scenes = scenesFor(MAX_PICKS);
    for (let t = 0; t <= showMs(scenes); t += 500) {
      const ids = visiblePhotos(t, scenes, MAX_PICKS);
      expect(new Set(ids.map((i) => i % LAYERS)).size).toBe(ids.length);
    }
  });

  it('uses large layers only for a large picture', () => {
    expect(layerPx(780)).toBe(1024);
    expect(layerPx(1080)).toBe(1024);
    expect(layerPx(1600)).toBe(1536);
    expect(layerPx(2160)).toBe(1536);
  });
});

describe('packSprites', () => {
  const frame = buildFrame({
    look: 'river', seed: 1, t: 9000, scenes: 3, photos: 30, aspect: () => 1.5, width: 1920, height: 1080, motion: true,
  });

  it('writes each visible sprite, with the soft picture first', () => {
    const data = new Float32Array(800 * SPRITE_FLOATS);
    const { count, behind } = packSprites(frame, (photo) => ({ layer: photo % LAYERS, aspect: 1.5 }), data, 800);
    expect(count).toBe(frame.sprites.filter((s) => s.alpha > 0.001).length);
    expect(behind).toBeGreaterThanOrEqual(1);
    expect(data[8]).toBe(5); // its blur
  });

  it('draws a dark card for a photo that is not loaded, and no soft picture', () => {
    const data = new Float32Array(800 * SPRITE_FLOATS);
    const { count, behind } = packSprites(frame, () => null, data, 800);
    expect(behind).toBe(0);
    for (let i = 0; i < count; i++) expect(data[i * SPRITE_FLOATS + 11]).not.toBe(0);
  });

  it('stops at the most sprites', () => {
    expect(packSprites(frame, () => null, new Float32Array(2 * SPRITE_FLOATS), 2).count).toBe(2);
  });
});
