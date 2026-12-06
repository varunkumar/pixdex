"""THROWAWAY: compares the face results that the iPhone made with insightface on the same copies.

Usage: python3 phone.py <folder with report.json and compare/>
Run with a Python that has insightface. The photos stay on this computer.
For species, use species.py --report.
"""
import json
import sys

import cv2
import numpy as np
from insightface.app import FaceAnalysis

data = sys.argv[1]
with open(f"{data}/report.json") as f:
    report = json.load(f)
app = FaceAnalysis(name="buffalo_l", providers=["CPUExecutionProvider"])
app.prepare(ctx_id=0, det_size=(640, 640))


def overlap(a, b):
    inner = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return inner / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inner + 1e-9)


read = [p for p in report["photos"] if p.get("file")]
mac = phone = same = 0
cosines = []
for photo in read:
    reference = app.get(cv2.imread(f"{data}/compare/{photo['file']}"))
    mine = list(photo["faces"])
    mac, phone, same = mac + len(reference), phone + len(mine), same + (len(reference) == len(mine))
    for face in reference:
        best = max(mine, key=lambda m: overlap(face.bbox, m["bbox"]), default=None)
        if best and overlap(face.bbox, best["bbox"]) >= 0.5:
            mine.remove(best)
            cosines.append(float(np.dot(face.normed_embedding, best["embedding"])))
print(f"RESULT photos {len(read)}, same face count {same}; faces Mac {mac}, phone {phone}, matched {len(cosines)}")
if cosines:
    print(f"RESULT cosine median {np.median(cosines):.4f}, lowest {min(cosines):.4f}")
for photo in report["photos"]:
    for key in ("error", "speciesError"):
        if photo.get(key):
            print(f"RESULT {key} ({photo.get('type')}): {photo[key]}")
for key in ("faceSeconds", "speciesSeconds"):
    values = [p[key] for p in read]
    print(f"RESULT {key} median {np.median(values):.3f}, largest {max(values):.3f}")
print(f"RESULT total {report['seconds']:.0f} s, load {report['modelLoadSeconds']:.1f} + "
      f"{report['speciesLoadSeconds']:.1f} s, peak {report['peakMemoryMB']:.0f} MB, "
      f"battery {report['batteryStart']} to {report['batteryEnd']}, charging {report['charging']}, "
      f"highest thermal state {max(report['thermal'], default=0)}")
