#!/usr/bin/env node
// Lists the most used subject and tag words that no search word family or category covers yet.
// Use it to find spellings and synonyms to add to src/search/word-families.json or wildlife-synonyms.json.
// Usage (from worker/): npm run vocab-report [-- --local] [-- --limit 300]
// Read-only: one SELECT over photos (about one row read per photo).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vocabularyReport, vocabularySql } from './vocab-report-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const workerDir = resolve(here, '..');
const args = process.argv.slice(2);
const local = args.includes('--local');
const limitAt = args.indexOf('--limit');
const limit = limitAt >= 0 ? args[limitAt + 1] : 300;

const out = execFileSync(
  'npx',
  ['wrangler', 'd1', 'execute', 'DB', local ? '--local' : '--remote', '--json', '--command', vocabularySql(limit)],
  { cwd: workerDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }
);
const rows = JSON.parse(out)[0].results;
const read = (name) => JSON.parse(readFileSync(resolve(workerDir, 'src/search', name), 'utf8'));
const families = read('word-families.json');
const { covered, uncovered } = vocabularyReport(rows, read('wildlife-synonyms.json'), [...families.hard, ...families.soft]);

console.log(`${covered.length} of ${rows.length} top words are covered. Not covered, most used first:`);
for (const r of uncovered) console.log(`${String(r.n).padStart(7)}  ${r.v}`);
