import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('parses a valid environment', () => {
    const config = loadConfig({
      CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev',
      INGEST_TOKEN: 'secret-token',
    });
    expect(config.CLOUDFLARE_API_BASE_URL).toBe('https://example.workers.dev');
    expect(config.INGEST_TOKEN).toBe('secret-token');
    expect(config.OLLAMA_BASE_URL).toBe('http://localhost:11434');
    expect(config.OLLAMA_MODEL).toBe('qwen3.5:27b-mlx');
  });

  it('throws when a required variable is missing', () => {
    expect(() => loadConfig({})).toThrow(/Invalid agent configuration/);
  });

  it('respects an explicit OLLAMA_MODEL override', () => {
    const config = loadConfig({
      CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev',
      INGEST_TOKEN: 'secret-token',
      OLLAMA_MODEL: 'some-other-model',
    });
    expect(config.OLLAMA_MODEL).toBe('some-other-model');
  });

  it('defaults ORIGINALS_PORT to 8787 and leaves ORIGINALS_TOKEN unset', () => {
    const config = loadConfig({
      CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev',
      INGEST_TOKEN: 'secret-token',
    });
    expect(config.ORIGINALS_PORT).toBe(8787);
    expect(config.ORIGINALS_TOKEN).toBeUndefined();
  });

  it('respects explicit ORIGINALS_PORT and ORIGINALS_TOKEN overrides', () => {
    const config = loadConfig({
      CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev',
      INGEST_TOKEN: 'secret-token',
      ORIGINALS_PORT: '9000',
      ORIGINALS_TOKEN: 'originals-secret',
    });
    expect(config.ORIGINALS_PORT).toBe(9000);
    expect(config.ORIGINALS_TOKEN).toBe('originals-secret');
  });

  it('leaves READ_TOKEN unset by default and respects an explicit override', () => {
    const withoutToken = loadConfig({
      CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev',
      INGEST_TOKEN: 'secret-token',
    });
    expect(withoutToken.READ_TOKEN).toBeUndefined();

    const withToken = loadConfig({
      CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev',
      INGEST_TOKEN: 'secret-token',
      READ_TOKEN: 'read-secret',
    });
    expect(withToken.READ_TOKEN).toBe('read-secret');
  });

  it('leaves OWNER_EMAIL unset by default and respects an explicit override', () => {
    const base = { CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev', INGEST_TOKEN: 'secret-token' };
    expect(loadConfig(base).OWNER_EMAIL).toBeUndefined();
    expect(loadConfig({ ...base, OWNER_EMAIL: 'owner@example.com' }).OWNER_EMAIL).toBe('owner@example.com');
  });

  it('accepts and omits FACE_SIDECAR_URL', () => {
    const base = { CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev', INGEST_TOKEN: 't' };
    expect(loadConfig(base).FACE_SIDECAR_URL).toBeUndefined();
    expect(loadConfig({ ...base, FACE_SIDECAR_URL: 'http://127.0.0.1:8799' }).FACE_SIDECAR_URL).toBe(
      'http://127.0.0.1:8799'
    );
    expect(() => loadConfig({ ...base, FACE_SIDECAR_URL: 'nope' })).toThrow();
    for (const ok of ['http://localhost:8799', 'http://[::1]:8799']) {
      expect(loadConfig({ ...base, FACE_SIDECAR_URL: ok }).FACE_SIDECAR_URL).toBe(ok);
    }
    expect(() => loadConfig({ ...base, FACE_SIDECAR_URL: 'http://192.168.1.5:8799' })).toThrow(/loopback/);
  });

  it('accepts and omits SPECIES_SIDECAR_URL, loopback only', () => {
    const base = { CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev', INGEST_TOKEN: 't' };
    expect(loadConfig(base).SPECIES_SIDECAR_URL).toBeUndefined();
    expect(loadConfig({ ...base, SPECIES_SIDECAR_URL: 'http://127.0.0.1:8800' }).SPECIES_SIDECAR_URL).toBe('http://127.0.0.1:8800');
    expect(() => loadConfig({ ...base, SPECIES_SIDECAR_URL: 'http://192.168.1.5:8800' })).toThrow(/loopback/);
  });
});

describe('loadConfig parallel settings', () => {
  const base = { CLOUDFLARE_API_BASE_URL: 'https://example.workers.dev', INGEST_TOKEN: 'secret-token' };

  it('reads INDEX_PARALLEL and OLLAMA_TIMEOUT_SECONDS as numbers, unset by default', () => {
    expect(loadConfig(base).INDEX_PARALLEL).toBeUndefined();
    expect(loadConfig(base).OLLAMA_TIMEOUT_SECONDS).toBeUndefined();
    const config = loadConfig({ ...base, INDEX_PARALLEL: '4', OLLAMA_TIMEOUT_SECONDS: '900' });
    expect([config.INDEX_PARALLEL, config.OLLAMA_TIMEOUT_SECONDS]).toEqual([4, 900]);
  });

  it.each(['0', '9', '2.5', 'abc'])('refuses INDEX_PARALLEL=%s', (value) => {
    expect(() => loadConfig({ ...base, INDEX_PARALLEL: value })).toThrow('INDEX_PARALLEL');
  });
});
