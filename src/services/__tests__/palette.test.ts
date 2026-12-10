import { describe, expect, it } from 'vitest';
import { swatchesFromStored } from '../palette';

describe('swatchesFromStored', () => {
  it('maps slugs to color names and drops unknown names', () => {
    expect(
      swatchesFromStored([
        { name: 'red', hex: '#C81E28', share: 72 },
        { name: 'mauve', hex: '#112233', share: 20 },
      ]),
    ).toEqual([{ name: 'Red', hex: '#C81E28', share: 72 }]);
  });
});
