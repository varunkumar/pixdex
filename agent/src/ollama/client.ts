import { Agent, fetch as undiciFetch } from 'undici';
import type { AgentConfig } from '../config';

export interface OllamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  images?: string[];
}

const DEFAULT_TIMEOUT_SECONDS = 300;
const TIMEOUT_CODES = ['UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'];

/** `fetch` of Node stops after 5 minutes. `undici` lets the agent set the limit. */
function fetchWithTimeout(seconds: number): typeof fetch {
  const milliseconds = seconds * 1000;
  const dispatcher = new Agent({ headersTimeout: milliseconds, bodyTimeout: milliseconds });
  return ((url: string, init: object) => undiciFetch(url, { ...init, dispatcher })) as unknown as typeof fetch;
}

export class OllamaClient {
  private timeoutSeconds: number;
  private fetchFn: typeof fetch;

  constructor(
    private config: AgentConfig,
    fetchFn?: typeof fetch
  ) {
    this.timeoutSeconds = config.OLLAMA_TIMEOUT_SECONDS ?? DEFAULT_TIMEOUT_SECONDS;
    this.fetchFn = fetchFn ?? fetchWithTimeout(this.timeoutSeconds);
  }

  /**
   * `think: false` skips the reasoning phase of thinking models. It cuts a short
   * caption from ~1,400 generated tokens to under 100; leave it unset for tasks
   * that benefit from reasoning (image analysis). `'low'` keeps a short one.
   */
  async chat(messages: OllamaMessage[], options: { think?: boolean | 'low' } = {}): Promise<string> {
    try {
      const response = await this.fetchFn(`${this.config.OLLAMA_BASE_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.config.OLLAMA_MODEL, messages, stream: false, think: options.think }),
      });
      if (!response.ok) {
        throw new Error(`Ollama chat failed: ${response.status}`);
      }
      const body = (await response.json()) as { message: { content: string } };
      return body.message.content;
    } catch (error) {
      const code = (error as { cause?: { code?: string } }).cause?.code;
      if (code && TIMEOUT_CODES.includes(code)) {
        throw new Error(`Ollama did not answer in ${this.timeoutSeconds} s (set OLLAMA_TIMEOUT_SECONDS)`, { cause: error });
      }
      throw error;
    }
  }
}
