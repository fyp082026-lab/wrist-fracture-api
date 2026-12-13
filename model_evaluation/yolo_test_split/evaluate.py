"""Image-level evaluation of the YOLOv8m fracture model on the held-out TEST split, in two ways:

  as_is  : the 16-bit radiograph rescaled to 8-bit (no re-encoding)
  app    : the same image as the phone app sends it: long edge at most 2048 px, JPEG quality 0.9,
           then decoded again (the server decodes the uploaded JPEG)

Ground truth: an image is "fracture" when its XML has at least one box named fracture.
A prediction is "fracture" when the best fracture box has confidence >= threshold.

Usage (from the repo root):
  python model_evaluation/yolo_test_split/evaluate.py --data "D:/FYP/PROJECT WORK/ai data/grazpedwri-dx-download" \
      --split-csv "D:/FYP/PROJECT WORK/ai data/Archive/results-yolov8m-wrist-fracture/split.csv" \
      --weights "D:/FYP/PROJECT WORK/ai data/Archive/results-yolov8m-wrist-fracture/yolov8m_wrist_best.pt" \
      --out model_evaluation/yolo_test_split/results.json
Writes one row per image to the CSV next to --out, and the summary to --out.
"""
import argparse, csv, glob, io, json, os, re, sys
import numpy as np
from PIL import Image

THRESHOLDS = [0.25, 0.5, 0.65]
MAX_EDGE, JPEG_Q = 2048, 90  # app: maxWidth/maxHeight 2048, JPEG quality 0.9


def to_gray8(img):
    """Same rule as the Fusion data step: each 16-bit image is rescaled by its own 0.5-99.5 percentiles."""
    if img.mode not in ("I", "I;16", "I;16B", "F"):
        return img.convert("L")
    a = np.asarray(img).astype(np.float32)
    lo, hi = np.percentile(a, [0.5, 99.5])
    if hi <= lo:
        hi = lo + 1.0
    return Image.fromarray((np.clip((a - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8), mode="L")


def app_pipeline(rgb):
    w, h = rgb.size
    if max(w, h) > MAX_EDGE:
        s = MAX_EDGE / max(w, h)
        rgb = rgb.resize((round(w * s), round(h * s)), Image.BILINEAR)
    buf = io.BytesIO()
    rgb.save(buf, "JPEG", quality=JPEG_Q)
    buf.seek(0)
    return Image.open(buf).convert("RGB")


def gt_fracture(xml_path):
    text = open(xml_path, encoding="utf-8", errors="ignore").read()
    return any(n.strip() == "fracture" for n in re.findall(r"<name>(.*?)</name>", text, re.S))


def metrics(rows, key, thr):
    tp = sum(1 for r in rows if r["gt"] and r[key] >= thr)
    fn = sum(1 for r in rows if r["gt"] and r[key] < thr)
    fp = sum(1 for r in rows if not r["gt"] and r[key] >= thr)
    tn = sum(1 for r in rows if not r["gt"] and r[key] < thr)
    div = lambda a, b: round(a / b, 4) if b else None
    return {"threshold": thr, "tp": tp, "fp": fp, "fn": fn, "tn": tn,
            "sensitivity": div(tp, tp + fn), "specificity": div(tn, tn + fp), "ppv": div(tp, tp + fp)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--split-csv", required=True)
    ap.add_argument("--weights", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()

    from ultralytics import YOLO
    model = YOLO(a.weights)
    fracture_idx = [i for i, n in model.names.items() if n == "fracture"][0]

    test = [r["filestem"] for r in csv.DictReader(open(a.split_csv, encoding="utf-8-sig")) if r["split"] == "test"]
    if a.limit:
        test = test[:a.limit]
    images = {}
    for part in glob.glob(os.path.join(a.data, "images_part*")):
        for p in glob.glob(os.path.join(part, "*.png")):
            images[os.path.basename(p)[:-4]] = p

    rows = []
    for n, stem in enumerate(test, 1):
        if stem not in images:
            continue
        gt = gt_fracture(os.path.join(a.data, "folder_structure", "pascalvoc", stem + ".xml"))
        base = to_gray8(Image.open(images[stem])).convert("RGB")
        scores = {}
        for key, img in (("as_is", base), ("app", app_pipeline(base))):
            r = model(np.asarray(img), imgsz=640, conf=0.001, verbose=False)[0]
            best = [float(b.conf[0]) for b in r.boxes if int(b.cls[0]) == fracture_idx]
            scores[key] = max(best) if best else 0.0
        rows.append({"stem": stem, "gt": gt, **scores})
        if n % 100 == 0:
            print(f"{n}/{len(test)} done", flush=True)

    summary = {"images": len(rows), "fracture_images": sum(r["gt"] for r in rows),
               "thresholds": THRESHOLDS, "pipelines": {}}
    for key in ("as_is", "app"):
        summary["pipelines"][key] = [metrics(rows, key, t) for t in THRESHOLDS]
    # how much the app's re-encoding moves each image's fracture score
    diffs = [abs(r["app"] - r["as_is"]) for r in rows]
    summary["score_change_app_vs_as_is"] = {"mean_abs": round(float(np.mean(diffs)), 4),
                                            "max_abs": round(float(np.max(diffs)), 4)}
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    json.dump(summary, open(a.out, "w"), indent=2)
    with open(os.path.splitext(a.out)[0] + ".csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["stem", "gt", "as_is", "app"])
        w.writeheader(); w.writerows(rows)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
