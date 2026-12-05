# iPhone on-device test (design)

Status: draft, waits for the owner's approval.

## Intent

The owner wants to index the iPhone camera roll (about 25,000 items, and 5,000 to 6,000 more each year).
A native iOS app must do the indexing on the phone: faces, species and description.
Only thumbnails and metadata go to PixdeX. The originals stay in Apple Photos. The Mac does not take part in daily use.

This test is stage 1 of 3. It answers two questions before we build the app:

1. Which description model is good enough: a small Qwen model (A) or Apple's on-device model (B)?
2. Is the phone fast enough, and are the face and species results the same as on the Mac?

Stage 2 is the Worker changes. Stage 3 is the full app. Each stage gets its own design.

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

1. The owner picks the photos with the system photo picker.
2. For each photo, the app runs one model at a time and releases it before the next one.
3. The app writes one JSON report with the results and the measurements. The owner shares the report to the Mac.

| Step | Model on the phone | Same as the Mac? |
|---|---|---|
| Faces | `buffalo_l` (`det_10g`, `w600k_r50`) with ONNX Runtime | Same weights |
| Species | BioCLIP 2.5 Huge image encoder, converted to Core ML, fp16 | Same weights. Reuses the cached `IN` text embeddings. |
| Bird boxes | OWLv2 base, converted to Core ML | Same weights, if the conversion works |
| Description A | Qwen3.5 small, 4-bit, MLX Swift: 2B, then 4B if memory permits | Smaller than the Mac's 27B |
| Description B | Apple Foundation Models | No |

A and B use the prompts from `agent/src/ollama/analyzeImage.ts` and `ratePhoto.ts`, with the same image sizes.
The test gives no album to the prompt.

If the OWLv2 conversion fails, the test runs species on the whole frame only, and the report says so.

## Test set

About 100 photos that the owner picks: wildlife and birds, people, ordinary scenes, and some screenshots.

For the comparison, the owner copies the same photos to the Mac once with AirDrop. This is a test step only, not a sync.
The Mac runs the current pipeline on them. The results stay on the Mac and do not go to PixdeX.

## Pass criteria

These are proposals. The owner can change them.

| Item | Pass |
|---|---|
| Speed | 20 seconds or less for each photo for the full pipeline, over a run of 30 minutes or more |
| Memory | No crash in 100 photos |
| Faces | Same faces found. Median cosine similarity to the Mac embedding is 0.95 or more. |
| Species | Same species decision as the Mac on 90% of photos or more |
| Description | The owner reads A, B and the Mac result without model names, and accepts A or B |
| Heat and battery | Recorded only. They decide how to schedule the backlog. |

At 20 seconds for each photo, 25,000 photos take about 139 hours: about 18 nights of 8 hours on the charger.

## What the owner must provide

- Install Xcode 27 on the Mac. It needs a large download. The internal disk has 57 GB free.
- Tell me the iOS version of the phone. Approach B needs iOS 27 and Apple Intelligence turned on.
- Connect the phone, turn on Developer Mode, and sign in to Xcode with an Apple ID.
- Pick the photos and run the test.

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
