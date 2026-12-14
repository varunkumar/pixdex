# Development guide

The repository has three npm packages, each with its own `package-lock.json`: the root (frontend), `worker/` and
`agent/`. Run `npm install` in each package that you change. For parts and folders, see
[architecture](architecture.md).

Use the Node version in `.node-version` (also in `worker/.node-version`). The Cloudflare builds read these files.

## Commands

| Package | Dev | Test | Typecheck or lint | Build or deploy |
|---|---|---|---|---|
| root | `npm run dev` | `npm test` | `npm run lint` | `npm run build` |
| `worker/` | `npm run dev` | `npm test` | `npm run typecheck` | `npm run deploy` |
| `agent/` | `npm run dev -- <command>` | `npm test` | `npm run typecheck` | none |

To run one test file, use `npx vitest run path/to/file.test.ts` in its package.

## Dev mock

`PIXDEX_MOCK=1 npm run dev` serves invented `/api/*` data from `dev/mockApi.ts`.

- It needs no `.env`, no secrets and no Worker, D1 or R2.
- The build never contains it.
- Use it for browser checks, in light and dark mode, and for screenshots.
- It cannot serve `/enroll` or `/api/enroll`. The admin page works with it.

## Local development with real data

The Vite `/api` proxy sends `X-Viewer-Email` from `DEV_VIEWER_EMAIL`, else `OWNER_EMAIL`, in the root `.env`. Set
`DEV_VIEWER_EMAIL` to see the site as a user who has a share. To own the albums of a local D1, run
`cd worker && npm run backfill-owner -- --local`.

## Running the agent

```bash
cd agent
npm run dev -- index-local "/path/to/folder"
npm run dev -- index-batch <roots...>       # can resume
npm run dev -- index-status
npm run dev -- backfill-faces [folder]      # needs the face sidecar
npm run dev -- build-species-regions        # once
npm run dev -- backfill-species [--list] [--dry-run] [--album <name>]... [--limit <n>]
npm run dev -- serve-originals              # needs cloudflared
npm run move-album -- <from> <to> [--dry-run] [--index-only]
```

- Indexing needs Ollama on your computer. See the [indexing guide](indexing.md).
- Face and species sidecars are optional. See their [README](../agent/sidecar/README.md).
- Originals need a tunnel. See the [tunnel guide](../agent/cloudflared/README.md).

## Pre-commit gate

`.githooks/pre-commit` runs for staged changes. The root `npm install` turns it on. Do not use `--no-verify`.

| Staged change | Checks |
|---|---|
| `worker/` | Worker tests |
| `agent/` | Agent typecheck and tests |
| Other code | Frontend lint, tests and build |
| A Markdown file or the docs check script | `node scripts/check-docs.mjs` ([style](style.md)) |
| `AGENTS.md` | 200 lines at most |
| Any change | `node scripts/version.mjs check` (see [Versions](#versions)) |

A commit with only docs or TODO files runs no test suite.

## Versions

PixdeX has one [semantic version](https://semver.org) for the web app, Worker, agent and iPhone app. The root
`package.json` holds it. The account menu on the site and the iPhone app's Settings screen show it.

Raise the version once in each pull request, before its first commit:

```
npm run bump -- patch   # a fix
npm run bump -- minor   # a new feature
npm run bump -- major   # a change that breaks old data, old agents or old phone apps
```

- The script copies the version to `agent/` and `worker/` (package files and lockfiles) and to `MARKETING_VERSION` in
  `ios/PixdeX/project.yml`. Do not edit these copies by hand.
- If the copies differ, run `npm run bump -- sync`.
- The pre-commit check fails if a copy differs, or if the version is not above the version on `main` where the
  branch starts. On `main` it checks the copies only.
- If another pull request takes the same version first, the merge conflicts. Bump again on your branch.

## iPhone app

The app is in `ios/PixdeX/`. It needs Xcode and `xcodegen`. Run the tests in the simulator only.

```
cd ios/PixdeX
xcodegen generate
xcodebuild test -scheme PixdeX -destination 'platform=iOS Simulator,name=iPhone 18 Pro Max'
```

- `xcodegen generate` makes the Xcode project from `project.yml`. Do not commit the project.
- `Signing.xcconfig` holds your Apple team ID. It is not in git. Copy it from a local source, such as the spike.
- To install on a phone, run `scripts/install-ios.sh` ([app README](../ios/PixdeX/README.md#install-on-a-phone)).
- Use any installed simulator name in the destination.

## Pull requests

A big feature (work with a design or a plan) goes to `main` through a pull request.

1. Build it on a feature branch.
2. Run the checks.
3. Make sure the branch raises the version once ([Versions](#versions)).
4. Push the branch and open a pull request against `main`. Agents do this without a question.
5. The owner reviews and merges. The merge deploys to production. See [deployment](deployment.md).

## Conventions

- Use strict TypeScript and ES modules.
- Frontend tests use Vitest and Testing Library, with `src/test/renderWithProviders.tsx` and `src/test/fixtures.ts`.
- A database change is a new numbered file in `worker/migrations/`. Register it in `worker/migrations/index.ts`. Add a
  test in `worker/test/schema.test.ts` if applicable.
- A new Worker read route goes in `worker/src/index.ts` with `requireReadToken`, and in `ALLOWED_PATHS` in
  `functions/api/[[path]].ts`. A new browser write goes in `WRITE_PATHS` of that file.
- Ingest routes stay out of the proxy allowlist.
- A new environment variable goes in the applicable `.env.example` and in the
  [configuration tables](architecture.md#configuration).
- D1 query rules and derived tables: see the [database note](agents/database.md).
- Plans and specs are in `docs/superpowers/`. The backlog is `TODO.todo`.

## Keeping docs current

Update the documents in the same commit as the change. [Style](style.md) tells you where each fact goes and how to
write it. If no fact for a reader changed, change nothing.

## Measuring production cost

Most CPU and D1 costs cannot be measured locally. After a release, measure them.

```bash
cd worker
npx wrangler tail pixdex-worker --format json     # cpuTime of each request
npx wrangler d1 insights pixdex --timePeriod 1d --sort-type sum --sort-by reads --limit 12 --json
npx wrangler d1 execute pixdex --remote --json --command "..."     # exact rows in meta.rows_read
```

- `d1 insights` is sampled. Its totals are not exact.
- The account used the Workers Paid plan on 2026-11-28. On the free plan, the limits are 10 ms CPU for each request
  and 5 million rows read each day. Past the row limit, each route returns 500 until midnight UTC.
- Measured costs of each area are in its [agent note](architecture.md#where-the-details-are).
