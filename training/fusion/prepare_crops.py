"""Fusion AI data step (D2-D4): crop every fracture box that has an unambiguous class.

Input (local, never committed):
  - GRAZPEDWRI-DX Pascal VOC boxes (folder_structure/pascalvoc/*.xml)
  - GRAZPEDWRI-DX images (images_part1..4/*.png)
  - dataset.csv (AO codes, sex, age in years)
  - the YOLO patient split (Archive/results-yolov8m-wrist-fracture/split.csv)

Rules:
  - A box gets a class only when its radiograph has exactly one class (labels.py).
    Radiographs with several classes are skipped, because the codes are not tied
    to boxes (see docs/story_points.md, D2).
  - The split comes from split.csv, so no patient is in two splits (D3).
  - Each crop is the box plus 15% padding, resized to CROP_SIZE pixels (D4).

Output: CROP_DIR/<split>/<class>/<stem>_<n>.png and CROP_DIR/manifest.csv.
"""
import csv
import glob
import os
import re
import sys
from collections import Counter, defaultdict

from PIL import Image

from training.fusion.imaging import to_gray8
from training.fusion.labels import fracture_classes

DATA = os.environ.get("GRAZ_DIR", "D:/FYP/PROJECT WORK/ai data/grazpedwri-dx-download")
SPLIT_CSV = os.environ.get("SPLIT_CSV", "D:/FYP/PROJECT WORK/ai data/Archive/results-yolov8m-wrist-fracture/split.csv")
CROP_DIR = os.environ.get("CROP_DIR", "D:/FYP/PROJECT WORK/ai data/fusion_crops")
CROP_SIZE = 224
PAD = 0.15


def _tag(text, name):
    m = re.search(rf"<{name}>(.*?)</{name}>", text, re.S)
    return re.sub(r"\s+", "", m.group(1)) if m else ""


def read_fracture_boxes(xml_path):
    text = open(xml_path, encoding="utf-8", errors="ignore").read()
    boxes = []
    for m in re.finditer(r"<object>(.*?)</object>", text, re.S):
        obj = m.group(1)
        if _tag(obj, "name") != "fracture":
            continue
        boxes.append(tuple(int(_tag(obj, k)) for k in ("xmin", "ymin", "xmax", "ymax")))
    return boxes


def padded(box, w, h):
    x0, y0, x1, y1 = box
    pw, ph = (x1 - x0) * PAD, (y1 - y0) * PAD
    return (max(0, x0 - pw), max(0, y0 - ph), min(w, x1 + pw), min(h, y1 + ph))


def main():
    meta = {r["filestem"]: r for r in csv.DictReader(open(f"{DATA}/dataset.csv", encoding="utf-8-sig"))}
    split = {r["filestem"]: (r["split"], r["patient"]) for r in csv.DictReader(open(SPLIT_CSV))}
    image_files = {}
    for part in glob.glob(f"{DATA}/images_part*"):
        for p in glob.glob(f"{part}/*.png"):
            image_files[os.path.basename(p)[:-4]] = p

    # D3 check: no patient in two splits
    seen = defaultdict(set)
    for stem, (sp, pid) in split.items():
        seen[pid].add(sp)
    leaks = [pid for pid, sps in seen.items() if len(sps) > 1]
    if leaks:
        sys.exit(f"patient split leak: {leaks[:5]}")

    rows, stats = [], Counter()
    for xml in glob.glob(f"{DATA}/folder_structure/pascalvoc/*.xml"):
        stem = os.path.basename(xml)[:-4]
        boxes = read_fracture_boxes(xml)
        if not boxes:
            continue
        classes = fracture_classes(meta.get(stem, {}).get("ao_classification", ""))
        if len(classes) != 1 or stem not in split or stem not in image_files:
            stats["skipped image (no single class, or no split/image)"] += 1
            continue
        cls = next(iter(classes))
        sp, pid = split[stem]
        m = meta[stem]
        age_months = round(float(m["age"]) * 12, 1) if m.get("age") else ""
        img = to_gray8(Image.open(image_files[stem]))
        w, h = img.size
        out_dir = os.path.join(CROP_DIR, sp, cls)
        os.makedirs(out_dir, exist_ok=True)
        for i, box in enumerate(boxes):
            x0, y0, x1, y1 = padded(box, w, h)
            if x1 - x0 < 8 or y1 - y0 < 8:
                stats["box too small"] += 1
                continue
            crop = img.crop((int(x0), int(y0), int(x1), int(y1))).resize((CROP_SIZE, CROP_SIZE), Image.BILINEAR)
            rel = os.path.join(sp, cls, f"{stem}_{i}.png")
            crop.save(os.path.join(CROP_DIR, rel))
            rows.append({"crop": rel, "split": sp, "class": cls, "patient": pid, "stem": stem,
                         "sex": m.get("gender", ""), "age_months": age_months})
            stats[f"crops {sp}/{cls}"] += 1

    os.makedirs(CROP_DIR, exist_ok=True)
    with open(os.path.join(CROP_DIR, "manifest.csv"), "w", newline="", encoding="utf-8") as f:
        wr = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        wr.writeheader()
        wr.writerows(rows)
    for k in sorted(stats):
        print(f"{stats[k]:6d}  {k}")
    print("manifest rows:", len(rows))


if __name__ == "__main__":
    main()
