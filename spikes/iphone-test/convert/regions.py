"""THROWAWAY: converts the Mac species region caches (text embeddings) to flat files for the app.

Reads <regions folder>/<name>.bioclip-2.5.v2.npz, which the species sidecar made. It does not change them.
Usage: python3 regions.py <regions folder> <output folder> <name> [<name> ...]
"""
import json
import os
import sys

os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")

import numpy as np
import open_clip

source, target, names = sys.argv[1], sys.argv[2], sys.argv[3:]
os.makedirs(target, exist_ok=True)
model, _, _ = open_clip.create_model_and_transforms("hf-hub:imageomics/bioclip-2.5-vith14")
logit_scale = float(model.logit_scale.exp())
for name in names:
    data = np.load(f"{source}/{name}.bioclip-2.5.v2.npz", allow_pickle=False)
    emb = data["emb"].astype("<f4")
    emb.tofile(f"{target}/{name}.bin")
    with open(f"{target}/{name}.json", "w") as f:
        json.dump({"logitScale": logit_scale, "dimensions": emb.shape[1], "meta": json.loads(str(data["meta"]))}, f)
    print(f"{name}: {emb.shape[0]} species, logit scale {logit_scale:.3f}")
