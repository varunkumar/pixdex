#!/usr/bin/env node
// npm run bump -- patch|minor|major   raise the version and copy it to every file
// npm run bump -- sync                copy the root version to every file
// node scripts/version.mjs check      pre-commit: the staged copies agree, and the version is above main's
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { COPIES, bump, problems, readVersion, withVersion, writeVersion } from './version-lib.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const gitOr = (fallback, ...args) => {
  try {
    return git(...args);
  } catch {
    return fallback;
  }
};

function setEverywhere(version) {
  for (const path of ['package.json', ...COPIES]) {
    writeFileSync(path, writeVersion(path, readFileSync(path, 'utf8'), version));
  }
  // npm also stores the root package version in each lockfile.
  for (const lock of ['package-lock.json', 'agent/package-lock.json', 'worker/package-lock.json']) {
    const json = withVersion(JSON.parse(readFileSync(lock, 'utf8')), version);
    if (json.packages?.['']) json.packages[''] = withVersion(json.packages[''], version);
    writeFileSync(lock, JSON.stringify(json, null, 2) + '\n');
  }
}

function check() {
  const staged = (path) => gitOr(null, 'show', `:${path}`);
  const root = readVersion('package.json', staged('package.json') ?? '{}');
  const files = Object.fromEntries(COPIES.map((p) => [p, staged(p) === null ? undefined : readVersion(p, staged(p))]));
  // Compare with main where this branch starts. On main itself, or with no origin/main, there is nothing to compare.
  const branch = gitOr('', 'rev-parse', '--abbrev-ref', 'HEAD');
  const start = branch === 'main' ? '' : gitOr('', 'merge-base', 'HEAD', 'origin/main');
  const baseText = start ? gitOr(null, 'show', `${start}:package.json`) : null;
  const base = baseText ? readVersion('package.json', baseText) : null;
  const list = problems({ root, files, base });
  for (const p of list) console.error(`pre-commit: version: ${p}`);
  process.exit(list.length ? 1 : 0);
}

process.chdir(git('rev-parse', '--show-toplevel'));
const arg = process.argv[2];
if (arg === 'check') check();
else if (arg === 'sync') setEverywhere(JSON.parse(readFileSync('package.json', 'utf8')).version);
else if (['major', 'minor', 'patch'].includes(arg)) {
  const next = bump(JSON.parse(readFileSync('package.json', 'utf8')).version, arg);
  setEverywhere(next);
  console.log(next);
} else {
  console.error('usage: npm run bump -- patch|minor|major|sync');
  process.exit(1);
}
