import { describe, expect, it } from 'vitest';
import { vehicleSvg, walkerSvg } from '../vehicles';

const parse = (s: string) => new DOMParser().parseFromString(s, 'image/svg+xml');

describe('vehicles', () => {
  it.each(['sedan', 'suv', 'plane', 'train'] as const)('gives valid %s SVG in the colour', (kind) => {
    const svg = vehicleSvg(kind, '#1f5fd6');
    const doc = parse(svg);
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.tagName).toBe('svg');
    expect(svg).toContain('#1f5fd6');
  });

  it('draws a walker with two legs at the swing angle', () => {
    const svg = walkerSvg('#1f9d55', 20);
    const doc = parse(svg);
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(svg).toContain('#1f9d55');
    expect(doc.querySelectorAll('[data-leg]')).toHaveLength(2);
    expect(svg).toContain('rotate(20');
    expect(svg).toContain('rotate(-20');
  });
});
