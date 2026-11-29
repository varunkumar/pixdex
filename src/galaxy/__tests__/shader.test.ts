import { describe, expect, it } from 'vitest';
import { CLOUD_FLOATS, FACE_FLOATS, LINK_FLOATS, STAR_FLOATS } from '../scene';
import { GROUP_COLOURS, INSTANCES, SHADER, UNIFORM_FLOATS } from '../shader';

const bytes: Record<string, number> = { float32: 4, float32x2: 8, float32x3: 12, float32x4: 16 };

describe('galaxy shader', () => {
  // A wrong size makes the whole galaxy blank, and only a browser with a GPU reports it.
  it('has a settings block of the size that the renderer writes', () => {
    const fields = SHADER.match(/struct Uniforms \{([^}]*)\}/)![1];
    const floats = [...fields.matchAll(/: (f32|vec2f),/g)].reduce((sum, [, type]) => sum + (type === 'f32' ? 1 : 2), 0);
    expect(floats).toBe(UNIFORM_FLOATS);
    expect(UNIFORM_FLOATS % 2).toBe(0);
  });

  it('reads each instance with the size that the scene writes', () => {
    const sizes = { stars: STAR_FLOATS, clouds: CLOUD_FLOATS, links: LINK_FLOATS, faces: FACE_FLOATS };
    for (const [name, floats] of Object.entries(sizes)) {
      const formats = INSTANCES[name as keyof typeof INSTANCES];
      expect(formats.reduce((sum, f) => sum + bytes[f], 0)).toBe(floats * 4);
    }
  });

  it('has each entry point that the renderer names, and the same colours', () => {
    for (const name of ['sky', 'skyColour', 'star', 'starColour', 'cloud', 'cloudColour', 'line', 'lineColour', 'face', 'faceColour'])
      expect(SHADER).toContain(`fn ${name}(`);
    expect(SHADER).toContain(`array<vec3f, ${GROUP_COLOURS.length}>`);
  });
});
