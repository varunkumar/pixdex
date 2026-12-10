import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs helper without type declarations
import { vocabularyReport, vocabularySql } from '../scripts/vocab-report-lib.mjs';

describe('vocabularyReport', () => {
  const terms = { bird: ['eagle', 'owl'] };
  const families = [['sari', 'saree']];

  it('splits words into covered and uncovered', () => {
    const rows = [
      { v: 'saree', n: 10 },
      { v: 'eagle', n: 8 },
      { v: 'kurta', n: 5 },
    ];
    const { covered, uncovered } = vocabularyReport(rows, terms, families);
    expect(covered.map((r: { v: string }) => r.v)).toEqual(['saree', 'eagle']);
    expect(uncovered.map((r: { v: string }) => r.v)).toEqual(['kurta']);
  });

  it('counts a phrase as covered by its last word', () => {
    const { covered } = vocabularyReport([{ v: 'bald eagle', n: 3 }, { v: 'silk sari', n: 2 }], terms, families);
    expect(covered).toHaveLength(2);
  });

  it('bounds the limit', () => {
    expect(vocabularySql('99999')).toMatch(/LIMIT 2000$/);
    expect(vocabularySql('x')).toMatch(/LIMIT 300$/);
  });
});
