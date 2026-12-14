"""Fusion AI: the fracture type (physeal, metaphyseal or shaft) for each fracture box.

Same steps as training (training/fusion/prepare_crops.py and train.py):
  box + 15% padding -> crop -> 224 x 224 grey image -> values scaled to [-1, 1]
  + bone age (months / 120) and gender (1 = male) -> class with the highest score.

Only the classifier call needs torch (imported inside classify_boxes). The crop code uses Pillow only,
so this module imports without the ML packages.
"""
from PIL import Image

CROP_SIZE = 224
PAD = 0.15
MIN_BOX_PX = 8  # boxes smaller than this are skipped (same rule as training)


def padded_box(box, width, height):
    x0, y0, x1, y1 = box
    pw, ph = (x1 - x0) * PAD, (y1 - y0) * PAD
    return (max(0, x0 - pw), max(0, y0 - ph), min(width, x1 + pw), min(height, y1 + ph))


def crop_for_model(gray, box):
    """gray: PIL "L" image. box: (x0, y0, x1, y1) in pixels. Returns a 224 x 224 "L" crop, or None."""
    x0, y0, x1, y1 = box
    if x1 - x0 < MIN_BOX_PX or y1 - y0 < MIN_BOX_PX:
        return None
    w, h = gray.size
    px0, py0, px1, py1 = padded_box(box, w, h)
    return gray.crop((int(px0), int(py0), int(px1), int(py1))).resize((CROP_SIZE, CROP_SIZE), Image.BILINEAR)


def scaled_values(crop):
    """Same as training's TO_TENSOR: grey values to [0, 1], then (x - 0.5) / 0.5. Flat list, row by row."""
    return [(v / 255.0 - 0.5) / 0.5 for v in crop.tobytes()]


def classify_boxes(model, gray, boxes, bone_age_months, gender, classes):
    """Returns one entry per box: {"fracture_type", "type_confidence"}, or None when the box is too small.

    model: a CropClassifier with use_clinical=True, in eval mode.
    classes: the class names in the model's order.
    """
    import torch

    rows, index = [], []
    for i, box in enumerate(boxes):
        c = crop_for_model(gray, box)
        if c is not None:
            rows.append(scaled_values(c))
            index.append(i)
    results = [None] * len(boxes)
    if not rows:
        return results
    x = torch.tensor(rows, dtype=torch.float32).view(len(rows), 1, CROP_SIZE, CROP_SIZE)
    age = torch.full((len(rows),), float(bone_age_months), dtype=torch.float32)
    sx = torch.full((len(rows),), 1 if gender == "M" else 0, dtype=torch.long)
    with torch.no_grad():
        probs = torch.softmax(model(x, age, sx), dim=1)
    for row, i in zip(probs.tolist(), index):
        k = max(range(len(row)), key=lambda j: row[j])
        results[i] = {"fracture_type": classes[k], "type_confidence": round(float(row[k]), 4)}
    return results
