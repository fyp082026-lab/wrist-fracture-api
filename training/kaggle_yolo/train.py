"""Train the YOLOv8m wrist fracture model on a Kaggle GPU.

Runs as a Kaggle script (see kernel-metadata.json). It trains on the dataset
attached to the kernel, evaluates on the held-out TEST split, and writes the
weights and metrics to /kaggle/working so they can be downloaded.

Nothing here touches the production server. Compare the printed test metrics
with the current model before copying best.pt into the server's models folder.
"""

import glob
import json
import os
import subprocess
import sys

# Same settings as the original training run (ai data/Archive/.../args.yaml).
BASE_MODEL = "yolov8m.pt"
EPOCHS = 100
PATIENCE = 30
IMGSZ = 640
BATCH = 16
SEED = 0
RUN_NAME = "yolov8m_wrist"
OUT_DIR = "/kaggle/working"

# Classes must match the dataset's data.yaml (9 classes, same order as before).
EXPECTED_NAMES = [
    "boneanomaly", "bonelesion", "foreignbody", "fracture", "metal",
    "periostealreaction", "pronatorsign", "softtissue", "text",
]


def ensure_ultralytics():
    try:
        import ultralytics  # noqa: F401
    except ImportError:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "ultralytics"])


def find_data_yaml():
    """Kaggle mounts attached datasets under /kaggle/input. Find the one with data.yaml."""
    override = os.environ.get("DATA_YAML")
    if override:
        return override
    matches = sorted(glob.glob("/kaggle/input/**/data.yaml", recursive=True))
    if not matches:
        raise SystemExit("No data.yaml found under /kaggle/input. Attach the wrist dataset to the kernel.")
    return matches[0]


def write_local_data_yaml(original_yaml):
    """The original data.yaml uses a path from the old machine. Rewrite it to this dataset's folder."""
    import yaml

    with open(original_yaml, encoding="utf-8") as f:
        cfg = yaml.safe_load(f)

    names = cfg["names"]
    if isinstance(names, dict):
        names = [names[i] for i in sorted(names)]
    if names != EXPECTED_NAMES:
        raise SystemExit(f"Dataset classes differ from the trained model: {names}")

    dataset_root = os.path.dirname(original_yaml)
    cfg["path"] = dataset_root
    out = os.path.join(OUT_DIR, "data_local.yaml")
    with open(out, "w", encoding="utf-8") as f:
        yaml.safe_dump(cfg, f, sort_keys=False)
    return out


def main():
    ensure_ultralytics()
    from ultralytics import YOLO

    data_yaml = write_local_data_yaml(find_data_yaml())
    print("Using data:", data_yaml, flush=True)

    model = YOLO(BASE_MODEL)
    model.train(
        data=data_yaml,
        epochs=EPOCHS,
        patience=PATIENCE,
        imgsz=IMGSZ,
        batch=BATCH,
        seed=SEED,
        project=OUT_DIR,
        name=RUN_NAME,
        exist_ok=True,
    )

    best = os.path.join(OUT_DIR, RUN_NAME, "weights", "best.pt")
    print("Best weights:", best, flush=True)

    # Evaluate on the TEST split (not used for choosing the epoch).
    best_model = YOLO(best)
    metrics = best_model.val(data=data_yaml, split="test", imgsz=IMGSZ, verbose=False)
    report = {
        "precision": float(metrics.box.mp),
        "recall": float(metrics.box.mr),
        "mAP50": float(metrics.box.map50),
        "mAP50_95": float(metrics.box.map),
        "note": "test split; compare with precision 0.74, recall 0.53, mAP50 0.56 (val split) of the current model",
    }
    with open(os.path.join(OUT_DIR, "test_metrics.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print("TEST METRICS:", json.dumps(report, indent=2), flush=True)


if __name__ == "__main__":
    main()
