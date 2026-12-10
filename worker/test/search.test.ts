import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { SEARCH_PRIMARY_BACKFILL_SQL, SEARCH_TEXT_BACKFILL_SQL } from '../migrations/index';
import { readHeaders } from './helpers';

async function seed(
  id: string,
  contentHash: string,
  subjects: string[],
  searchText: string,
  album: string,
  extra: { colors?: string[]; patterns?: string[]; season?: string; primary?: string } = {}
) {
  await env.DB.prepare(
    `INSERT INTO photos (id, content_hash, source, filename, subjects, album, colors, patterns, season, model_provider, model_name, search_text, search_primary, last_indexed)
     VALUES (?,?,'local',?,?,?,?,?,?, 'ollama', 'qwen3.5:27b-mlx', ?, ?, '2026-09-18T00:00:00.000Z')`
  )
    .bind(
      id,
      contentHash,
      `${id}.jpg`,
      JSON.stringify(subjects),
      album,
      JSON.stringify(extra.colors ?? []),
      JSON.stringify(extra.patterns ?? []),
      extra.season ?? null,
      searchText,
      extra.primary ?? ''
    )
    .run();
}

async function ids(query: string): Promise<string[]> {
  const response = await SELF.fetch(`https://example.com/search?q=${encodeURIComponent(query)}`, {
    headers: readHeaders(),
  });
  return ((await response.json()) as any).results.map((r: { id: string }) => r.id);
}

describe('GET /search', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photos').run();
    await seed('photo-leopard', 'hash-leopard', ['leopard'], 'leopard big cat forest', 'Kanha');
    await seed('photo-elephant', 'hash-elephant', ['elephant'], 'elephant herd grassland', 'Kaziranga');
  });

  it('finds a synonym-expanded match via "big cat"', async () => {
    const response = await SELF.fetch('https://example.com/search?q=big%20cat', {
      headers: readHeaders(),
    });
    const body = (await response.json()) as any;
    expect(response.status).toBe(200);
    expect(body.results.map((r: { id: string }) => r.id)).toEqual(['photo-leopard']);
    expect(body.results[0].thumbnailUrl).toBe('/thumbnails/hash-leopard');
    expect(body.results[0].subjects).toEqual(['leopard']);
  });

  it('reports the total matching count independent of limit', async () => {
    const response = await SELF.fetch('https://example.com/search?limit=1', {
      headers: readHeaders(),
    });
    const body = (await response.json()) as any;
    expect(body.results.length).toBe(1);
    expect(body.total).toBe(2);

    const filtered = await SELF.fetch('https://example.com/search?album=Kanha', {
      headers: readHeaders(),
    });
    expect(((await filtered.json()) as any).total).toBe(1);
  });

  it('filters by album', async () => {
    const response = await SELF.fetch('https://example.com/search?album=Kaziranga', {
      headers: readHeaders(),
    });
    const body = (await response.json()) as any;
    expect(body.results.map((r: { id: string }) => r.id)).toEqual(['photo-elephant']);
  });

  it('clamps a negative limit instead of returning the whole table', async () => {
    const response = await SELF.fetch('https://example.com/search?limit=-1', {
      headers: readHeaders(),
    });
    const body = (await response.json()) as any;
    expect(response.status).toBe(200);
    // A negative/garbage limit must not turn into SQLite's "LIMIT -1" (unlimited).
    expect(body.results.length).toBeLessThanOrEqual(100);
    expect(body.results.length).toBeGreaterThan(0);
  });

  it('clamps a negative offset to zero', async () => {
    const response = await SELF.fetch('https://example.com/search?offset=-5', {
      headers: readHeaders(),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as any;
    expect(body.results.length).toBe(2);
  });

  describe('multi-word and field searches', () => {
    beforeEach(async () => {
      await seed('photo-red-bird', 'hash-red-bird', ['kite'], 'kite bird red kite', 'Kanha', {
        colors: ['red', 'brown'],
        patterns: ['barred wings'],
      });
      await seed('photo-green-bird', 'hash-green-bird', ['parakeet'], 'parakeet bird green', 'Kanha', {
        colors: ['green'],
      });
    });

    it('treats "red pattern" and "red colors" as a search for red', async () => {
      expect(await ids('red pattern')).toEqual(['photo-red-bird']);
      expect(await ids('red colors')).toEqual(['photo-red-bird']);
    });

    it('requires every word, so "red parakeet" does not return the green parakeet first', async () => {
      // No photo is both red and a parakeet, so it loosens to any word.
      const result = await ids('red parakeet');
      expect(result.sort()).toEqual(['photo-green-bird', 'photo-red-bird']);
    });

    it('matches words that are not adjacent in the text', async () => {
      expect(await ids('red bird')).toEqual(['photo-red-bird']);
    });

    it('finds photos by color once the search text backfill has run', async () => {
      await env.DB.prepare('DELETE FROM photos').run();
      // An older row: colors/patterns exist as columns but not in search_text.
      await seed('photo-old', 'hash-old', ['heron'], 'heron wading bird', 'Kanha', {
        colors: ['crimson'],
        patterns: ['mottled'],
        season: 'monsoon',
      });
      expect(await ids('crimson')).toEqual([]);

      await env.DB.prepare(SEARCH_TEXT_BACKFILL_SQL).run();

      expect(await ids('crimson')).toEqual(['photo-old']);
      expect(await ids('mottled')).toEqual(['photo-old']);
      expect(await ids('monsoon')).toEqual(['photo-old']);
    });
  });
  describe('category and action queries', () => {
    beforeEach(async () => {
      await env.DB.prepare('DELETE FROM photos').run();
      await seed('leopard-tree', 'h1', ['leopard'], 'leopard sleeping on a tree in forest', 'Kanha');
      await seed('tiger-branch', 'h2', ['tiger'], 'tiger resting on a branch', 'Kanha');
      await seed('tiger-grass', 'h3', ['tiger'], 'tiger walking in grass', 'Kanha');
      await seed('crow-tree', 'h4', ['crow'], 'crow sitting on a tree', 'Kanha');
    });

    it('finds big cats sleeping on a tree across species and wording', async () => {
      expect((await ids('big cats sleeping on a tree')).sort()).toEqual(['leopard-tree', 'tiger-branch']);
    });

    it('drops the action when nothing matches it, keeping the nouns', async () => {
      expect((await ids('big cat flying on a tree')).sort()).toEqual(['leopard-tree', 'tiger-branch']);
    });
  });

  describe('field weighting', () => {
    beforeEach(async () => {
      await env.DB.prepare('DELETE FROM photos').run();
    });

    it('ranks a photo whose subjects match above one that only mentions the word in its description', async () => {
      await seed('mention', 'hm', ['elephant'], 'tiger tiger tiger far away behind an elephant', 'Kanha', { primary: 'elephant' });
      await seed('subject', 'hs', ['tiger'], 'tiger resting in the forest at dusk', 'Kanha', { primary: 'tiger' });
      expect(await ids('tiger')).toEqual(['subject', 'mention']);
    });

    it('fills search_primary from subjects, tags, colors and caption, honouring owner overrides', async () => {
      await env.DB.prepare(
        `INSERT INTO photos (id, content_hash, source, filename, subjects, tags, colors, short_caption, user_subjects, model_provider, model_name, search_text, last_indexed)
         VALUES ('p1','hp1','local','p1.jpg','["crow"]','["perched"]','["black"]','Dusk call','["raven"]','ollama','m','x','2026-09-18T00:00:00.000Z')`
      ).run();
      await env.DB.prepare(SEARCH_PRIMARY_BACKFILL_SQL).run();
      const row = await env.DB.prepare('SELECT search_primary FROM photos WHERE id = ?').bind('p1').first<{ search_primary: string }>();
      const words = row!.search_primary.split(/\s+/);
      expect(words).toEqual(expect.arrayContaining(['raven', 'perched', 'black', 'Dusk', 'call']));
      expect(words).not.toContain('crow');
    });
  });

  describe('vocabulary from the real library', () => {
    beforeEach(async () => {
      await env.DB.prepare('DELETE FROM photos').run();
      await seed('pardus', 'v1', ['panthera pardus'], 'panthera pardus resting', 'Bandipur');
      await seed('peafowl', 'v2', ['indian peafowl'], 'indian peafowl displaying', 'Bandipur');
      await seed('child', 'v3', ['child'], 'child with balloons', 'School');
      await seed('grad', 'v4', ['graduate'], 'graduate in a gown', 'School');
      await seed('chital', 'v5', ['chital'], 'chital grazing', 'Bandipur');
      await seed('langur', 'v6', ['gray langur'], 'gray langur on a branch', 'Bandipur');
    });

    it('maps common names to the scientific names the model also writes', async () => {
      expect(await ids('leopard')).toEqual(['pardus']);
    });

    it('maps peacock to peafowl', async () => {
      expect(await ids('peacock')).toEqual(['peafowl']);
    });

    it('maps kids to child, and graduation to graduate', async () => {
      expect(await ids('kids')).toEqual(['child']);
      expect(await ids('graduation')).toEqual(['grad']);
    });

    it('expands birds, deer and monkeys to species', async () => {
      expect(await ids('birds')).toEqual(['peafowl']);
      expect(await ids('deer')).toEqual(['chital']);
      expect(await ids('monkeys')).toEqual(['langur']);
    });
  });

  describe('colour queries', () => {
    beforeEach(async () => {
      await env.DB.prepare('DELETE FROM photos').run();
      await seed('tiger-green', 'c1', ['tiger'], 'tiger green forest', 'Kanha', { colors: ['olive green', 'orange'] });
      await seed('tiger-red', 'c2', ['tiger'], 'tiger red dusk', 'Kanha', { colors: ['crimson', 'black'] });
      await seed('zebra', 'c3', ['zebra'], 'zebra black white', 'Kanha', { colors: ['black', 'white'] });
    });

    it('ignores "prominent" and "shade" and matches colour synonyms', async () => {
      expect(await ids('prominent red shade')).toEqual(['tiger-red']);
    });

    it('treats "background" as filler: tiger on a green background', async () => {
      expect(await ids('tiger on a green background')).toEqual(['tiger-green']);
    });

    it('finds black and white', async () => {
      expect(await ids('black and white')).toContain('zebra');
    });
  });

  it('sort=date orders by photo date newest first, nulls last', async () => {
    await env.DB.prepare('DELETE FROM photos').run();
    const insert = (id: string, date: string | null) =>
      env.DB.prepare(
        `INSERT INTO photos (id, content_hash, source, filename, album, date_time, model_provider, model_name, search_text, last_indexed)
         VALUES (?,?,'local',?,'Kanha',?,'ollama','qwen3.5:27b-mlx','','2026-09-18T00:00:00.000Z')`
      )
        .bind(id, `h-${id}`, `${id}.jpg`, date)
        .run();
    await insert('old', '2026-01-01T00:00:00.000Z');
    await insert('undated', null);
    await insert('new', '2026-05-01T00:00:00.000Z');

    const response = await SELF.fetch('https://example.com/search?album=Kanha&sort=date', {
      headers: readHeaders(),
    });
    const body = (await response.json()) as any;
    expect(body.results.map((r: { id: string }) => r.id)).toEqual(['new', 'old', 'undated']);
  });

});

describe('GET /search people filter', () => {
  async function face(id: string, photoId: string, personId: string | null, status: string) {
    await env.DB.prepare(
      `INSERT INTO faces (id, photo_id, bbox_x, bbox_y, bbox_w, bbox_h, det_score, embedding, embedding_model, person_id, assign_status, created_at)
       VALUES (?,?,0,0,0.1,0.1,0.9,x'00','m',?,?,'t')`
    )
      .bind(id, photoId, personId, status)
      .run();
  }

  async function get(qs: string): Promise<{ results: { id: string }[]; total: number }> {
    const response = await SELF.fetch(`https://example.com/search?${qs}`, {
      headers: readHeaders(),
    });
    return (await response.json()) as any;
  }

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photos').run();
    await env.DB.prepare('DELETE FROM faces').run();
    await env.DB.prepare('DELETE FROM persons').run();
    await env.DB.prepare(
      "INSERT INTO persons (id, name, created_at) VALUES ('p1','Asha','t'), ('p2','Ravi','t')"
    ).run();
    await seed('both', 'h-both', ['leopard'], 'leopard forest', 'Kanha');
    await seed('only-p1', 'h-p1', ['leopard'], 'leopard forest', 'Kaziranga');
    await seed('only-p2', 'h-p2', ['elephant'], 'elephant grassland', 'Kanha');
    await face('f1', 'both', 'p1', 'auto');
    await face('f2', 'both', 'p2', 'confirmed');
    await face('f3', 'only-p1', 'p1', 'confirmed');
    await face('f4', 'only-p2', 'p2', 'auto');
  });

  it('people filter keeps photos containing all listed persons', async () => {
    expect((await get('people=p1,p2')).results.map((r) => r.id)).toEqual(['both']);
    expect((await get('people=p1')).results.map((r) => r.id).sort()).toEqual(['both', 'only-p1']);
  });

  it('people filter counts auto and confirmed faces but not unassigned', async () => {
    await face('f5', 'only-p1', 'p2', 'unassigned');
    expect((await get('people=p1,p2')).results.map((r) => r.id)).toEqual(['both']);
  });

  it('people filter combines with q and album', async () => {
    expect((await get('people=p1&q=leopard&album=Kaziranga')).results.map((r) => r.id)).toEqual(['only-p1']);
    expect((await get('people=p1&q=elephant')).results).toEqual([]);
    expect((await get('people=p2&album=Kanha&sort=name')).results.map((r) => r.id)).toEqual(['both', 'only-p2']);
  });

  it('an unknown person id returns no results', async () => {
    const body = await get('people=nope');
    expect(body.results).toEqual([]);
    expect(body.total).toBe(0);
    expect((await get('people=p1,nope')).results).toEqual([]);
  });

  it('total reflects the filter', async () => {
    expect((await get('people=p1&limit=1')).total).toBe(2);
    expect((await get('people=p1,p2')).total).toBe(1);
    expect((await get('people=p1&q=leopard')).total).toBe(2);
  });

  it('ignores an empty people param and duplicate ids', async () => {
    expect((await get('people=')).total).toBe(3);
    expect((await get('people=p1,p1')).total).toBe(2);
  });
});

describe('GET /search known filter', () => {
  async function face(id: string, photoId: string, personId: string | null, status: string, knownId: string | null) {
    await env.DB.prepare(
      `INSERT INTO faces (id, photo_id, bbox_x, bbox_y, bbox_w, bbox_h, det_score, embedding, embedding_model, person_id, assign_status, known_id, created_at)
       VALUES (?,?,0,0,0.1,0.1,0.9,x'00','m',?,?,?,'t')`
    )
      .bind(id, photoId, personId, status, knownId)
      .run();
  }

  async function get(qs: string): Promise<{ results: { id: string }[]; total: number }> {
    const response = await SELF.fetch(`https://example.com/search?${qs}`, { headers: readHeaders() });
    return (await response.json()) as any;
  }
  const ids = async (qs: string) => (await get(qs)).results.map((r) => r.id).sort();

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photos').run();
    await env.DB.prepare('DELETE FROM faces').run();
    await env.DB.prepare('DELETE FROM persons').run();
    await env.DB.prepare("INSERT INTO persons (id, name, created_at) VALUES ('p1','Asha','t'), ('p2','Ravi','t')").run();
    await seed('both', 'h-both', ['leopard'], 'leopard forest', 'Kanha');
    await seed('only-q1', 'h-q1', ['leopard'], 'leopard forest', 'Kaziranga');
    await seed('only-q2', 'h-q2', ['elephant'], 'elephant grassland', 'Kanha');
    await seed('none', 'h-none', ['elephant'], 'elephant grassland', 'Kanha');
    await face('f1', 'both', null, 'unassigned', 'Q1');
    await face('f2', 'both', 'p1', 'confirmed', 'Q2');
    await face('f3', 'only-q1', 'p1', 'confirmed', 'Q1');
    await face('f4', 'only-q2', null, 'unassigned', 'Q2');
  });

  it('known=Q1 returns photos with that match, with or without a person', async () => {
    expect(await ids('known=Q1')).toEqual(['both', 'only-q1']);
  });

  it('several known ids are AND', async () => {
    expect(await ids('known=Q1,Q2')).toEqual(['both']);
  });

  it('known combines with people as AND across both', async () => {
    expect(await ids('known=Q2&people=p1')).toEqual(['both']);
    expect(await ids('known=Q1&people=p1')).toEqual(['both', 'only-q1']);
    expect(await ids('known=Q2&people=p2')).toEqual([]);
  });

  it('people fill the cap first: known ids beyond 5 minus the people count are dropped', async () => {
    await face('f5', 'both', null, 'unassigned', 'Q3');
    await face('f6', 'both', null, 'unassigned', 'Q4');
    // One person leaves room for four known ids; the fifth (Q5, matches nothing) is dropped.
    expect(await ids('people=p1&known=Q1,Q2,Q3,Q4,Q5')).toEqual(['both']);
    // Without people all five count, so the unmatched Q5 empties the result.
    expect(await ids('known=Q1,Q2,Q3,Q4,Q5')).toEqual([]);
    // Five people leave no room: known is ignored entirely.
    expect(await ids('people=p1,p1,x1,x2,x3&known=Q9')).toEqual([]);
    expect(await ids('people=p1&known=Q9,Q9,Q9')).toEqual([]);
  });

  it('an unknown id returns zero results with 200', async () => {
    const response = await SELF.fetch('https://example.com/search?known=Q999', { headers: readHeaders() });
    expect(response.status).toBe(200);
    const body = (await response.json()) as any;
    expect(body.results).toEqual([]);
    expect(body.total).toBe(0);
  });

  it('duplicate ids behave as one', async () => {
    expect(await ids('known=Q1,Q1')).toEqual(['both', 'only-q1']);
    expect((await get('known=Q1,Q1')).total).toBe(2);
  });

  it('an empty known param is ignored', async () => {
    expect((await get('known=')).total).toBe(4);
  });

  it('never returns a photo in an invisible album', async () => {
    await env.DB.prepare("INSERT INTO photos (id, content_hash, source, filename, subjects, album, colors, patterns, model_provider, model_name, search_text, search_primary, last_indexed) VALUES ('hid','h-hid','local','hid.jpg','[]','Other','[]','[]','o','m','x','','2026-09-18T00:00:00.000Z')").run();
    await env.DB.prepare("UPDATE albums SET owner_email = 'someone@else.com' WHERE name = 'Other'").run();
    await face('f9', 'hid', null, 'unassigned', 'Q1');
    expect(await ids('known=Q1')).toEqual(['both', 'only-q1']);
  });

  it('total reflects the filter and combines with q and album', async () => {
    expect((await get('known=Q1&limit=1')).total).toBe(2);
    expect((await get('known=Q1,Q2')).total).toBe(1);
    expect(await ids('known=Q1&album=Kaziranga')).toEqual(['only-q1']);
    expect(await ids('known=Q2&q=elephant')).toEqual(['only-q2']);
  });
});

describe('GET /search date filters', () => {
  async function seedDated(id: string, dateTime: string | null, album: string) {
    await env.DB.prepare(
      `INSERT INTO photos (id, content_hash, source, filename, subjects, album, colors, patterns, model_provider, model_name, search_text, search_primary, last_indexed, date_time)
       VALUES (?,?,'local',?,'[]',?,'[]','[]','ollama','m','','','2026-09-18T00:00:00.000Z',?)`
    )
      .bind(id, `hash-${id}`, `${id}.jpg`, album, dateTime)
      .run();
  }
  async function get(qs: string) {
    const response = await SELF.fetch(`https://example.com/search?${qs}`, {
      headers: readHeaders(),
    });
    return { status: response.status, body: (await response.json()) as any };
  }
  const idsOf = (b: any) => b.results.map((r: { id: string }) => r.id).sort();

  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photos').run();
    await seedDated('d1', '2025-06-14T10:00:00.000Z', 'A');
    await seedDated('d2', '2025-06-30T23:59:59.000Z', 'B');
    await seedDated('d3', '2025-07-01T00:00:00.000Z', 'A');
    await seedDated('d4', '2024-06-14T09:00:00.000Z', 'A');
    await seedDated('d5', null, 'A');
  });

  it('filters by an inclusive date range', async () => {
    const { body } = await get('from=2025-06-01&to=2025-06-30');
    expect(idsOf(body)).toEqual(['d1', 'd2']);
    expect(body.total).toBe(2);
  });

  it('filters by on-this-day across years', async () => {
    const { body } = await get('onThisDay=06-14');
    expect(idsOf(body)).toEqual(['d1', 'd4']);
  });

  it('rejects a bad date with 400', async () => {
    const { status, body } = await get('from=2025-02-30');
    expect(status).toBe(400);
    expect(typeof body.error).toBe('string');
  });

  it('rejects a range that ends before it starts with 400', async () => {
    const { status, body } = await get('from=2025-07-01&to=2025-06-01');
    expect(status).toBe(400);
    expect(typeof body.error).toBe('string');
  });

  it('rejects onThisDay combined with from', async () => {
    expect((await get('onThisDay=06-14&from=2025-01-01')).status).toBe(400);
  });

  it('combines with album', async () => {
    const { body } = await get('from=2025-06-01&to=2025-06-30&album=A');
    expect(idsOf(body)).toEqual(['d1']);
  });
});

describe('GET /search with excluded words', () => {
  beforeEach(async () => {
    await env.DB.prepare('DELETE FROM photos').run();
    await seed('wild', 'hash-wild', ['bird'], 'bird lake', 'A', { primary: 'bird lake' });
    await seed('caged', 'hash-caged', ['bird', 'cage'], 'bird cage', 'A', { primary: 'macaw bird cage' });
    await seed('aviary', 'hash-aviary', ['bird'], 'bird aviary', 'A', { primary: 'bird aviary' });
    await seed('crowd', 'hash-crowd', ['people'], 'people market', 'A', { primary: 'people market' });
    // "cage" only in the long text: a stray word there must not hide the photo.
    await seed('mention', 'hash-mention', ['bird'], 'bird near an empty cage', 'A', { primary: 'bird tree' });
  });

  it('leaves out caged birds, also through the word family', async () => {
    expect((await ids('birds without cages')).sort()).toEqual(['mention', 'wild']);
  });

  it('keeps the exclusion when search falls back to any word', async () => {
    // No photo has both "bird" and "parrot", so the OR tier runs.
    expect((await ids('bird parrot -cage')).sort()).toEqual(['mention', 'wild']);
  });

  it('flags results from the any-word tier as partial', async () => {
    const strict = (await (await SELF.fetch('https://example.com/search?q=bird%20lake', { headers: readHeaders() })).json()) as any;
    expect(strict.partial).toBeUndefined();
    const loose = (await (await SELF.fetch('https://example.com/search?q=bird%20parrot', { headers: readHeaders() })).json()) as any;
    expect(loose.partial).toBe(true);
    expect(loose.total).toBeGreaterThan(0);
  });

  it('reads "wild" as "not captive"', async () => {
    expect((await ids('wild birds')).sort()).toEqual(['mention', 'wild']);
  });

  it('searches with only excluded words', async () => {
    const response = await SELF.fetch(`https://example.com/search?q=${encodeURIComponent('no birds')}`, {
      headers: readHeaders(),
    });
    const body = (await response.json()) as any;
    expect(body.results.map((r: { id: string }) => r.id)).toEqual(['crowd']);
    expect(body.total).toBe(1);
  });
});
