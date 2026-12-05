"""Fusion AI: classifies each fracture box as physeal, metaphyseal or shaft (AO segment),
using an EfficientNet-B0 crop classifier that also reads the bone age and sex.

FLOW: main.py /analyze -> inference.detect_fractures() gives the boxes and
inference.predict_bone_age() gives the age -> predict_boxes() labels each box ->
results.build_result() stores the labels.

The weights file models/fusion_best.pt is produced by training/fusion/train.py.
Until that file exists, fusion_model is None and /analyze refuses the fusion mode
with a clear 503 message. Nothing is ever shown as a fusion result without weights.
"""
import os

import numpy as np
import timm
import torch
import torch.nn as nn
from PIL import Image

CLASSES = ("physeal", "metaphyseal", "shaft")
FUSION_PATH = "models/fusion_best.pt"
CROP_SIZE = 224
PAD = 0.15  # same padding as training/fusion/prepare_crops.py
BONE_AGE_SCALE = 120.0  # same scale as training/fusion/model.py


class CropClassifier(nn.Module):
    """Same layout as training/fusion/model.py (use_clinical=True). The weights must match."""

    def __init__(self):
        super().__init__()
        self.backbone = timm.create_model("efficientnet_b0", pretrained=False, in_chans=1, num_classes=0)
        feat = self.backbone.num_features
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(feat + 2, 128), nn.ReLU(),
                                  nn.Linear(128, len(CLASSES)))

    def forward(self, crop, bone_age_months, sex):
        f = self.backbone(crop)
        clin = torch.stack([bone_age_months / BONE_AGE_SCALE, sex.float()], dim=1)
        return self.head(torch.cat([f, clin], dim=1))


def to_gray8(img):
    """16-bit radiographs -> 0-255 grayscale (same rule as training/fusion/imaging.py).
    A plain convert("L") would clip them to white."""
    if img.mode not in ("I", "I;16", "I;16B", "F"):
        return img.convert("L")
    a = np.asarray(img).astype(np.float32)
    lo, hi = np.percentile(a, [0.5, 99.5])
    if hi <= lo:
        hi = lo + 1.0
    scaled = np.clip((a - lo) / (hi - lo), 0.0, 1.0) * 255.0
    return Image.fromarray(scaled.astype(np.uint8), mode="L")


# Loaded once at start-up when the weights exist. fusion_error says why it is missing.
fusion_model = None
fusion_error = None
try:
    if os.path.exists(FUSION_PATH):
        fusion_model = CropClassifier()
        state = torch.load(FUSION_PATH, map_location="cpu", weights_only=True)
        fusion_model.load_state_dict(state, strict=True)
        fusion_model.eval()
    else:
        fusion_error = f"{FUSION_PATH} not found: the Fusion AI model is not trained yet"
except Exception as e:  # keep the API up even if the fusion model fails to load
    fusion_model = None
    fusion_error = str(e)
    print("Fusion AI model failed to load:", e, flush=True)


def _crop(gray, box):
    """Padded crop of one fracture box, resized to CROP_SIZE (as in training)."""
    x0, y0, x1, y1 = box
    w, h = gray.size
    pw, ph = (x1 - x0) * PAD, (y1 - y0) * PAD
    left, top = max(0, x0 - pw), max(0, y0 - ph)
    right, bottom = min(w, x1 + pw), min(h, y1 + ph)
    return gray.crop((int(left), int(top), int(right), int(bottom))).resize(
        (CROP_SIZE, CROP_SIZE), Image.BILINEAR)


def predict_boxes(image, sex, bone_age_months, raw_boxes):
    """Labels each fracture box. Returns one dict per box, in the same order.

    Input: the RGB X-ray, patient sex ("M"/"F"), predicted bone age in months, and
    the boxes from inference.detect_fractures() as (confidence, x1, y1, x2, y2).
    Result goes to: results.build_result(), which stores the class of each box.
    """
    if fusion_model is None:
        raise RuntimeError(fusion_error)
    gray = to_gray8(image)
    results = []
    with torch.inference_mode():
        for _conf, x1, y1, x2, y2 in raw_boxes:
            crop = _crop(gray, (x1, y1, x2, y2))
            x = (np.asarray(crop, dtype=np.float32) / 255.0 - 0.5) / 0.5
            x = torch.from_numpy(x)[None, None]
            age = torch.tensor([float(bone_age_months)], dtype=torch.float32)
            s = torch.tensor([1.0 if str(sex).upper() == "M" else 0.0], dtype=torch.float32)
            probs = torch.softmax(fusion_model(x, age, s), dim=1)[0].tolist()
            best = int(np.argmax(probs))
            results.append({
                "fusion_class": CLASSES[best],
                "probabilities": {c: round(p, 4) for c, p in zip(CLASSES, probs)},
            })
    return results


def status():
    """Fusion model status. Result goes to: main.py GET /health."""
    return {"fusion_model": fusion_model is not None, "fusion_error": fusion_error}
