"""THROWAWAY spike: convert the BioCLIP 2.5 Huge image encoder to Core ML (fp16) and check it against PyTorch.

Usage: python bioclip.py <out_dir> <image> [<image> ...]
"""
import os
import sys

os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")

import coremltools as ct
import numpy as np
import open_clip
import torch
import torch.nn.functional as F
from PIL import Image

MODEL_ID = "hf-hub:imageomics/bioclip-2.5-vith14"
SIZE = 224


class ImageEncoder(torch.nn.Module):
    """Input: RGB in 0..1. The CLIP normalization is inside, so the app passes a plain image."""

    def __init__(self, visual, mean, std):
        super().__init__()
        self.visual = visual
        self.register_buffer("mean", torch.tensor(mean).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor(std).view(1, 3, 1, 1))

    def forward(self, image):
        return F.normalize(self.visual((image - self.mean) / self.std), dim=-1)


def main(out_dir, images):
    torch.backends.mha.set_fastpath_enabled(False)  # the fused attention op has no Core ML conversion
    model, _, preprocess = open_clip.create_model_and_transforms(MODEL_ID)
    model.eval()
    norm = preprocess.transforms[-1]
    print("preprocess:", preprocess, flush=True)
    encoder = ImageEncoder(model.visual, norm.mean, norm.std).eval()

    with torch.no_grad():
        traced = torch.jit.trace(encoder, torch.rand(1, 3, SIZE, SIZE))
    ml = ct.convert(
        traced,
        inputs=[ct.ImageType(name="image", shape=(1, 3, SIZE, SIZE), scale=1 / 255.0, color_layout=ct.colorlayout.RGB)],
        outputs=[ct.TensorType(name="embedding")],
        minimum_deployment_target=ct.target.iOS18,
        compute_precision=ct.precision.FLOAT16,
    )
    path = os.path.join(out_dir, "BioCLIPImage.mlpackage")
    ml.save(path)
    print("saved", path, flush=True)

    # Same crop for both sides: this measures the conversion, not the resize filter.
    crop = open_clip.transform.image_transform(SIZE, is_train=False)
    resize_only = type(crop)(crop.transforms[:2])  # resize shortest edge, center crop
    for f in images:
        img = resize_only(Image.open(f).convert("RGB")).convert("RGB")
        x = torch.from_numpy(np.asarray(img).copy()).permute(2, 0, 1).float().unsqueeze(0) / 255.0
        with torch.no_grad():
            want = encoder(x)[0].numpy()
        got = np.asarray(ml.predict({"image": img})["embedding"], dtype=np.float32)[0]
        got /= np.linalg.norm(got)
        print(f"cosine {float(want @ got):.5f}  {os.path.basename(f)}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
