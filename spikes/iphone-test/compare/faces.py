"""THROWAWAY: compares the app's face code (Core ML) with insightface on the same images.

Usage: python3 faces.py <models folder> <work folder> <image> [<image> ...]
Run with a Python that has insightface (the one that runs the face sidecar).
"""
import json
import os
import subprocess
import sys

import cv2
import numpy as np
from insightface.app import FaceAnalysis
from PIL import Image, ImageOps

here = os.path.dirname(os.path.abspath(__file__))
models, work, images = sys.argv[1], sys.argv[2], sys.argv[3:]
os.makedirs(work, exist_ok=True)

prepared = []
for number, path in enumerate(images):
    image = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    image.thumbnail((1280, 1280), Image.LANCZOS)
    target = f"{work}/{number:03d}.jpg"
    image.save(target, quality=90)
    prepared.append(target)

binary = f"{work}/faces"
pipeline = f"{here}/../app/Sources/Pipeline"
subprocess.run(["swiftc", "-O", "-o", binary, f"{pipeline}/Images.swift", f"{pipeline}/Faces.swift",
                f"{here}/main.swift"], check=True)
ours = json.loads(subprocess.run([binary, models, *prepared], check=True, capture_output=True).stdout)

app = FaceAnalysis(name="buffalo_l", providers=["CPUExecutionProvider"])
app.prepare(ctx_id=0, det_size=(640, 640))
cosines, mac_total, ours_total = [], 0, 0
for path in prepared:
    reference = app.get(cv2.imread(path))
    mine = ours[os.path.basename(path)]
    mac_total += len(reference)
    ours_total += len(mine)
    for face in reference:
        best = max(mine, key=lambda m: float(np.dot(face.normed_embedding, m["embedding"])), default=None)
        cosine = float(np.dot(face.normed_embedding, best["embedding"])) if best else 0.0
        shift = np.abs(np.array(best["bbox"]) - face.bbox).max() if best else -1
        cosines.append(cosine)
        print(f"{os.path.basename(path)}: cosine {cosine:.4f}, box difference {shift:.1f} px")
print(f"faces: Mac {mac_total}, app code {ours_total}; "
      f"median cosine {np.median(cosines) if cosines else 0:.4f}, lowest {min(cosines, default=0):.4f}")
