"""THROWAWAY: converts the buffalo_l face models (det_10g, w600k_r50) to Core ML.

Uses your local files in ~/.insightface. The weights are for non-commercial, personal use only.
Needs coremltools, torch, onnx, onnx2torch and onnxruntime.
Usage: python3 faces.py <output folder>
"""
import os
import sys

import coremltools as ct
import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnx2torch import convert
from PIL import Image

ROOT = os.path.expanduser("~/.insightface/models/buffalo_l")
STRIDES = ("8", "16", "32")
MODELS = [
    # file, output name, input side, pixel std, output names
    ("det_10g", "FaceDetector", 640, 128.0, [k + s for k in ("scores", "boxes", "points") for s in STRIDES]),
    ("w600k_r50", "FaceEmbedder", 112, 127.5, ["embedding"]),
]


def build(name, out_name, side, std, outputs, folder):
    path = f"{ROOT}/{name}.onnx"
    model = onnx.load(path)
    dims = model.graph.input[0].type.tensor_type.shape.dim
    for dim, value in zip(dims, (1, 3, side, side)):
        dim.dim_value = value
    net = convert(model).eval()
    example = torch.zeros(1, 3, side, side)
    with torch.no_grad():
        traced = torch.jit.trace(net, example, strict=False)
    image = ct.ImageType(name="image", shape=(1, 3, side, side), scale=1 / std,
                         bias=[-127.5 / std] * 3, color_layout=ct.colorlayout.RGB)
    mlmodel = ct.convert(traced, inputs=[image], outputs=[ct.TensorType(name=n) for n in outputs],
                         minimum_deployment_target=ct.target.iOS18, compute_precision=ct.precision.FLOAT16)
    target = f"{folder}/{out_name}.mlpackage"
    mlmodel.save(target)

    # Check against ONNX Runtime on the same input.
    pixels = np.random.default_rng(1).integers(0, 255, (side, side, 3), dtype=np.uint8)
    x = ((pixels.astype(np.float32) - 127.5) / std).transpose(2, 0, 1)[None]
    session = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
    expected = session.run(None, {session.get_inputs()[0].name: x})
    got = mlmodel.predict({"image": Image.fromarray(pixels)})
    for n, want in zip(outputs, expected):
        diff = np.abs(np.asarray(got[n]).reshape(want.shape) - want).max()
        print(f"{out_name} {n}: largest difference {diff:.4f} (value range {np.abs(want).max():.3f})")


if __name__ == "__main__":
    for spec in MODELS:
        build(*spec, sys.argv[1])
