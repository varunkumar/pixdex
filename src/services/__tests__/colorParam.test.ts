import { describe, expect, it } from 'vitest';
import { parseColorsParam } from '../colorParam';

describe('parseColorsParam', () => {
  it('keeps known slugs, lowercased, without repeats, at most 3', () => {
    expect(parseColorsParam('Red, blue,red,mauve,green,teal')).toEqual(['red', 'blue', 'green']);
  });
  it('gives an empty list for no param', () => {
    expect(parseColorsParam(null)).toEqual([]);
    expect(parseColorsParam('')).toEqual([]);
  });
});
