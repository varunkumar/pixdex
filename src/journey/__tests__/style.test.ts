import { describe, expect, it } from 'vitest';
import { creditOf } from '../style';

describe('creditOf', () => {
  it('names OpenStreetMap and the tile service that answered', () => {
    expect(creditOf('openfreemap')).toBe('© OpenStreetMap contributors, OpenFreeMap');
    expect(creditOf('versatiles')).toBe('© OpenStreetMap contributors, VersaTiles');
  });

  it('gives no credit for the plain map, which has no map data', () => {
    expect(creditOf('plain')).toBeNull();
  });
});
