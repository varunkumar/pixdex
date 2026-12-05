# Parallel indexing for `index-drive`: design

Status: approved on 2026-12-05.

## Intent

Make `index-drive` faster. The owner tests 2 photos at a time, then 4 with a longer model timeout.

In a test of the analysis step with `qwen4:35b-a3b-nvfp4` (M1 Max, 64 GB), seconds per photo were 36, 35 and 27 at 1, 2
and 4 requests. One run at 4 requests failed on the 5-minute limit of Node's `fetch`.

## Goals

- A setting for the number of photos in progress at once.
- A setting for the time limit of each model request.
- One place to set the number for the agent and for Ollama.

## Non-goals

- Parallel work in `index-local` or in the backfill commands.
- Parallel inference in the face or species sidecars. Each one runs one inference at a time.
- A change to the Worker, D1 or the web interface.

## Anti-goals

- The default behaviour must not change.
- Two copies of the same content must not be indexed in one run.
- One failed photo must not stop the other photos.

## Constraints

- Settings live in `agent/.env`.
- The face client limit (60 s) and the species client limit (120 s) include the wait in the sidecar queue.
- The memory use at 4 requests with both sidecars is not known.

## Approaches

For the time limit:

| Approach | Trade-off |
|---|---|
| `undici` package with its own `Agent` (chosen) | One new dependency. The setting is the exact limit. |
| Streamed replies | No dependency. A 5-minute limit stays on the wait for the first reply. |
| `node:http` | No dependency and no hidden limit. More code in the client. |

For the parallel work, there is one sensible way: a fixed number of slots in the loop of `index-drive`. More agent
processes would index the same photos twice.

## Design

| Setting | Default | Meaning |
|---|---|---|
| `INDEX_PARALLEL` | 1 | Photos in progress at once in `index-drive`, 1 to 8. |
| `OLLAMA_TIMEOUT_SECONDS` | 300 | Time limit for each model request. |

- A new photo starts when a slot is free.
- The agent downloads `INDEX_PARALLEL` photos ahead of the slots, so at most `2 * INDEX_PARALLEL` files are staged.
- The agent claims a content hash before it waits for any other call.
- The `pixdex-originals` shell function reads `INDEX_PARALLEL` and gives it to Ollama as `OLLAMA_NUM_PARALLEL`. It
  applies only when the function starts Ollama. The function is outside the repository.

## Performance

Each photo makes the same Worker requests and the same D1 reads and writes. Up to `INDEX_PARALLEL` photos make their
requests at the same time. There is no change to Worker CPU per request.

## Left to the builder

The shape of the loop, the log lines and the tests.
