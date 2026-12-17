import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import app from '../src/index';
import { scopeFor } from '../src/db/visibility';
import { PAGE, wildlifeSql } from '../src/routes/wildlife';
import { readHeaders, OWNER_TEST_EMAIL } from './helpers';

it('uses indexed ranges for the current and following albums', async () => {
  const scope = scopeFor({ email: OWNER_TEST_EMAIL }, 'album');
  const plan = await env.DB.prepare('EXPLAIN QUERY PLAN ' + wildlifeSql(scope.sql, false))
    .bind('A', 'a', ...scope.params, 'A', ...scope.params)
    .all<{ detail: string }>();
  const details = plan.results.map((row) => row.detail).join('\n');
  expect(details).toContain('SEARCH photos USING INDEX idx_wildlife (album=? AND id>?)');
  expect(details).not.toMatch(/SCAN photos|TEMP B-TREE/);
});

it('pages across shared and owned albums and hides private photos and ambiguous matches', async () => {
  const run = (sql: string, ...args: unknown[]) =>
    env.DB.prepare(sql)
      .bind(...args)
      .run();
  const species = { common: 'Tiger', scientific: 'Panthera tigris', score: 1 };
  for (const [album, n, data] of [
    ['A', PAGE + 1, [species]],
    ['B', 1, [species]],
    ['C', 1, [species]],
    ['D', 1, [species, species]],
    ['E', 1, [{ ...species, score: 0.6 }]],
  ] as const) {
    await run(
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ?1)
      INSERT INTO photos (id,content_hash,source,filename,album,subjects,model_provider,model_name,last_indexed,species)
      SELECT ?2 || i, 'hash'||?2||i,'local','a.jpg',?2,'[]','ollama','m','2026-01-01',?3 FROM n`,
      n,
      album,
      JSON.stringify(data)
    );
  }
  await run(
    "UPDATE albums SET owner_email = CASE WHEN name IN ('B','C') THEN 'other@example.com' ELSE ? END, shared_with = CASE WHEN name='B' THEN ? ELSE '[]' END",
    OWNER_TEST_EMAIL,
    JSON.stringify([OWNER_TEST_EMAIL])
  );
  const get = (q: string) => app.request('/wildlife?' + q, { headers: readHeaders(OWNER_TEST_EMAIL) }, env);
  type Result = { photos: { id: string; album: string }[]; next: Record<string, string> };
  const first = await (await get('')).json<Result>();
  expect(first.photos).toHaveLength(PAGE);
  const second = await (await get(new URLSearchParams(first.next).toString())).json<Result>();
  expect(second.photos.map((p) => p.album)).toEqual(['A', 'B']);
  expect(second.next).toBeNull();
  expect((await get('album=C')).status).toBe(404);
  expect((await (await get('album=B')).json<Result>()).photos).toHaveLength(1);
});
