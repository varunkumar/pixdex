import { describe, expect, it } from 'vitest';
import { mergeTags } from '../mergeTags';

describe('mergeTags', () => {
  it('keeps order, trims and ignores case', () => {
    expect(mergeTags(['Tiger ', ''], ['tiger', 'Cat'])).toEqual(['Tiger', 'Cat']);
  });
});
