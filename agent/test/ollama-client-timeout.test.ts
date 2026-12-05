import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentConfig } from '../src/config';
import { OllamaClient } from '../src/ollama/client';

let server: Server | undefined;

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

/** A stand-in for Ollama that answers after `delayMs`. */
async function clientFor(delayMs: number, timeoutSeconds?: number): Promise<OllamaClient> {
  server = createServer((_request, response) => {
    setTimeout(() => response.end(JSON.stringify({ message: { content: 'ok' } })), delayMs).unref();
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return new OllamaClient({
    OLLAMA_BASE_URL: `http://127.0.0.1:${port}`,
    OLLAMA_MODEL: 'm',
    OLLAMA_TIMEOUT_SECONDS: timeoutSeconds,
  } as AgentConfig);
}

describe('OllamaClient time limit', () => {
  it('stops a request that passes OLLAMA_TIMEOUT_SECONDS and names the setting', async () => {
    const client = await clientFor(5000, 1);
    await expect(client.chat([{ role: 'user', content: 'a' }])).rejects.toThrow(
      'Ollama did not answer in 1 s (set OLLAMA_TIMEOUT_SECONDS)'
    );
  }, 10_000);

  it('returns an answer that arrives inside the limit', async () => {
    const client = await clientFor(0);
    await expect(client.chat([{ role: 'user', content: 'a' }])).resolves.toBe('ok');
  });
});
