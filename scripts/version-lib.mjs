// One version for the web app, Worker, agent and iPhone app. The root package.json holds it; the other files copy it.
// Pure functions only: scripts/version.mjs does the file and git work.

export const COPIES = ['agent/package.json', 'worker/package.json', 'ios/PixdeX/project.yml'];

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export function parse(version) {
  const m = SEMVER.exec(String(version ?? '').trim());
  if (!m) throw new Error(`not a version (MAJOR.MINOR.PATCH): ${version}`);
  return m.slice(1).map(Number);
}

/** Negative when a < b, 0 when equal, positive when a > b. */
export function compare(a, b) {
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

export function bump(version, part) {
  const [major, minor, patch] = parse(version);
  if (part === 'major') return `${major + 1}.0.0`;
  if (part === 'minor') return `${major}.${minor + 1}.0`;
  if (part === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`part must be major, minor or patch, not ${part}`);
}

/** A copy of a package.json or lockfile object with "version" set. A new key goes after "name", where npm puts it. */
export function withVersion(json, version) {
  if (json.version !== undefined || !('name' in json)) return { ...json, version };
  const ordered = {};
  for (const [k, v] of Object.entries(json)) {
    ordered[k] = v;
    if (k === 'name') ordered.version = version;
  }
  return ordered;
}

/** The version that a file holds: "version" in a package.json, MARKETING_VERSION in project.yml. */
export function readVersion(path, text) {
  if (path.endsWith('.json')) return JSON.parse(text).version;
  const m = /^\s*MARKETING_VERSION:\s*"?([^"\s]+)"?\s*$/m.exec(text);
  return m?.[1];
}

/** The file text with its version set. A package.json keeps its key order and formatting. */
export function writeVersion(path, text, version) {
  if (path.endsWith('.json')) {
    const json = JSON.parse(text);
    if (json.version === undefined) return JSON.stringify(withVersion(json, version), null, 2) + '\n';
    return text.replace(/^(\s*"version":\s*")[^"]*(")/m, `$1${version}$2`);
  }
  if (!/^\s*MARKETING_VERSION:/m.test(text)) throw new Error(`${path} has no MARKETING_VERSION`);
  return text.replace(/^(\s*MARKETING_VERSION:\s*)"?[^"\s]+"?/m, `$1"${version}"`);
}

/**
 * The problems with a set of versions, as messages. `files` maps a path to its version (undefined when the file is
 * missing). `base` is the version on main where the branch starts, or null when there is nothing to compare with.
 */
export function problems({ root, files, base }) {
  const out = [];
  try {
    parse(root);
  } catch (e) {
    return [`package.json: ${e.message}`];
  }
  for (const [path, v] of Object.entries(files)) {
    if (v !== undefined && v !== root) out.push(`${path} has ${v}, package.json has ${root}. Run: npm run bump -- sync`);
  }
  if (base && compare(root, base) <= 0) {
    out.push(`the version is ${root}, main has ${base}. Each pull request bumps it once: npm run bump -- patch|minor|major`);
  }
  return out;
}
