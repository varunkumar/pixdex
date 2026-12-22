import { describe, expect, it } from 'vitest';
import { namedSpecies, speciesName } from '../src/db/speciesNames';

describe('speciesName', () => {
  it.each([
    ['Common kingfisher', 'Common Kingfisher'],
    ['Sri lanka bay-owl', 'Sri Lanka Bay-owl'],
    ['Yellow-Throated Bulbul', 'Yellow-throated Bulbul'],
    ['Blue-and-yellow macaw', 'Blue-and-yellow Macaw'],
    ["Mrs. Hume's Pheasant", "Mrs. Hume's Pheasant"],
    ['Common tree frog/four-lined tree frog', 'Common Tree Frog/Four-lined Tree Frog'],
  ])('%s becomes %s', (raw, expected) => {
    expect(speciesName('Genus species', raw)).toBe(expected);
  });

  it('keeps a scientific name that stands in for a common name', () => {
    expect(speciesName('Ahaetulla oxyrhyncha', 'Ahaetulla oxyrhyncha')).toBe('Ahaetulla oxyrhyncha');
  });

  it('uses the owner rename, whatever name came in', () => {
    expect(speciesName('Lonchura punctulata', 'Nutmeg Mannikin')).toBe('Scaly-breasted Munia');
  });

  it('keeps the other fields of an entry', () => {
    expect(namedSpecies([{ common: 'grey heron', scientific: 'Ardea cinerea', score: 0.9 }])).toEqual([
      { common: 'Grey Heron', scientific: 'Ardea cinerea', score: 0.9 },
    ]);
  });
});
