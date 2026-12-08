import { rmSync } from 'node:fs';
import type { OAuth2Client } from 'google-auth-library';
import { CloudflareClient } from './cloudflareClient';
import type { AgentConfig } from './config';
import { createFaceSidecar } from './faces/sidecarClient';
import {
  clearStoredToken as defaultClearStoredToken,
  getAuthorizedClient as defaultGetAuthorizedClient,
  isInvalidGrant,
  openBrowser as defaultOpenBrowser,
  PHOTOS_PROFILE,
} from './google/auth';
import { importGooglePhotos as defaultImportGooglePhotos } from './google/importGooglePhotos';
import { defaultPhotosStateFile, readIndexedThrough, writeIndexedThrough } from './google/photosState';
import { createPickerClient, waitForSelection as defaultWaitForSelection, type PickerClient } from './google/picker';
import { defaultStagingDir, stagingLimitBytes, sweepStaleStaging } from './google/staging';
import { loadKnownGallery } from './known/loadKnownGallery';
import { OllamaClient } from './ollama/client';
import { loadGazetteer } from './places/gazetteer';
import type { ProcessFileDeps } from './processFile';
import { createSpeciesDeps } from './speciesCli';

export interface RunGooglePhotosDeps {
  getAuthorizedClient?: typeof defaultGetAuthorizedClient;
  clearStoredToken?: typeof defaultClearStoredToken;
  createPicker?: (auth: OAuth2Client) => PickerClient;
  openBrowser?: (url: string) => void;
  waitForSelection?: typeof defaultWaitForSelection;
  importGooglePhotos?: typeof defaultImportGooglePhotos;
  buildIndexDeps?: (config: AgentConfig) => Promise<ProcessFileDeps>;
  stagingDir?: string;
  stateFile?: string;
  exit?: (code: number) => void;
}

function pickerFor(auth: OAuth2Client): PickerClient {
  return createPickerClient(async () => {
    const { token } = await auth.getAccessToken();
    if (!token) throw new Error('Google gave no access token');
    return token;
  });
}

async function buildProcessDeps(config: AgentConfig): Promise<ProcessFileDeps> {
  return {
    config,
    cloudflareClient: new CloudflareClient(config),
    ollamaClient: new OllamaClient(config),
    faceSidecar: createFaceSidecar(config),
    species: await createSpeciesDeps(config),
    knownGallery: await loadKnownGallery(),
    gazetteer: await loadGazetteer(),
  };
}

const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`);

export async function runIndexGooglePhotos(config: AgentConfig, deps: RunGooglePhotosDeps = {}): Promise<number> {
  // Fail now, not after the user has selected hundreds of photos.
  if (!config.OWNER_EMAIL?.trim()) {
    console.error('OWNER_EMAIL must be set in agent/.env to index photos (the album owner)');
    return 1;
  }
  const {
    getAuthorizedClient = defaultGetAuthorizedClient,
    clearStoredToken = defaultClearStoredToken,
    createPicker = pickerFor,
    openBrowser = defaultOpenBrowser,
    waitForSelection = defaultWaitForSelection,
    importGooglePhotos = defaultImportGooglePhotos,
    buildIndexDeps = buildProcessDeps,
    stagingDir = defaultStagingDir(),
    stateFile = defaultPhotosStateFile(),
    exit = (code) => process.exit(code),
  } = deps;

  const staged = new Set<string>();
  const onInterrupt = () => {
    for (const file of staged) rmSync(file, { force: true });
    exit(130);
  };
  process.once('SIGINT', onInterrupt);

  try {
    await sweepStaleStaging(stagingDir);
    const picker = createPicker((await getAuthorizedClient(config, {}, PHOTOS_PROFILE)) as OAuth2Client);
    const session = await picker.createSession();
    try {
      const url = `${session.pickerUri}/autoclose`;
      const previous = await readIndexedThrough(stateFile);
      // The picker has no date filter, so this is a hint for the person who selects.
      if (previous) console.log(`Favourites are indexed through ${previous}. Select the newer ones.`);
      console.log(`Select the photos in Google Photos, then select "Done":\n${url}`);
      openBrowser(url);
      if (!(await waitForSelection(picker, session))) {
        console.error('No photos were selected in time.');
        return 1;
      }
      const result = await importGooglePhotos(session.id, {
        ...(await buildIndexDeps(config)),
        picker,
        stagingDir,
        maxBytes: stagingLimitBytes(config.DRIVE_STAGING_MAX_MB),
        onProgress: log,
        staged,
      });
      log(
        `Done. Total: ${result.total}, Indexed: ${result.indexed}, Skipped: ${result.skipped}, Failed: ${result.failed}`
      );
      const through = result.indexedThrough;
      if (through && (!previous || through > previous)) {
        await writeIndexedThrough(stateFile, through);
        console.log(`Favourites are now indexed through ${through}.`);
      }
      return result.failed > 0 ? 1 : 0;
    } finally {
      // A session also expires by itself, so a failed delete changes nothing for the user.
      await picker.deleteSession(session.id).catch(() => {});
    }
  } catch (error) {
    if (!isInvalidGrant(error)) throw error;
    await clearStoredToken(PHOTOS_PROFILE.tokenPath);
    console.error('Google rejected the stored login. It was cleared: run index-google-photos again to sign in.');
    return 1;
  } finally {
    process.removeListener('SIGINT', onInterrupt);
  }
}
