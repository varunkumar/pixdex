import { describe, expect, it } from 'vitest';
import { photoFillWidth } from '../photoSize';

describe('photoFillWidth', () => {
  it('fills the column up to the viewport height when the original is there', () => {
    expect(photoFillWidth(4000, 3000, true)).toBe('min(100%, calc(1.3333 * (100vh - 170px)))');
  });

  it('caps a landscape photo at the thumbnail width without the original', () => {
    expect(photoFillWidth(4000, 3000, false)).toBe('min(400px, min(100%, calc(1.3333 * (100vh - 170px))))');
  });

  it('caps a portrait photo at the thumbnail short side', () => {
    expect(photoFillWidth(2884, 4326, false)).toContain('min(267px,');
  });

  it('uses auto when the size is not known', () => {
    expect(photoFillWidth(null, null, true)).toBe('auto');
    expect(photoFillWidth(0, 100, false)).toBe('auto');
  });
});
