import wildlifeSynonyms from './wildlife-synonyms.json';
import wordFamilies from './word-families.json';

export { wildlifeSynonyms, wordFamilies };

/**
 * terms: category word -> members ("big cat" -> leopard, tiger...). One-way: the
 *   category expands to its members, not the reverse.
 * hard / soft: families of interchangeable words. Any member of a family matches
 *   all the others. Soft families (actions such as "sleeping") are dropped by the
 *   second search tier so a photo of a resting tiger still answers "sleeping tiger".
 */
export interface SynonymSets {
  terms: Record<string, string[]>;
  hard: string[][];
  soft: string[][];
}

export const defaultSynonymSets: SynonymSets = {
  terms: wildlifeSynonyms,
  hard: wordFamilies.hard,
  soft: wordFamilies.soft,
};

function quoteFts5Term(term: string): string {
  return `"${term.replace(/"/g, '""')}"`;
}

// Words that describe the kind of field being searched or are pure filler.
// "red pattern" and "red colors" both mean "red"; they must not be required to match.
const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'with', 'and', 'or', 'for', 'to',
  'at', 'by', 'from', 'near', 'is', 'are', 'some', 'my', 'but', 'nor', 'any',
  'photo', 'photos', 'picture', 'pictures', 'image', 'images',
  'color', 'colors', 'colour', 'colours', 'pattern', 'patterns',
  'shade', 'shades', 'tone', 'tones', 'prominent', 'dominant', 'mostly', 'background', 'backdrop',
]);

function words(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// Words that exclude what follows: "birds without cages", "tigers no people", "not zoo".
const NEGATION_WORDS = new Set(['without', 'no', 'not', 'except', 'excluding', 'exclude', 'minus', 'sans']);
// Joiners that carry an exclusion on to the next word: "without cages or fences".
const NEGATION_JOINERS = new Set(['or', 'nor', 'and']);

/** The words of the query, each with a flag for "excluded" (after a negation word, or typed as "-word"). */
function tokenize(text: string): { word: string; negated: boolean }[] {
  const out: { word: string; negated: boolean }[] = [];
  let state: 'off' | 'on' | 'after' = 'off';
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = m[0];
    const at = m.index ?? 0;
    // A leading minus at the start of a word ("-cage"), not inside one ("chain-link").
    const dashed = at > 0 && text[at - 1] === '-' && (at === 1 || /\s/u.test(text[at - 2]));
    if (NEGATION_WORDS.has(word)) {
      state = 'on';
      out.push({ word, negated: false });
      continue;
    }
    if (NEGATION_JOINERS.has(word)) {
      if (state === 'after') state = 'on';
      out.push({ word, negated: false });
      continue;
    }
    if (STOP_WORDS.has(word)) {
      state = 'off';
      out.push({ word, negated: false });
      continue;
    }
    out.push({ word, negated: dashed || state === 'on' });
    state = state === 'on' ? 'after' : 'off';
  }
  return out;
}

/** Crude plural folding, used only to look words up in the dictionaries. */
function singular(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(?:sses|ches|shes|xes)$/.test(word)) return word.slice(0, -2);
  if (/(?:ss|us|is)$/.test(word)) return word;
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

interface Group {
  terms: string[];
  soft: boolean;
  at: number;
  /** Photos that match this group are excluded ("without cages"). */
  negated: boolean;
}

function parseGroups(rawQuery: string, sets: SynonymSets): Group[] {
  const tokenized = tokenize(rawQuery.trim().toLowerCase());
  const tokens = tokenized.map((t) => t.word);
  const negated = tokenized.map((t) => t.negated);
  const norm = tokens.map(singular);
  // Negation words are syntax, not search terms.
  const used = tokens.map((t) => NEGATION_WORDS.has(t));
  const groups: Group[] = [];

  // Longest category keys first so "snow leopard" wins over "leopard".
  const keys = Object.keys(sets.terms)
    .map((key) => ({ key, parts: words(key.toLowerCase()).map(singular) }))
    .filter((k) => k.parts.length > 0)
    .sort((a, b) => b.parts.length - a.parts.length);
  for (const { key, parts } of keys) {
    for (let i = 0; i + parts.length <= norm.length; i++) {
      const hit = parts.every((p, j) => norm[i + j] === p && !used[i + j]);
      if (!hit) continue;
      for (let j = 0; j < parts.length; j++) used[i + j] = true;
      groups.push({ terms: [key, ...sets.terms[key]], soft: false, at: i, negated: negated[i] });
    }
  }

  const families = [
    ...sets.hard.map((terms) => ({ terms, soft: false })),
    ...sets.soft.map((terms) => ({ terms, soft: true })),
  ];
  tokens.forEach((token, i) => {
    if (used[i] || STOP_WORDS.has(token)) return;
    const family = families.find((f) => f.terms.some((t) => singular(t) === norm[i] || t === token));
    used[i] = true;
    groups.push(
      family
        ? { terms: [...new Set([token, ...family.terms])], soft: family.soft, at: i, negated: negated[i] }
        : { terms: [token], soft: false, at: i, negated: negated[i] }
    );
  });

  // "wild birds": "wild" is seldom a stored word, so it means "not captive" (the family that holds "captive").
  const wild = groups.find((g) => !g.negated && g.terms.length === 1 && g.terms[0] === 'wild');
  const captivity = sets.hard.find((f) => f.includes('captive'));
  if (wild && captivity && groups.some((g) => g !== wild && !g.negated)) {
    wild.terms = [...captivity];
    wild.negated = true;
  }

  return groups.sort((a, b) => a.at - b.at);
}

function render(groups: Group[], joiner: ' AND ' | ' OR '): string {
  return groups
    .map((g) => {
      const quoted = g.terms.map(quoteFts5Term);
      return quoted.length > 1 ? `(${quoted.join(' OR ')})` : quoted[0];
    })
    .join(joiner);
}

/**
 * Builds an FTS5 MATCH expression. Each meaningful word (or known multi-word
 * synonym key such as "big cat") becomes a group, an OR of the term and its
 * synonyms. Groups are joined with AND by default so "red leopard" needs both,
 * or with OR (mode "any") for a looser fallback when AND finds nothing.
 */
export function expandQuery(
  rawQuery: string,
  synonyms: Record<string, string[]>,
  mode: 'all' | 'any' = 'all'
): string {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return '';
  const groups = parseGroups(query, { terms: synonyms, hard: [], soft: [] }).filter((g) => !g.negated);
  // Nothing meaningful left (e.g. the query was only "colors"): match it as typed.
  if (groups.length === 0) return quoteFts5Term(query);
  return render(groups, mode === 'all' ? ' AND ' : ' OR ');
}

export interface SearchPlan {
  /** MATCH expressions to try in order, stopping at the first that finds photos. Empty: no positive words. */
  tiers: string[];
  /** A MATCH expression for photos to leave out, or null. It reads only `search_primary`. */
  exclude: string | null;
  /** The "any word" tier, when it differs from the strict ones. Results from it are only partial matches. */
  anyTier: string | null;
}

/**
 * Splits the query into what to find and what to leave out.
 * Tiers, tried in order until one finds photos:
 * 1. every group (AND)
 * 2. every group except soft ones such as actions (AND)
 * 3. any group (OR), ranked by bm25 so more matches sort first
 * Identical tiers are collapsed. The exclusion applies to every tier.
 */
export function searchPlan(rawQuery: string, sets: SynonymSets = defaultSynonymSets): SearchPlan {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return { tiers: [], exclude: null, anyTier: null };
  const all = parseGroups(query, sets);
  if (all.length === 0) return { tiers: [quoteFts5Term(query)], exclude: null, anyTier: null };
  const negative = all.filter((g) => g.negated);
  const groups = all.filter((g) => !g.negated);
  // Only the high-signal column: a stray word in a long description must not hide a photo.
  const exclude = negative.length > 0 ? `search_primary : (${render(negative, ' OR ')})` : null;
  if (groups.length === 0) return { tiers: [], exclude, anyTier: null };
  const hardOnly = groups.filter((g) => !g.soft);
  const tiers = [
    render(groups, ' AND '),
    hardOnly.length > 0 ? render(hardOnly, ' AND ') : '',
    render(groups, ' OR '),
  ];
  const any = tiers[2];
  return {
    tiers: tiers.filter((t, i) => t !== '' && tiers.indexOf(t) === i),
    exclude,
    anyTier: tiers.indexOf(any) === 2 ? any : null,
  };
}

/** The tiers of searchPlan, with the exclusion folded in as FTS5 NOT. */
export function expandQueryTiers(rawQuery: string, sets: SynonymSets = defaultSynonymSets): string[] {
  const { tiers, exclude } = searchPlan(rawQuery, sets);
  return exclude ? tiers.map((t) => `(${t}) NOT ${exclude}`) : tiers;
}
