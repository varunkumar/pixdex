import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createOriginalsServer } from './originals/server';
import type { AgentConfig } from './config';

export interface RunServeOriginalsDeps {
  createServer?: typeof createOriginalsServer;
}

/** The menu bar plugin (`mac/`) reads this file. A write error must not stop a transfer. */
function writeTransferState(active: number) {
  try {
    const dir = path.join(homedir(), '.local/state');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'pixdex-originals.json'), JSON.stringify({ active, at: Date.now() }));
  } catch {
    // The state is for display only.
  }
}

export function runServeOriginals(config: AgentConfig, deps: RunServeOriginalsDeps = {}): number {
  if (!config.ORIGINALS_TOKEN) {
    console.error('ORIGINALS_TOKEN must be set to run serve-originals');
    return 1;
  }

  if (!config.READ_TOKEN) {
    console.error('READ_TOKEN must be set to run serve-originals');
    return 1;
  }

  if (!config.OWNER_EMAIL) {
    console.error(
      'OWNER_EMAIL must be set to run serve-originals (the album owner; it is sent as X-Viewer-Email to look up photos)'
    );
    return 1;
  }

  const { createServer = createOriginalsServer } = deps;
  const server = createServer(config, { onTransfers: writeTransferState });

  // Loopback only: the tunnel runs on this computer. Do not expose the server to the local network.
  server.listen(config.ORIGINALS_PORT, '127.0.0.1', () => {
    console.log(`Serving indexed local-disk originals on http://127.0.0.1:${config.ORIGINALS_PORT}`);
    console.log('Run "cloudflared tunnel --config agent/cloudflared/config.yml run pixdex-originals" separately to expose it.');
  });

  return 0;
}
