// @ts-expect-error: a plain .mjs script with no type declarations.
import { bump, compare, problems, readVersion, withVersion, writeVersion } from '../scripts/version-lib.mjs';
import { describe, expect, it } from 'vitest';

describe('version-lib', () => {
  it('bumps each part and resets the lower parts', () => {
    expect(bump('1.2.3', 'patch')).toBe('1.2.4');
    expect(bump('1.2.3', 'minor')).toBe('1.3.0');
    expect(bump('1.2.3', 'major')).toBe('2.0.0');
    expect(() => bump('1.2.3', 'beta')).toThrow();
    expect(() => bump('1.2', 'patch')).toThrow();
  });

  it('compares by number, not by text', () => {
    expect(compare('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compare('1.0.0', '1.0.0')).toBe(0);
    expect(compare('0.9.9', '1.0.0')).toBeLessThan(0);
  });

  it('reads and writes a package.json and keeps its formatting', () => {
    const text = '{\n  "name": "x",\n  "version": "1.0.0",\n  "private": true\n}\n';
    expect(readVersion('package.json', text)).toBe('1.0.0');
    expect(writeVersion('package.json', text, '1.1.0')).toBe(text.replace('1.0.0', '1.1.0'));
  });

  it('adds a missing version after "name"', () => {
    const out = writeVersion('worker/package.json', '{\n  "name": "w",\n  "private": true\n}\n', '2.0.0');
    expect(Object.keys(JSON.parse(out))).toEqual(['name', 'version', 'private']);
    expect(Object.keys(withVersion({ a: 1 }, '1.0.0'))).toEqual(['a', 'version']);
  });

  it('reads and writes MARKETING_VERSION in project.yml', () => {
    const yml = 'settings:\n  base:\n    MARKETING_VERSION: "1.0.0"\n    CURRENT_PROJECT_VERSION: $(MARKETING_VERSION)\n';
    expect(readVersion('ios/PixdeX/project.yml', yml)).toBe('1.0.0');
    const out = writeVersion('ios/PixdeX/project.yml', yml, '1.2.0');
    expect(out).toContain('MARKETING_VERSION: "1.2.0"');
    expect(out).toContain('CURRENT_PROJECT_VERSION: $(MARKETING_VERSION)');
  });

  it('finds copies that differ and a version that is not above main', () => {
    const files = { 'agent/package.json': '1.1.0', 'ios/PixdeX/project.yml': '1.0.0' };
    const list = problems({ root: '1.1.0', files, base: '1.1.0' });
    expect(list).toHaveLength(2);
    expect(list[0]).toMatch(/project\.yml has 1\.0\.0/);
    expect(list[1]).toMatch(/main has 1\.1\.0/);
    expect(problems({ root: '1.2.0', files: { 'agent/package.json': '1.2.0' }, base: '1.1.0' })).toEqual([]);
    expect(problems({ root: '1.0.0', files: {}, base: null })).toEqual([]);
    expect(problems({ root: 'x', files: {}, base: null })[0]).toMatch(/not a version/);
  });
});
