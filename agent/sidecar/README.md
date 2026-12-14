# Sidecars

Two local Python services help the Node agent. Both listen on `127.0.0.1` only and use the standard library
`http.server`. Use Python 3.11 or 3.12 with pip, and no virtualenv. The packages go into that Python.

Both requirement files pin versions with no known advisories. After you pull a change to them, install them again with
`pip install --upgrade -r <file>`.

## Face sidecar

Detects faces and computes embeddings with InsightFace (`buffalo_l`).

> [!IMPORTANT]
> The InsightFace weights are for non-commercial research use only. Use this sidecar for personal use only.

### Set up and run

Run from the repository root. On macOS, install the Xcode command line tools first.

```sh
pip install -r agent/sidecar/requirements.txt
python3 agent/sidecar/server.py
```

- The first run downloads the weights to `~/.insightface/models/`.
- Set `FACE_SIDECAR_URL=http://127.0.0.1:8799` in `agent/.env`. `PIXDEX_SIDECAR_PORT` changes the port.
- It uses CoreML if available, else the CPU.

### Endpoints

| Endpoint | Result |
|---|---|
| `GET /health` | `{"ok": true, "model": "buffalo_l"}` |
| `POST /faces`, JPEG as raw body | `{"model", "width", "height", "faces": [{"bbox": [x1, y1, x2, y2], "detScore", "embedding"}]}` |

- `bbox`, `width` and `height` are in pixels of the image that you send.
- `embedding` is base64 of 512 little-endian float32 values, L2-normalised (2732 characters).
- A body that it cannot decode gives 400.
- It does not apply EXIF orientation. Send a rotated image. A smaller image (long side 1280 px) is faster.

Quick check:

```sh
curl -s localhost:8799/health
curl -s --data-binary @photo.jpg localhost:8799/faces \
  | python3 -c "import sys,json; d=json.load(sys.stdin); print(len(d['faces']), len(d['faces'][0]['embedding']))"
```

## Species sidecar

`species_server.py` identifies species with
[BioCLIP 2.5 Huge](https://huggingface.co/imageomics/bioclip-2.5-vith14) on the whole photo, and an OWLv2 detector on
each bird. It is a separate service, so its packages do not conflict with the face sidecar.

BioCLIP 2.5 has the MIT licence. OWLv2 has its own. Check both before a use that is not personal.

### Set up and run

```sh
pip install -r agent/sidecar/requirements-species.txt   # can upgrade torch
cd agent && npm run dev -- build-species-regions        # species lists from GBIF
cd .. && python3 agent/sidecar/species_server.py
```

Then set `SPECIES_SIDECAR_URL=http://127.0.0.1:8800` in `agent/.env`.

- The first run downloads the BioCLIP weights (3.9 GB) and the OWLv2 weights. Later runs work offline.
- It builds the text embeddings of each region once (a few minutes) and caches them as
  `<region>.bioclip-2.5.v2.npz`. It does this before it listens.
- Only region names and species names go to GBIF. If GBIF is not reachable, the embeddings are not cached.
- With an expired Hugging Face login, the hub answers 401 for public models. The sidecar connects with no login.
- The model uses about 3 GB of memory. One photo takes about 3 seconds on the owner's Mac.

| Setting | Default |
|---|---|
| `PIXDEX_SPECIES_SIDECAR_PORT` | `8800` |
| `SPECIES_REGIONS_DIR` | `agent/.index-state/species-regions` |

Regions are in `agent/species/regions.json` (`IN` and `IN-KA`). The region of a photo comes from its GPS position or
album name, else the default. With no list for a region, the sidecar answers 400.

### Endpoints

| Endpoint | Result |
|---|---|
| `GET /health` | `{"ok": true, "model": "bioclip-2.5"}` |
| `POST /species?region=<name>`, JPEG body (rotated, about 1600 px) | Raw candidates, see below |

```
{"model", "whole": [[common, scientific, class, score] x3],
 "boxes": [{"box": [x0, y0, x1, y1], "det", "kind": "bird", "preds": [...]}]}
```

- `decideSpecies` (`agent/src/species/decide.ts`) selects what to keep. Its thresholds (0.5) were tuned on BioCLIP 2,
  not on 2.5.
- The model name is stored on each photo. `backfill-species` scans photos with another model again.
