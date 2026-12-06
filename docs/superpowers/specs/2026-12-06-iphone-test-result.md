# iPhone test result

Result of the throwaway test in `spikes/iphone-test/`. Test device: iPhone 16 Pro Max, iOS 27.2.1. Test set: 100
favourites, charging. Nothing left the phone. Photos and reports stay in the ignored `data/` folder.

## Results

| Step | Result | Verdict |
|---|---|---|
| Read photos | 100 of 100. 12 large originals decode as TIFF and fail; the picture that Photos shows works. | Pass |
| Faces | Same face count as InsightFace on 100 of 100 photos (121 faces). Cosine median 0.9946, lowest 0.9147. | Pass |
| Species | 87 of 92 same decision as the Mac code on JPEG input. 17 of 26 where either side names a species. | Pass, with a note |
| Description (Apple Foundation Models) | 100 of 100 done. Owner judged subjects and species as good. | Pass |
| Speed | 1276 s for 100 photos, about 12.8 s each. Apple description median 10 s. | Pass (limit 60 s) |
| Memory | Peak 2.6 GB. | Watch |
| Heat | State "serious" from photo 4 to the end. The phone was hot. | Risk |

## Notes

- Species needs the guard. Without it, 33 of 100 photos got a species name. With the Apple subjects as the animal
  cue (`compare/guard.ts`), 17 did. The owner judged the kept names as good.
- The species gap to the Mac is JPEG decoder noise near the 0.5 limit. With identical pixels, 91 of 92 match.
- Battery cost is unknown: all runs were on a charger.
- Approach A (small Qwen model on MLX Swift) was not tried. Apple's model was good enough.

## Next

1. Decide on the full app (stage 3). Plan for batches on a charger, and a thermal pause.
2. Measure battery in a run off the charger, in short batches.
3. Stage 2: the Worker route for phone ingest. Check Worker CPU and D1 cost in that stage.

Worker CPU and D1: this test changes nothing.
