"""Fusion AI data step (D5): bone age for every radiograph that has a crop.

Runs the same bone-age model the server uses (analysis_server/inference.py) on each
full radiograph, with its gender. Output: CROP_DIR/bone_age.csv (stem, bone_age_months,
status). Restartable: stems already in the output file are skipped.
Chronological age stays in the manifest (age_months) for comparison.

Run from the repository root:  python -m training.fusion.bone_age_crops
"""
import csv
import glob
import os
import sys
import time

from PIL import Image

from analysis_server import inference
from training.fusion.imaging import to_gray8

DATA = os.environ.get("GRAZ_DIR", "D:/FYP/PROJECT WORK/ai data/grazpedwri-dx-download")
CROP_DIR = os.environ.get("CROP_DIR", "D:/FYP/PROJECT WORK/ai data/fusion_crops")
OUT = os.path.join(CROP_DIR, "bone_age.csv")


def main():
    manifest = list(csv.DictReader(open(os.path.join(CROP_DIR, "manifest.csv"), encoding="utf-8")))
    stems = {}
    for r in manifest:
        stems.setdefault(r["stem"], r["sex"])  # column name kept as in the CSV
    done = set()
    if os.path.exists(OUT):
        done = {r["stem"] for r in csv.DictReader(open(OUT, encoding="utf-8"))}
    todo = [s for s in stems if s not in done]
    images = {}
    for part in glob.glob(f"{DATA}/images_part*"):
        for p in glob.glob(f"{part}/*.png"):
            images[os.path.basename(p)[:-4]] = p
    print(f"radiographs: {len(stems)}, already done: {len(done)}, to do: {len(todo)}", flush=True)

    new = not os.path.exists(OUT)
    with open(OUT, "a", newline="", encoding="utf-8") as f:
        wr = csv.DictWriter(f, fieldnames=["stem", "bone_age_months", "status"])
        if new:
            wr.writeheader()
        t0 = time.time()
        for i, stem in enumerate(todo, 1):
            gender = stems[stem]
            if stem not in images or gender not in ("M", "F"):
                wr.writerow({"stem": stem, "bone_age_months": "", "status": "no image or gender"})
                continue
            try:
                img = to_gray8(Image.open(images[stem])).convert("RGB")
                months = inference.predict_bone_age(img, gender)
                wr.writerow({"stem": stem, "bone_age_months": round(float(months), 1), "status": "ok"})
            except Exception as e:  # keep going; one bad image must not stop the run
                wr.writerow({"stem": stem, "bone_age_months": "", "status": f"error: {e}"[:120]})
            if i % 200 == 0:
                f.flush()
                rate = (time.time() - t0) / i
                print(f"{i}/{len(todo)}  {rate:.2f}s each, about {rate * (len(todo) - i) / 60:.0f} min left", flush=True)
    print("done", flush=True)


if __name__ == "__main__":
    sys.exit(main())
