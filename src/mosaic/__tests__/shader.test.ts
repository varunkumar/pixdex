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
});
