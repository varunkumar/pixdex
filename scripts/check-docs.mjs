#!/usr/bin/env node
// Checks the living docs against docs/style.md. Usage: node scripts/check-docs.mjs [files]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const MAX_PROSE = 120;
const MAX_ROW = 300;
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();

const maxWords = (file) => {
  if (file === 'AGENTS.md') return 2000;
  if (file === 'README.md') return 800;
  return file.startsWith('docs/agents/') ? 1600 : 1500;
};

const listed = process.argv.length > 2
  ? process.argv.slice(2).map((file) => relative(root, resolve(file)))
  : execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.md'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
const files = listed.filter((file) => !/^(docs\/superpowers|graphify-out)\//.test(file) && existsSync(resolve(root, file)));

// Lines outside fenced code blocks, with their line numbers.
const proseLines = (text) => {
  const out = [];
  let fence = null;
  text.split('\n').forEach((line, index) => {
    const mark = line.match(/^\s*(```+|~~~+)/)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark.startsWith(fence)) fence = null;
    else if (!fence) out.push([index + 1, line]);
  });
  return out;
};

const anchorCache = new Map();
const anchors = (path) => {
  if (!anchorCache.has(path)) {
    const seen = new Map();
    const set = new Set();
    for (const [, line] of proseLines(readFileSync(path, 'utf8'))) {
      const heading = line.match(/^#{1,6}\s+(.*)$/)?.[1];
      if (heading === undefined) continue;
      const slug = heading.trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');
      const count = seen.get(slug) ?? 0;
      seen.set(slug, count + 1);
      set.add(count ? `${slug}-${count}` : slug);
    }
    anchorCache.set(path, set);
  }
  return anchorCache.get(path);
};

const errors = [];
for (const file of files) {
  const path = resolve(root, file);
  const text = readFileSync(path, 'utf8');
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words > maxWords(file)) errors.push(`${file}: ${words} words, the limit is ${maxWords(file)}`);
  if (text.includes('\u2014')) errors.push(`${file}: contains an em dash`);
  for (const [number, line] of proseLines(text)) {
    const visible = line.replace(/\]\([^)]*\)/g, ']');
    const limit = line.startsWith('|') ? MAX_ROW : MAX_PROSE;
    if (!line.trimStart().startsWith('<') && !line.startsWith('[!') && visible.length > limit) {
      errors.push(`${file}:${number}: ${visible.length} characters, the limit is ${limit}`);
    }
    const bare = line.replace(/`[^`]*`/g, '');
    for (const [, target] of bare.matchAll(/(?:\]\(|(?:src|href|srcset)=")([^)"\s]+)/g)) {
      if (/^[a-z]+:/i.test(target)) continue;
      const [to, anchor] = target.split('#');
      const dest = to ? resolve(dirname(path), to) : path;
      if (!existsSync(dest)) errors.push(`${file}:${number}: broken link ${target}`);
      else if (anchor && dest.endsWith('.md') && !anchors(dest).has(anchor)) {
        errors.push(`${file}:${number}: no heading for ${target}`);
      }
    }
  }
}

if (errors.length) {
  console.error(`${errors.join('\n')}\n${errors.length} problem(s). See docs/style.md.`);
  process.exit(1);
}
console.log(`Docs check passed (${files.length} files).`);
