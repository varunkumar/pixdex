/** Subjects and tags overlap a lot: merge them and drop repeats, ignoring case. */
export function mergeTags(subjects: string[], tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of [...subjects, ...tags]) {
    const key = t.trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(t.trim());
    }
  }
  return out;
}
