"""THROWAWAY spike: convert the OWLv2 bird detector to Core ML and check it against PyTorch.

The only query is "a bird" (as in agent/sidecar/species_server.py), so its text embedding is a constant
inside the model and the app needs no tokenizer or text encoder.

Usage: python owlv2.py <out_dir> <fp16|fp32> <image> [<image> ...]
"""
import os
import sys

os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")

import coremltools as ct
import numpy as np
import torch
from coremltools.converters.mil.frontend.torch.ops import expand
from coremltools.converters.mil.frontend.torch.torch_op_registry import register_torch_op
from PIL import Image
from transformers import Owlv2ForObjectDetection, Owlv2Processor

DETECTOR = "google/owlv2-base-patch16-ensemble"
SIZE = 960
MEAN, STD = (0.48145466, 0.4578275, 0.40821073), (0.26862954, 0.26130258, 0.27577711)


@register_torch_op
def broadcast_to(context, node):
    expand(context, node)  # same inputs and result as torch "expand", which coremltools converts


class BirdDetector(torch.nn.Module):
    """Input: a square RGB image in 0..1. Output: per-patch bird score and box (cx, cy, w, h in 0..1)."""

    def __init__(self, model, query):
        super().__init__()
        self.model = model
        self.register_buffer("query", query)  # [1, 1, D]
        self.register_buffer("mean", torch.tensor(MEAN).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor(STD).view(1, 3, 1, 1))

    def forward(self, image):
        pixels = (image - self.mean) / self.std
        feature_map = self.model.image_embedder(pixel_values=pixels)[0]
        b, h, w, d = feature_map.shape
        feats = feature_map.reshape(b, h * w, d)
        boxes = self.model.box_predictor(feats, feature_map)
        # The library's class head for one query, written with a matmul: Core ML cannot convert its einsum.
        head = self.model.class_head
        emb = head.dense0(feats)
        emb = emb / (torch.linalg.norm(emb, dim=-1, keepdim=True) + 1e-6)
        query = self.query / (torch.linalg.norm(self.query, dim=-1, keepdim=True) + 1e-6)
        logits = torch.matmul(emb, query.transpose(1, 2))
        logits = (logits + head.logit_shift(feats)) * (head.elu(head.logit_scale(feats)) + 1)
        return torch.sigmoid(logits[..., 0]), boxes


def square(image):
    """Pad to a square with gray at the bottom and right (as the detector's processor does), then resize."""
    side = max(image.size)
    canvas = Image.new("RGB", (side, side), (128, 128, 128))
    canvas.paste(image, (0, 0))
    return canvas.resize((SIZE, SIZE), Image.BILINEAR)


def main(out_dir, precision, images):
    processor = Owlv2Processor.from_pretrained(DETECTOR)
    model = Owlv2ForObjectDetection.from_pretrained(DETECTOR, attn_implementation="eager").eval()
    sample = processor(text=[["a bird"]], images=Image.open(images[0]).convert("RGB"), return_tensors="pt")
    with torch.no_grad():
        full = model(**sample)
        query = full.text_embeds.reshape(1, 1, -1)
    detector = BirdDetector(model, query).eval()

    # The wrapper must agree with the library's own forward before it is converted.
    mean, std = torch.tensor(MEAN).view(1, 3, 1, 1), torch.tensor(STD).view(1, 3, 1, 1)
    x = sample["pixel_values"] * std + mean
    with torch.no_grad():
        scores, boxes = detector(x)
    want = torch.sigmoid(full.logits[..., 0])
    print(f"wrapper vs library: max score diff {float((scores - want).abs().max()):.5f}, "
          f"max box diff {float((boxes - full.pred_boxes).abs().max()):.5f}", flush=True)

    with torch.no_grad():
        traced = torch.jit.trace(detector, torch.rand(1, 3, SIZE, SIZE), check_trace=False)
    ml = ct.convert(
        traced,
        inputs=[ct.ImageType(name="image", shape=(1, 3, SIZE, SIZE), scale=1 / 255.0, color_layout=ct.colorlayout.RGB)],
        outputs=[ct.TensorType(name="scores"), ct.TensorType(name="boxes")],
        minimum_deployment_target=ct.target.iOS18,
        compute_precision=ct.precision.FLOAT16 if precision == "fp16" else ct.precision.FLOAT32,
    )
    path = os.path.join(out_dir, "OWLv2Bird.mlpackage")
    ml.save(path)
    print("saved", path, flush=True)

    for f in images:
        img = square(Image.open(f).convert("RGB"))
        x = torch.from_numpy(np.asarray(img).copy()).permute(2, 0, 1).float().unsqueeze(0) / 255.0
        with torch.no_grad():
            s, b = detector(x)
        out = ml.predict({"image": img})
        got_s, got_b = np.asarray(out["scores"])[0], np.asarray(out["boxes"])[0]
        keep = s[0].numpy() >= 0.15
        box_diff = float(np.abs(b[0].numpy()[keep] - got_b[keep]).max()) if keep.any() else 0.0
        print(f"{os.path.basename(f)}: hits torch {int(keep.sum())} coreml {int((got_s >= 0.15).sum())}, "
              f"max score diff {float(np.abs(s[0].numpy() - got_s).max()):.4f}, box diff on hits {box_diff:.4f}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
