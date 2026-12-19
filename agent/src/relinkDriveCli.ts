import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import type { OAuth2Client } from 'google-auth-library';
import { clearStoredToken, getAuthorizedClient, isInvalidGrant } from './google/auth';
import { type DriveFilesClient } from './google/driveFiles';
import { scanDriveFolder } from './google/driveScan';
import { formatRelink, parseRelinkArgs, relinkImages, saveRelinkRecord } from './google/relinkDrive';
import { CloudflareClient } from './cloudflareClient';
import type { AgentConfig } from './config';

const STATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.index-state');

/** `relink-drive`: switch indexed local photos to their Google Drive copy. Dry run unless `--apply`. */
export async function runRelinkDrive(config: AgentConfig, args: string[]): Promise<number> {
  const parsed = parseRelinkArgs(args);
  if (parsed.error || !parsed.folder) {
    console.error(parsed.error);
    return 1;
  }
  try {
    const auth = await getAuthorizedClient(config);
    const drive = google.drive({ version: 'v3', auth: auth as OAuth2Client }).files as unknown as DriveFilesClient;
    console.log('Listing Drive (no downloads)...');
    const scan = await scanDriveFolder(drive, parsed.folder, {
      exclude: parsed.exclude,
      onProgress: (folders, photos) => {
        if (folders % 50 === 0) console.log(`  ${folders} folders, ${photos} photos listed`);
      },
    });
    const result = await relinkImages(scan.images, {
      cloudflareClient: new CloudflareClient(config),
      albums: parsed.albums,
      apply: parsed.apply,
      saveRecord: (items) => saveRelinkRecord(items, STATE_DIR),
      onProgress: (message) => console.log(`  ${message}`),
    });
    formatRelink(result, parsed.apply).forEach((line) => console.log(line));
    return 0;
  } catch (error) {
    if (isInvalidGrant(error)) {
      await clearStoredToken();
      console.error('Google rejected the stored login. It was cleared: run the command again to sign in.');
    } else {
      console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
    }
    return 1;
  }
}
