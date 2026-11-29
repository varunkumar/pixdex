import { describe, expect, it } from 'vitest';
import { SHADER, UNIFORM_FLOATS } from '../shader';

describe('mosaic shader', () => {
  // A wrong size makes the whole mosaic blank, and only a browser with a GPU reports it.
  it('has a settings block of the size that the renderer writes', () => {
    const fields = SHADER.match(/struct Uniforms \{([^}]*)\}/)![1];
    const floats = [...fields.matchAll(/: (f32|vec2f),/g)].reduce((sum, [, type]) => sum + (type === 'f32' ? 1 : 2), 0);
    expect(floats).toBe(UNIFORM_FLOATS);
    // WGSL rounds the block up to 8 bytes.
    expect(UNIFORM_FLOATS % 2).toBe(0);
  });

  // A gap of a part of a pixel covers no pixel in some rows and columns, which show as light lines.
  it('puts the tile edges and the gaps on whole screen pixels', () => {
    // Screen pixels, not the CSS pixels of the board.
    expect(SHADER).toContain('let gap = round(size * u.ratio * 0.06);');
    expect(SHADER).toContain('let low = floor((centre - 0.5 * size) * u.ratio + EDGE);');
    expect(SHADER).toContain('floor((centre + 0.5 * size) * u.ratio + EDGE) - gap');
  });
});
