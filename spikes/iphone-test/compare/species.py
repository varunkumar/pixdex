"""THROWAWAY: compares the app's species code with the Mac species sidecar on the same images.

Usage: python3 species.py <models> <app regions> <sidecar regions> <region> <work folder> <tsx> <image> [...]
       python3 species.py --report <report.json> <copies folder> <sidecar regions> <work folder> <tsx>
The first form runs the app code on this Mac. The second form reads the results that the iPhone made, each with its region.
Run with the Python that runs the species sidecar. The images stay on this computer.
"""
import glob
import json
import os
import shutil
import subprocess
import sys

here = os.path.dirname(os.path.abspath(__file__))
if sys.argv[1] == "--report":
    report_file, copies, sidecar_regions, work, tsx = sys.argv[2:7]
    os.makedirs(work, exist_ok=True)
    with open(report_file) as f:
        photos = {f"{copies}/{p['speciesFile']}": p for p in json.load(f)["photos"] if p.get("species")}
    ours = {path: p["species"] for path, p in photos.items()}
    regions = {path: p["region"] for path, p in photos.items()}
else:
    models, app_regions, sidecar_regions, region, work, tsx, *images = sys.argv[1:]
    os.makedirs(work, exist_ok=True)
    pipeline = f"{here}/../app/Sources/Pipeline"
    binary = f"{work}/species"
    shutil.copy(f"{here}/species_main.swift", f"{work}/main.swift")  # top-level code needs this name
    subprocess.run(["swiftc", "-O", "-o", binary, f"{pipeline}/Images.swift", f"{pipeline}/Resample.swift",
                    f"{pipeline}/Species.swift", f"{work}/main.swift"], check=True)
    ours = json.loads(subprocess.run([binary, models, app_regions, region, *images],
                                     check=True, capture_output=True).stdout)
    regions = {path: region for path in ours}

for name in sorted(set(regions.values())):
    cached = f"{sidecar_regions}/{name}.bioclip-2.5.v2.npz"
    if not os.path.exists(cached):  # the sidecar would build and write it
        sys.exit(f"no cache {cached}")
os.environ["SPECIES_REGIONS_DIR"] = sidecar_regions
sys.path.insert(0, f"{here}/../../../agent/sidecar")
sys.dont_write_bytecode = True
import species_server  # noqa: E402  the real Mac code
from PIL import Image  # noqa: E402

reference = {path: species_server.identify(Image.open(path).convert("RGB"), regions[path]) for path in ours}


def decide(detections, name):
    target = f"{work}/{name}.json"
    with open(target, "w") as f:
        json.dump(detections, f)
    return json.loads(subprocess.run([tsx, f"{here}/decide.ts", target], check=True, capture_output=True).stdout)


mac, app = decide(reference, "mac"), decide(ours, "app")
same = sum(mac[k] == app[k] for k in ours)
with_species = [k for k in ours if mac[k] or app[k]]
same_top = sum(reference[k]["whole"][0][1] == ours[k]["whole"][0][1] for k in ours)
same_boxes = sum(len(reference[k]["boxes"]) == len(ours[k]["boxes"]) for k in ours)
for k in ours:
    if mac[k] != app[k]:
        print(f"differs {os.path.basename(k)}: Mac {mac[k]} {reference[k]['whole'][0][3]}, "
              f"app {app[k]} {ours[k]['whole'][0][3]}")
print(f"RESULT photos {len(ours)}: same decision {same}, same best whole-frame name {same_top}, "
      f"same number of bird boxes {same_boxes}")
print(f"RESULT photos with a species on either side {len(with_species)}, "
      f"same decision {sum(mac[k] == app[k] for k in with_species)}")
