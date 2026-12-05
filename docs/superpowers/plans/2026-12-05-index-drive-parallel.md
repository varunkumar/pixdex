# Parallel `index-drive` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `index-drive` processes a configurable number of photos at once, with a configurable model time limit.

**Architecture:** The per-photo body of the loop in `indexGoogleDriveFolder` becomes a task. The loop keeps at most
`INDEX_PARALLEL` tasks in flight. `OllamaClient` uses `fetch` from `undici` with its own time limits.

**Tech Stack:** TypeScript, Node, Vitest, zod, `undici@^7`.

**Spec:** `docs/superpowers/specs/2026-12-05-index-drive-parallel-design.md`

## Global Constraints

- `INDEX_PARALLEL`: integer 1 to 8, default 1. `OLLAMA_TIMEOUT_SECONDS`: positive number, default 300.
- Both are optional in the zod schema (as `DRIVE_STAGING_MAX_MB` is), so existing `AgentConfig` literals stay valid.
- With the default, behaviour does not change. All existing tests pass without edits.
- Agent only. No change to the Worker, D1 or `src/`.
- All docs and comments in ASD-STE100. No em dashes.
- Work only in this worktree. The running indexer uses the main checkout.

## Review Focus

1. Two files with the same bytes in progress at once: exactly one is indexed (Task 3).
2. `checkHashes` fails while photos are in progress: those photos finish and their staged files are removed before the
   error leaves the function (Task 3).
3. One photo fails while others are in progress: the others finish, and the counts are correct (Task 3).
4. A bad value (`0`, `9`, `2.5`, `abc`) stops the agent at start with a configuration error (Task 1).
5. A model request passes the time limit: the error names `OLLAMA_TIMEOUT_SECONDS` (Task 2).

---

### Task 1: Settings

**Files:** Modify `agent/src/config.ts`, `agent/.env.example`. Test `agent/test/config.test.ts`.

**Interfaces:** Produces `AgentConfig.INDEX_PARALLEL?: number` and `AgentConfig.OLLAMA_TIMEOUT_SECONDS?: number`.

- [ ] **Step 1:** Add tests to `config.test.ts`, with `base` as the two required settings:

```ts
it('reads INDEX_PARALLEL and OLLAMA_TIMEOUT_SECONDS as numbers, unset by default', () => {
  expect(loadConfig(base).INDEX_PARALLEL).toBeUndefined();
  expect(loadConfig(base).OLLAMA_TIMEOUT_SECONDS).toBeUndefined();
  const config = loadConfig({ ...base, INDEX_PARALLEL: '4', OLLAMA_TIMEOUT_SECONDS: '900' });
  expect([config.INDEX_PARALLEL, config.OLLAMA_TIMEOUT_SECONDS]).toEqual([4, 900]);
});

it.each(['0', '9', '2.5', 'abc'])('refuses INDEX_PARALLEL=%s', (value) => {
  expect(() => loadConfig({ ...base, INDEX_PARALLEL: value })).toThrow('INDEX_PARALLEL');
});
```

- [ ] **Step 2:** Run `npx vitest run test/config.test.ts` in `agent/`. Expected: FAIL.
- [ ] **Step 3:** Add the two fields to the schema. Add both to `.env.example` as commented lines.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(agent): add parallel and model time limit settings`.

### Task 2: Model time limit

**Files:** Modify `agent/src/ollama/client.ts`, `agent/package.json`. Test `agent/test/ollama-client-timeout.test.ts` (new).

**Interfaces:** Consumes `OLLAMA_TIMEOUT_SECONDS`. The `OllamaClient(config, fetchFn?)` signature does not change.

- [ ] **Step 1:** Write the test against a real local `node:http` server. Close the server after each test.

```ts
it('stops a request that passes OLLAMA_TIMEOUT_SECONDS and names the setting', async () => {
  // server answers after 5 s
  const client = new OllamaClient({ OLLAMA_BASE_URL: url, OLLAMA_MODEL: 'm', OLLAMA_TIMEOUT_SECONDS: 1 } as never);
  await expect(client.chat([{ role: 'user', content: 'a' }])).rejects.toThrow('OLLAMA_TIMEOUT_SECONDS');
}, 10_000);

it('returns an answer that arrives inside the limit', async () => {
  // server answers at once with {"message":{"content":"ok"}}
  await expect(client.chat([{ role: 'user', content: 'a' }])).resolves.toBe('ok');
});
```

- [ ] **Step 2:** Run `npx vitest run test/ollama-client-timeout.test.ts`. Expected: the first test FAILS.
- [ ] **Step 3:** Run `npm install undici@^7`. Make the default `fetchFn` the `undici` `fetch` with
  `new Agent({ headersTimeout: ms, bodyTimeout: ms })` as `dispatcher`. Rethrow errors whose `cause.code` is
  `UND_ERR_HEADERS_TIMEOUT` or `UND_ERR_BODY_TIMEOUT` as
  `Ollama did not answer in <n> s (set OLLAMA_TIMEOUT_SECONDS)`.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(agent): make the model time limit configurable`.

### Task 3: Photos in parallel

**Files:** Modify `agent/src/google/indexGoogleDriveFolder.ts`. Test `agent/test/indexGoogleDriveFolder.test.ts`.

**Interfaces:** Consumes `deps.config.INDEX_PARALLEL ?? 1`. The function signature and result type do not change.

- [ ] **Step 1:** Add tests. Use distinct `makeJpeg` colours. Hold each photo at its analysis call (`think: true`)
  with a gate that the test opens, and record the highest number of photos held at once.

| Test name | Setup | Assertions |
|---|---|---|
| `keeps INDEX_PARALLEL photos in progress and stages one more` | `INDEX_PARALLEL: 2`, 5 photos | highest held `2`; staged files never over `3`; result `indexed: 5`; temp dir empty |
| `processes one photo at a time by default` | unset, 3 photos | highest held `1` |
| `indexes one of two identical files that are in progress together` | `2`, same bytes twice, no `sha256` | `ingestPhoto` once; `indexed: 1, skipped: 1` |
| `carries on when one of the parallel photos fails` | `2`, 3 photos, one download rejects | `indexed: 2, failed: 1` |
| `finishes photos in progress before a checkHashes error leaves` | `2`, second `checkHashes` call rejects | the call rejects; held photos were ingested; temp dir empty |

For the last test, serve the photos from two folders so that there are two hash batches.

- [ ] **Step 2:** Run `npx vitest run test/indexGoogleDriveFolder.test.ts`. Expected: the new parallel tests FAIL.
- [ ] **Step 3:** Move the `try/catch/finally` body into `indexOne(image, fetching): Promise<void>`, which never rejects.
  Keep one `running = new Set<Promise<void>>()` for the whole function, not for each batch:

```ts
// top of each batch item, before the next download starts
while (running.size >= parallel) await Promise.race(running);
const current = fetching;
fetching = startFetch(batch[position + 1]);
const task: Promise<void> = indexOne(image, current).finally(() => running.delete(task));
running.add(task);
```

  Wrap the outer `for (;;)` in `try/finally` with `await Promise.all(running)` before the summary line. Claim the hash
  (`seenThisRun.add`) directly after the `seenThisRun.has` check, before any `await`. Report
  `Indexing <n> photos at a time` once when `n > 1`. Update the comments about two staged files.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS, with no edits to old tests.
- [ ] **Step 5:** Check how `src/batch/` consumes `onFile`. Confirm that events in a different order are safe.
- [ ] **Step 6:** Commit `feat(agent): index several Drive photos at once`.

### Task 4: Docs, shell function and pull request

**Files:** Modify `docs/indexing.md`, `docs/agents/indexing.md`, and `~/.aliases` (outside the repository).

- [ ] **Step 1:** In `docs/indexing.md`, add a section "Parallel indexing": the two settings, `OLLAMA_NUM_PARALLEL`,
  the restart of Ollama, the test numbers from the spec, and that memory use at 4 is not known.
- [ ] **Step 2:** In `docs/agents/indexing.md`, add the slot rule, the `N + 1` staged files, the hash claim, the sidecar
  locks and limits, and the performance statement from the spec.
- [ ] **Step 3:** In `pixdex-originals`, read `INDEX_PARALLEL` from `agent/.env`. When it is set, start Ollama with
  `OLLAMA_NUM_PARALLEL` set to it. When Ollama already runs and the value is more than 1, print a restart hint.
  Verify with `zsh -n ~/.aliases`. Do not start the function.
- [ ] **Step 3b:** Add both settings to the real `agent/.env` of the main checkout: `INDEX_PARALLEL=2` and
  `OLLAMA_TIMEOUT_SECONDS=300`. `agent/.env` is the only place for these values.
- [ ] **Step 4:** Run `npm test && npm run typecheck` in `agent/`, then `graphify update .`.
- [ ] **Step 5:** Commit the docs, push the branch and open the pull request. Do not merge.
