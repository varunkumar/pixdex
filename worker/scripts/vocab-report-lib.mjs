// Pure helpers for vocab-report.mjs: which library words the search dictionaries already cover.

/** The query: the most used subject and tag words, with their counts. Read-only. */
export function vocabularySql(limit) {
  const n = Math.max(1, Math.min(Number(limit) || 300, 2000));
  return (
    'SELECT v, SUM(n) AS n FROM (' +
    'SELECT lower(value) AS v, COUNT(*) AS n FROM photos, json_each(photos.subjects) GROUP BY 1 ' +
    'UNION ALL SELECT lower(value) AS v, COUNT(*) AS n FROM photos, json_each(photos.tags) GROUP BY 1' +
    `) GROUP BY v ORDER BY n DESC LIMIT ${n}`
  );
}

/** Every word that a category key, a category member or a family member already names. */
export function coveredWords(terms, families) {
  const covered = new Set();
  for (const [key, members] of Object.entries(terms)) {
    covered.add(key.toLowerCase());
    for (const m of members) covered.add(m.toLowerCase());
  }
  for (const family of families) for (const w of family) covered.add(w.toLowerCase());
  return covered;
}

/**
 * Splits the library words into covered and uncovered. A multi-word value such as "chain-link fence" counts as
 * covered when its last word is covered, because the search matches that word inside it.
 */
export function vocabularyReport(rows, terms, families) {
  const covered = coveredWords(terms, families);
  const isCovered = (v) => covered.has(v) || covered.has(v.split(/[^\p{L}\p{N}]+/u).filter(Boolean).pop() ?? '');
  return {
    covered: rows.filter((r) => isCovered(r.v)),
    uncovered: rows.filter((r) => !isCovered(r.v)),
  };
}
