# iPhone on-device test (design)

Status: approved on 2026-12-05.

## Intent

The owner wants to add selected photos from the iPhone to PixdeX. The library has about 25,000 items,
but the owner does not want all of them in PixdeX. A native iOS app must do the indexing on the phone: faces, species and description.
Only thumbnails and metadata go to PixdeX. The originals stay in Apple Photos. The Mac does not take part in daily use.

This test is stage 1 of 3. It answers two questions before we build the app:

1. Which description model is good enough: a small Qwen model (A) or Apple's on-device model (B)?
2. Is the phone fast enough, and are the face and species results the same as on the Mac?

Stage 2 is the Worker changes. Stage 3 is the full app. Each stage gets its own design.

## Which photos the app takes

The app takes one source and applies two optional filters. These settings apply to the full app (stage 3).
Changed on 2026-12-06: the owner uses favourites only for now, and also syncs favourites to Google Photos.

| Setting | Default | How the app does it |
|---|---|---|
| Source: favourites, all photos or one album | Favourites | PhotoKit gives the favourite flag and the albums |
| Taken from 2025 onwards | Off | PhotoKit gives the capture date |
| Taken on an iPhone | Off | The app reads the camera make and model from the photo file |

PhotoKit gives no custom tags or keywords. To mark photos for PixdeX only, the owner adds them to an album.
The app can create a `PixdeX` album.

A photo that goes into the source later is taken at the next run.
What occurs when the owner removes it from the source or deletes it is a stage 3 decision.

## Approaches

| Approach | Gain | Cost |
|---|---|---|
| A. Small Qwen model with MLX Swift | Closest to the current setup. We control the model. | Large download, more memory and heat |
| B. Apple's Foundation Models image input | No description model to ship | Quality unknown. Needs iOS 27. |
| C. Apple Vision labels only | Much the fastest | Weak search by description |

The owner chose to test A and B. C is the fallback if A and B are too slow or too weak.

## Goals

- Run the full pipeline on about 100 camera-roll photos on the iPhone 16 Pro Max.
- Compare A and B on description quality, score and short caption.
- Measure time for each step, peak memory, battery use and heat.
- Compare phone face and species results with Mac results for the same photos.

## Non-goals

- No upload. The app holds no PixdeX token and calls no PixdeX route.
- No change to the Worker, the web UI, the agent or D1.
- No background work, resume, queue or polished UI.
- No suggested Instagram caption or hashtags.
- No videos.

## The test app (throwaway)

A SwiftUI app in `spikes/iphone-test/` on branch `spike/iphone-test`. It does not merge into `main`.

1. The app selects photos with the filters above and shows how many match. The test takes up to 100 of them.
2. For each photo, the app runs one model at a time and releases it before the next one.
3. The app writes one JSON report with the results and the measurements. The owner shares the report to the Mac.

| Step | Model on the phone | Same as the Mac? |
|---|---|---|
| Faces | `buffalo_l` (`det_10g`, `w600k_r50`) converted to Core ML | Same weights |
| Species | BioCLIP 2.5 Huge image encoder, converted to Core ML, fp16 | Same weights. Reuses the cached `IN` text embeddings. |
| Bird boxes | OWLv2 base, converted to Core ML | Same weights, if the conversion works |
| Description A | Qwen3.5 small, 4-bit, MLX Swift: 2B, then 4B if memory permits | Smaller than the Mac's 27B |
| Description B | Apple Foundation Models | No |

A and B use the prompts from `agent/src/ollama/analyzeImage.ts` and `ratePhoto.ts`, with the same image sizes.
The test gives no album to the prompt.

If the OWLv2 conversion fails, the test runs species on the whole frame only, and the report says so.

## Test set

Up to 100 photos that match the filters. They must include wildlife or birds, people and ordinary scenes.
If the favourites do not include these, the owner adds some marks before the test.

For the comparison, the owner copies the same photos to the Mac once with AirDrop. This is a test step only, not a sync.
The Mac runs the current pipeline on them. The results stay on the Mac and do not go to PixdeX.

## Pass criteria

These are proposals. The owner can change them.

| Item | Pass |
|---|---|
| Speed | 60 seconds or less for each photo for the full pipeline, over a run of 30 minutes or more |
| Memory | No crash in 100 photos |
| Faces | Same faces found. Median cosine similarity to the Mac embedding is 0.95 or more. |
| Species | Same species decision as the Mac on 90% of photos or more |
| Description | The owner reads A, B and the Mac result without model names, and accepts A or B |
| Heat and battery | Recorded only. They decide how to schedule the backlog. |

At 60 seconds for each photo, 1,000 photos take about 17 hours: about 2 nights of 8 hours on the charger.
The number of photos that match the filters is not known yet. The test app shows it.

## What the owner must provide

- Install Xcode 27 on the Mac. It needs a large download. The internal disk has 57 GB free.
- Tell me the iOS version of the phone. Approach B needs iOS 27 and Apple Intelligence turned on.
- Connect the phone, turn on Developer Mode, and sign in to Xcode with an Apple ID.
- Run the test.

A free Apple ID is enough to try. The app then stops after 7 days. A free account may not allow the higher memory
limit. If the 4B model or BioCLIP needs that limit, the paid Apple Developer Program (US$99 each year) is necessary.

## Privacy

The photos and results stay on the phone and the owner's Mac. The app downloads public model files only. It sends no
photo and no personal data to a service.

## Performance (Worker CPU and D1)

No change. The test calls no Worker route and does not read or write D1 or R2.

## Result

A short report in this folder with the measurements, the pass table and a recommendation: A, B, C or stop.

## Left to the builder

The app structure, the model file formats and quantization, the report format and the screen layout.

## Progress

Model conversion on the Mac (2026-12-05), compared with PyTorch on the same input:

| Model | File size | Result |
|---|---|---|
| BioCLIP 2.5 Huge image encoder, fp16 | 1.2 GB | Cosine similarity 0.99998 or more on 7 images |
| OWLv2 base with the fixed query, fp16 | 172 MB | Same number of bird boxes on 4 bird photos. Box difference 0.0013 or less. |

These results come from Core ML on the Mac, not from the phone. Speed and memory on the phone are not measured.
The scripts are in `spikes/iphone-test/convert/`. The converted models are not in git.

Faces (2026-12-06). The plan was ONNX Runtime on the phone. Its iOS package left GitHub in November 2026,
so the test converts the two models to Core ML. On the Mac, the app's face code and InsightFace gave on one
sample image: 6 and 6 faces, box difference under 1 px, embedding cosine 0.9977 or more.

Face test on the iPhone (2026-12-06), 100 favourites, on power. 88 photos were read and 12 were not.
The cause is not known: videos are not the cause, because the app selects images only.

- Phone and InsightFace on the Mac, same copies: 119 and 119 faces, cosine median 0.9945, lowest 0.9147.
- Face step: median 0.036 s for each photo. Full run: 11 s. Peak memory: 370 MB.

Species on the Mac (2026-12-06): app code against the species sidecar, 92 images, region IN, no animal-cue guard.

| Input to the two sides | Same decision | Same, where one side names a species |
|---|---|---|
| Original JPEG copies (mostly Display P3, which only the app converted) | 82 of 92 | 18 of 28 |
| sRGB JPEG copies | 87 of 92 | 20 of 25 |
| Lossless sRGB copies (identical pixels) | 91 of 92 | 22 of 23 |

With the same preprocessing, Core ML and PyTorch gave the same whole-frame decision on all 92 images.
The app resize differs from Pillow by 1 level at most. The remaining gap comes from the two JPEG decoders,
which move scores that are near the 0.5 limit.

Next: run **Index** on the iPhone. The app has the models and now records why a photo is not read.
The species step has not run on the iPhone.

