import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHOTOS_PROFILE } from '../src/google/auth';
import { runIndexGooglePhotos, type RunGooglePhotosDeps } from '../src/googlePhotosCli';

const config = { OWNER_EMAIL: 'owner@example.com' } as any;
const session = { id: 's1', pickerUri: 'https://photos.example/pick', pollMs: 1, timeoutMs: 10 };
const clean = { total: 1, indexed: 1, skipped: 0, failed: 0 };

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'gphotos-cli-'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

function setup(overrides: Partial<RunGooglePhotosDeps> = {}) {
  const picker = {
    createSession: vi.fn().mockResolvedValue(session),
    deleteSession: vi.fn().mockResolvedValue(undefined),
  };
  const deps = {
    getAuthorizedClient: vi.fn().mockResolvedValue({}),
    clearStoredToken: vi.fn().mockResolvedValue(undefined),
    createPicker: vi.fn().mockReturnValue(picker),
    openBrowser: vi.fn(),
    waitForSelection: vi.fn().mockResolvedValue(true),
    importGooglePhotos: vi.fn().mockResolvedValue(clean),
    buildIndexDeps: vi.fn().mockResolvedValue({}),
    stagingDir: dir,
    stateFile: path.join(dir, 'state', 'google-photos.json'),
    exit: vi.fn(),
    ...overrides,
  } as unknown as RunGooglePhotosDeps;
  return { deps, picker };
}

describe('runIndexGooglePhotos', () => {
  it('signs in with the photos profile, opens the picker and exits 0', async () => {
    const { deps, picker } = setup();

    expect(await runIndexGooglePhotos(config, deps)).toBe(0);

    expect(deps.getAuthorizedClient).toHaveBeenCalledWith(config, {}, PHOTOS_PROFILE);
    expect(deps.openBrowser).toHaveBeenCalledWith('https://photos.example/pick/autoclose');
    expect(picker.deleteSession).toHaveBeenCalledWith('s1');
  });

  const saved = (deps: RunGooglePhotosDeps) => JSON.parse(readFileSync(deps.stateFile!, 'utf8')).indexedThrough;
  const importThrough = (indexedThrough?: string) => vi.fn().mockResolvedValue({ ...clean, indexedThrough });

  it('saves the date through which the favourites are indexed, and shows it in the next run', async () => {
    const { deps } = setup({ importGooglePhotos: importThrough('2026-12-07') });
    await runIndexGooglePhotos(config, deps);
    expect(saved(deps)).toBe('2026-12-07');
    expect(console.log).toHaveBeenCalledWith('Favourites are now indexed through 2026-12-07.');

    await runIndexGooglePhotos(config, deps);

    expect(console.log).toHaveBeenCalledWith('Favourites are indexed through 2026-12-07. Select the newer ones.');
  });

  it('does not move the saved date back, and keeps it when a run gives none', async () => {
    const { deps } = setup({ importGooglePhotos: importThrough('2026-12-07') });
    await runIndexGooglePhotos(config, deps);

    for (const date of ['2019-01-01', undefined]) {
      await runIndexGooglePhotos(config, { ...deps, importGooglePhotos: importThrough(date) });
      expect(saved(deps)).toBe('2026-12-07');
    }
  });

  it('saves no date when nothing is selected', async () => {
    const { deps } = setup({ waitForSelection: vi.fn().mockResolvedValue(false) });

    await runIndexGooglePhotos(config, deps);

    expect(existsSync(deps.stateFile!)).toBe(false);
  });

  it('exits 1 and deletes the session when nothing is selected', async () => {
    const { deps, picker } = setup({ waitForSelection: vi.fn().mockResolvedValue(false) });

    expect(await runIndexGooglePhotos(config, deps)).toBe(1);

    expect(console.error).toHaveBeenCalledWith('No photos were selected in time.');
    expect(deps.importGooglePhotos).not.toHaveBeenCalled();
    expect(picker.deleteSession).toHaveBeenCalledWith('s1');
  });

  it('exits 1 when a photo failed', async () => {
    const { deps } = setup({ importGooglePhotos: vi.fn().mockResolvedValue({ ...clean, indexed: 0, failed: 1 }) });

    expect(await runIndexGooglePhotos(config, deps)).toBe(1);
  });

  it('stops before the sign-in without OWNER_EMAIL', async () => {
    const { deps } = setup();

    expect(await runIndexGooglePhotos({} as any, deps)).toBe(1);
    expect(deps.getAuthorizedClient).not.toHaveBeenCalled();
  });

  it('clears only the photos token on invalid_grant', async () => {
    const { deps, picker } = setup();
    picker.createSession.mockRejectedValue(new Error('invalid_grant'));

    expect(await runIndexGooglePhotos(config, deps)).toBe(1);
    expect(deps.clearStoredToken).toHaveBeenCalledWith(PHOTOS_PROFILE.tokenPath);
  });

  it('removes every staged file on SIGINT and removes its handler at the end', async () => {
    const before = process.listenerCount('SIGINT');
    const files = ['x', 'y'].map((name) => path.join(dir, `pixdex-drive-gphotos-${name}.jpg`));
    const { deps } = setup({
      importGooglePhotos: vi.fn(async (_id: string, importDeps: any) => {
        for (const file of files) {
          await writeFile(file, 'photo');
          importDeps.staged.add(file);
        }
        process.emit('SIGINT');
        return clean;
      }),
    });
    // The test runner has its own SIGINT handlers. Only the handler of the command may run here.
    const others = process.listeners('SIGINT');
    process.removeAllListeners('SIGINT');
    try {
      await runIndexGooglePhotos(config, deps);

      expect(files.filter((file) => existsSync(file))).toEqual([]);
      expect(deps.exit).toHaveBeenCalledWith(130);
      expect(process.listenerCount('SIGINT')).toBe(0);
    } finally {
      for (const listener of others) process.on('SIGINT', listener);
    }
    expect(process.listenerCount('SIGINT')).toBe(before);
  });
});
