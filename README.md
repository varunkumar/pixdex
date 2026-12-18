<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/pixdex-logo.png">
    <img src="docs/pixdex-logo-for-light.png" alt="PixdeX" width="420">
  </picture>
</h1>

[![Frontend build](https://img.shields.io/github/check-runs/varunkumar/pixdex/main?nameFilter=Cloudflare%20Pages&label=frontend%20build)](https://github.com/varunkumar/pixdex/commits/main)
[![Worker build](https://img.shields.io/github/check-runs/varunkumar/pixdex/main?nameFilter=Workers%20Builds%3A%20pixdex-worker&label=worker%20build)](https://github.com/varunkumar/pixdex/commits/main)

PixdeX indexes your photos with AI models on your computer. You can then search
them from a browser. The cloud stores only metadata and thumbnails. Original
files stay on your disk or in Google Drive.

![Dashboard](docs/screenshots/home.png)

*All screenshots and videos use generated images and invented data.*

## Features

- **Search:** Use one box for text, albums, people, known personalities and dates.
  See [Search](docs/search.md).
- **Timeline:** See photos by date. Zoom between Day, Month and Year.
- **Albums:** Each album has Photos, People and Species tabs, and a cover banner.
- **Dashboard:** See photos from these days in earlier years, and facts about your photo habits.
- **Daily pick:** See one of your best nature or wildlife photos each day.
- **Review:** Give 1 to 5 stars. Correct the title, species and tags.
- **People:** Name face groups. PixdeX then finds more photos of each person.
- **Species:** Browse the animals in your photos, correct wrong species and play Honeycomb. See [Species](docs/species.md).
- **Shows:** People Galaxy, face mosaic and album slideshow, with music and video export.
- **Sharing:** Give other people read access to an album.
- **Details:** See camera data and GPS, and open the original file.

<details>
<summary><b>Screenshots</b></summary>

<br>

| | |
|---|---|
| **Search**<br>![Search results](docs/screenshots/search.png) | **Albums**<br>![Album grid](docs/screenshots/albums.png) |
| **Album page**<br>![Album page](docs/screenshots/album.png) | **Photo page**<br>![Photo page](docs/screenshots/photo.png) |
| **People**<br>![People page](docs/screenshots/people.png) | **Map**<br>![Photo map](docs/screenshots/map.png) |
| **Journey editor**<br>![Journey editor](docs/screenshots/journey-editor.png) | **Honeycomb**<br>![Honeycomb game](docs/screenshots/honeycomb.png) |
| **Species list**<br>![Species list](docs/screenshots/species-list.png) | **Species page**<br>![Species page](docs/screenshots/species-detail.png) |

**On a phone**

<img src="docs/screenshots/mobile.png" alt="Album page on a phone" width="260">

</details>

<details>
<summary><b>Videos</b> (select one to play with sound)</summary>

<br>

<p align="center">
<a href="docs/screenshots/galaxy.mp4"><img src="docs/screenshots/galaxy.webp" alt="People Galaxy" title="People Galaxy" width="170"></a>
<a href="docs/screenshots/slideshow.mp4"><img src="docs/screenshots/slideshow.webp" alt="Album slideshow" title="Album slideshow" width="170"></a>
<a href="docs/screenshots/mosaic.mp4"><img src="docs/screenshots/mosaic.webp" alt="Face mosaic" title="Face mosaic" width="170"></a>
<a href="docs/screenshots/journey.mp4"><img src="docs/screenshots/journey.webp" alt="Journey" title="Journey" width="170"></a>
<a href="docs/screenshots/honeycomb.mp4"><img src="docs/screenshots/honeycomb.webp" alt="Honeycomb" title="Honeycomb" width="170"></a>
</p>

See [Shows](docs/shows.md), [Journeys](docs/journeys.md) and [Species](docs/species.md).

</details>

## Architecture

```
photos ─► agent (Ollama + Python sidecars) ─► Worker (D1, R2) ◄─ Pages proxy ◄─ browser
```

| Part | Runs on | Function |
|---|---|---|
| `src/`, `functions/` | Cloudflare Pages | User interface and API proxy |
| `worker/` | Cloudflare Workers | API for ingest, search, albums and people |
| `agent/` | Your computer | Indexes photos, scans faces, serves originals |

The browser calls only `/api/*` on the same origin. The proxy adds the secret
token. For more data, see [Architecture](docs/architecture.md).

## Set up

### Prerequisites

- Node.js 22.19 or later (the Cloudflare builds use the version in `.node-version`)
- A deployed `worker/` (see [Deployment](docs/deployment.md))
- For indexing: [Ollama](https://ollama.com)
- For the optional sidecars: Python 3.11 or 3.12

### Frontend

1. Install the dependencies: `npm install`.
2. Copy `.env.example` to `.env`.
3. Set `WORKER_URL` to the URL of your Worker.
4. Set `READ_TOKEN` to the value of the Worker secret `READ_TOKEN`.
5. Start the server: `npm run dev`.

To see the interface with invented data, use `PIXDEX_MOCK=1 npm run dev`. This
mode needs no secrets.

In production, set `WORKER_URL` and `READ_TOKEN` as Pages secrets. Do not add the
`VITE_` prefix to a secret.

## Index photos

Set up the agent (see [Index photos](docs/indexing.md)). Then run one of these
commands in `agent/`:

```bash
npm run dev -- index-local "/path/to/folder"   # one local folder
npm run dev -- index-drive                     # a Google Drive folder
npm run dev -- index-batch /Volumes/T9/Photos  # many albums, can resume
```

## Guides

| Guide | Contents |
|---|---|
| [Browse and review](docs/browsing.md) | Timeline, albums, grids, dashboard, daily pick, ratings |
| [Shows](docs/shows.md) | Mosaic, People Galaxy, album slideshow, videos |
| [Search](docs/search.md) | Search box, filters, dates, AI Search |
| [Index photos](docs/indexing.md) | Agent setup, models, Drive, batch, move, sidecars |
| [People](docs/people.md) | Names, matching, review, ignore, known personalities |
| [Sharing and access](docs/sharing.md) | Album sharing, invite-only access, originals |
| [Architecture](docs/architecture.md) | Parts, data flow, configuration |
| [Development](docs/development.md) | Commands, checks, conventions |
| [Deployment](docs/deployment.md) | Deploys, migrations, first rollout |
| [Manual data updates](docs/manual-updates.md) | Safe changes to live data |

## Develop and deploy

| Folder | Commands |
|---|---|
| root | `npm run dev`, `npm run build`, `npm test`, `npm run lint` |
| `worker/` | `npm test`, `npm run typecheck` |
| `agent/` | `npm test`, `npm run typecheck` |

A pre-commit hook runs the checks. A push to `main` deploys the frontend and the
Worker, and applies new database migrations. There is no test gate in the cloud,
so test before you push.

Rules for coding agents are in [`AGENTS.md`](AGENTS.md).

## License

MIT. The InsightFace `buffalo_l` weights are for personal, non-commercial use
only.
