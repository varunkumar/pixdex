import { describe, expect, it } from 'vitest';
import { expandQuery, expandQueryTiers, searchPlan, type SynonymSets } from '../src/search/synonyms';

const dict = {
  'big cat': ['leopard', 'tiger', 'lion', 'jaguar', 'cheetah', 'panther'],
  raptor: ['eagle', 'hawk', 'osprey', 'falcon', 'kite'],
};

describe('expandQuery', () => {
  it('expands a recognized category term into an OR of its members', () => {
    const result = expandQuery('big cat', dict);
    expect(result).toContain('"leopard"');
    expect(result).toContain('"tiger"');
    expect(result).toContain('"big cat"');
    expect(result.split(' OR ').length).toBeGreaterThan(1);
  });

  it('passes an unrecognized term through unchanged, just quoted', () => {
    expect(expandQuery('elephant', dict)).toBe('"elephant"');
  });

  it('returns an empty string for an empty query', () => {
    expect(expandQuery('   ', dict)).toBe('');
  });

  it('requires every meaningful word by default and drops field-hint filler', () => {
    expect(expandQuery('red leopard', dict)).toBe('"red" AND "leopard"');
    expect(expandQuery('red pattern', dict)).toBe('"red"');
    expect(expandQuery('red colors', dict)).toBe('"red"');
    expect(expandQuery('photos of the red kite', dict)).toBe('"red" AND "kite"');
  });

  it('keeps a multi-word synonym key as one group alongside other words', () => {
    const result = expandQuery('red big cat', dict);
    expect(result).toContain('("big cat" OR "leopard"');
    expect(result).toContain('"red"');
    expect(result).toContain(' AND ');
  });

  it('can loosen to any word', () => {
    expect(expandQuery('red leopard', dict, 'any')).toBe('"red" OR "leopard"');
  });

  it('falls back to the typed query when only filler words are given', () => {
    expect(expandQuery('colors', dict)).toBe('"colors"');
  });
});

const sets: SynonymSets = {
  terms: dict,
  hard: [['tree', 'trees', 'branch', 'branches', 'bough']],
  soft: [['sleep', 'sleeping', 'sleeps', 'asleep', 'resting', 'napping']],
};

describe('plural and word-boundary handling', () => {
  it('treats "big cats" as the "big cat" category, with no leftover "cats" term', () => {
    const result = expandQuery('big cats', dict);
    expect(result).toContain('"leopard"');
    expect(result).not.toContain('"cats"');
    expect(result).not.toContain(' AND ');
  });

  it('does not match a category key inside a longer word', () => {
    expect(expandQuery('big catfish', dict)).toBe('"big" AND "catfish"');
  });

  it('matches a plural of a single-word key', () => {
    expect(expandQuery('raptors', dict)).toContain('"eagle"');
  });
});

describe('expandQueryTiers', () => {
  it('expands the example query into one group per concept', () => {
    const [strict] = expandQueryTiers('big cats sleeping on a tree', sets);
    expect(strict).toContain('"leopard"');
    expect(strict).toContain('"resting"');
    expect(strict).toContain('"branch"');
    expect(strict).not.toContain('"cats"');
    expect(strict.split(' AND ').length).toBe(3);
  });

  it('second tier drops action words and keeps the nouns', () => {
    const tiers = expandQueryTiers('big cats sleeping on a tree', sets);
    expect(tiers.length).toBe(3);
    expect(tiers[1]).not.toContain('"sleeping"');
    expect(tiers[1]).toContain('"leopard"');
    expect(tiers[1]).toContain('"tree"');
  });

  it('last tier matches any group', () => {
    const tiers = expandQueryTiers('red leopard', sets);
    expect(tiers[tiers.length - 1]).toBe('"red" OR "leopard"');
  });

  it('does not repeat identical tiers', () => {
    expect(expandQueryTiers('leopard', sets)).toEqual(['"leopard"']);
    expect(expandQueryTiers('red leopard', sets)).toEqual(['"red" AND "leopard"', '"red" OR "leopard"']);
  });

  it('returns no tiers for an empty query', () => {
    expect(expandQueryTiers('  ', sets)).toEqual([]);
  });

  it('quotes every term so user input cannot inject FTS syntax', () => {
    expect(expandQueryTiers('tiger" OR MATCH', sets)[0]).toBe('"tiger" AND "match"');
    expect(expandQueryTiers('x*', sets)[0]).toBe('"x"');
  });
});

describe('searchPlan negation', () => {
  const negSets: SynonymSets = {
    terms: { people: ['man', 'woman'] },
    hard: [['cage', 'caged', 'aviary', 'chain-link fence']],
    soft: [],
  };

  it('moves the words after "without" to the exclusion, with their family', () => {
    expect(searchPlan('birds without cages', negSets)).toEqual({
      tiers: ['"birds"'],
      exclude: 'search_primary : (("cages" OR "cage" OR "caged" OR "aviary" OR "chain-link fence"))',
      anyTier: null,
    });
  });

  it('knows other negation words and a leading minus', () => {
    for (const q of ['birds no cage', 'birds not cage', 'birds except cage', 'birds excluding cage', 'birds -cage']) {
      const plan = searchPlan(q, { terms: {}, hard: [], soft: [] });
      expect(plan, q).toEqual({ tiers: ['"birds"'], exclude: 'search_primary : ("cage")', anyTier: null });
    }
  });

  it('does not treat a hyphen inside a word as a minus', () => {
    expect(searchPlan('chain-link', { terms: {}, hard: [], soft: [] }).exclude).toBeNull();
  });

  it('carries the exclusion over "or" and "and", but stops after the next word', () => {
    const empty: SynonymSets = { terms: {}, hard: [], soft: [] };
    expect(searchPlan('birds without cages or fences', empty).exclude).toBe('search_primary : ("cages" OR "fences")');
    expect(searchPlan('without cages birds', empty)).toEqual({ tiers: ['"birds"'], exclude: 'search_primary : ("cages")', anyTier: null });
    expect(searchPlan('birds without cages in water', empty).tiers[0]).toBe('"birds" AND "water"');
  });

  it('expands a category in the exclusion', () => {
    expect(searchPlan('tigers without people', negSets).exclude).toBe('search_primary : (("people" OR "man" OR "woman"))');
  });

  it('has no tiers when every word is excluded', () => {
    expect(searchPlan('no people', negSets)).toEqual({
      tiers: [],
      exclude: 'search_primary : (("people" OR "man" OR "woman"))',
      anyTier: null,
    });
  });

  it('keeps the exclusion on every tier of expandQueryTiers', () => {
    const tiers = expandQueryTiers('red leopard without cage', { terms: {}, hard: [], soft: [] });
    expect(tiers).toEqual([
      '("red" AND "leopard") NOT search_primary : ("cage")',
      '("red" OR "leopard") NOT search_primary : ("cage")',
    ]);
  });
});

describe('searchPlan "wild" and partial matches', () => {
  const sets: SynonymSets = { terms: {}, hard: [['captive', 'cage', 'zoo enclosure']], soft: [] };

  it('reads "wild" as "not captive"', () => {
    expect(searchPlan('wild birds', sets)).toEqual({
      tiers: ['"birds"'],
      exclude: 'search_primary : (("captive" OR "cage" OR "zoo enclosure"))',
      anyTier: null,
    });
  });

  it('keeps "wild" as a word when nothing else is searched', () => {
    expect(searchPlan('wild', sets)).toEqual({ tiers: ['"wild"'], exclude: null, anyTier: null });
  });

  it('names the any-word tier so the route can flag partial matches', () => {
    expect(searchPlan('red leopard', sets).anyTier).toBe('"red" OR "leopard"');
  });
});

describe('library word families', () => {
  it('folds spellings and irregular plurals that the stemmer misses', () => {
    expect(expandQueryTiers('saree')[0]).toContain('"sari"');
    expect(expandQueryTiers('deepavali')[0]).toContain('"diwali"');
    expect(expandQueryTiers('women')[0]).toContain('"woman"');
    expect(expandQueryTiers('jewellery')[0]).toContain('"jewelry"');
  });

  it('expands a general word to its kinds, one way only', () => {
    expect(expandQueryTiers('boat')[0]).toContain('"sailboat"');
    expect(expandQueryTiers('sailboat')[0]).toBe('"sailboat"');
  });
});
