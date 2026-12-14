import { exec } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { google } from 'googleapis';
import type { AgentConfig } from '../config';

// Resolve relative to this module's own location (agent/src/google/auth.ts),
// not process.cwd(), so the token always lands at agent/.google-token.json
// (which agent/.gitignore covers) regardless of where the CLI is launched from.
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const TOKEN_PATH = path.resolve(MODULE_DIR, '../../.google-token.json');
const REDIRECT_PORT = 53682;
const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}/oauth2callback`;
const AUTH_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

/** What to ask Google for, and where its token is kept. Each profile has its own login. */
export interface AuthProfile {
  tokenPath: string;
  scopes: string[];
}
export const DRIVE_PROFILE: AuthProfile = {
  tokenPath: TOKEN_PATH,
  scopes: ['https://www.googleapis.com/auth/drive.readonly'],
};
export const PHOTOS_PROFILE: AuthProfile = {
  tokenPath: path.resolve(MODULE_DIR, '../../.google-photos-token.json'),
  scopes: ['https://www.googleapis.com/auth/photospicker.mediaitems.readonly'],
};

export interface StoredToken {
  access_token?: string | null;
  refresh_token?: string | null;
  [key: string]: unknown;
}

export interface OAuthFlowDeps {
  openBrowser: (url: string) => void;
  waitForAuthorizationCode: (redirectUri: string, state: string) => Promise<string>;
  readTokenFile: () => Promise<StoredToken | null>;
  writeTokenFile: (token: StoredToken) => Promise<void>;
}

export function openBrowser(url: string): void {
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  exec(`${opener} "${url}"`);
}

/**
 * Waits for Google's redirect on a loopback server. A request without the `state` of this login is refused, and the
 * wait continues: another page or computer cannot give this process its own code.
 */
export function waitForAuthorizationCode(redirectUri: string, state: string): Promise<string> {
  const { port, hostname } = new URL(redirectUri);
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const settle = (fn: () => void) => {
      clearTimeout(timer);
      server.close();
      fn();
    };
    const server = http.createServer((req, res) => {
      const url = URL.parse(req.url ?? '', redirectUri);
      if (url?.searchParams.get('state') !== state) {
        res.writeHead(400).end('Unexpected request.');
        return;
      }
      const code = url.searchParams.get('code');
      res.end(code ? 'Authorization complete — you can close this tab.' : 'Missing authorization code.');
      if (code) settle(() => resolve(code));
      else settle(() => reject(new Error('No authorization code received')));
    });
    server.on('error', (err) => settle(() => reject(err)));
    timer = setTimeout(
      () => settle(() => reject(new Error('Timed out waiting for Google OAuth authorization'))),
      AUTH_TIMEOUT_MS
    );
    server.listen(Number(port), hostname);
  });
}

const browserDeps: Pick<OAuthFlowDeps, 'openBrowser' | 'waitForAuthorizationCode'> = {
  openBrowser,
  waitForAuthorizationCode,
};

function tokenFileDeps(tokenPath: string): Pick<OAuthFlowDeps, 'readTokenFile' | 'writeTokenFile'> {
  return {
    async readTokenFile() {
      try {
        const raw = await readFile(tokenPath, 'utf-8');
        return JSON.parse(raw) as StoredToken;
      } catch {
        // A missing file is expected on first run. A corrupted/expired or
        // revoked token will surface as API failures later; if that
        // happens, delete the token file and re-authorize.
        return null;
      }
    },
    async writeTokenFile(token) {
      await writeFile(tokenPath, JSON.stringify(token, null, 2), { mode: 0o600, encoding: 'utf-8' });
    },
  };
}

export async function getAuthorizedClient(
  config: AgentConfig,
  deps: Partial<OAuthFlowDeps> = {},
  profile: AuthProfile = DRIVE_PROFILE
) {
  if (!config.GOOGLE_OAUTH_CLIENT_ID || !config.GOOGLE_OAUTH_CLIENT_SECRET) {
    throw new Error(
      'GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET must be set to use Google Drive or Google Photos indexing'
    );
  }

  const { openBrowser, waitForAuthorizationCode, readTokenFile, writeTokenFile } = {
    ...browserDeps,
    ...tokenFileDeps(profile.tokenPath),
    ...deps,
  };

  const client = new google.auth.OAuth2(
    config.GOOGLE_OAUTH_CLIENT_ID,
    config.GOOGLE_OAUTH_CLIENT_SECRET,
    REDIRECT_URI
  );

  // Persist silently-refreshed access tokens back to disk so the stored
  // token doesn't go stale. A refresh doesn't always include a new
  // refresh_token, so merge onto the previously stored fields rather than
  // overwriting them.
  client.on('tokens', (newTokens) => {
    void (async () => {
      const existing = (await readTokenFile()) ?? {};
      await writeTokenFile({ ...existing, ...newTokens } as StoredToken);
    })();
  });

  const stored = await readTokenFile();
  if (stored) {
    client.setCredentials(stored);
    return client;
  }

  const state = randomBytes(16).toString('hex');
  const authUrl = client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: profile.scopes, state });
  openBrowser(authUrl);
  const code = await waitForAuthorizationCode(REDIRECT_URI, state);
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  await writeTokenFile(tokens as StoredToken);
  return client;
}

/** True when Google rejected the stored refresh token (revoked, or expired: apps in "testing" mode lose it after 7 days). */
export function isInvalidGrant(error: unknown): boolean {
  const e = error as { message?: string; response?: { data?: { error?: string } } };
  return e?.response?.data?.error === 'invalid_grant' || /invalid_grant/.test(e?.message ?? '');
}

export async function clearStoredToken(tokenPath: string = TOKEN_PATH): Promise<void> {
  await rm(tokenPath, { force: true });
}
