"""Fusion AI training (D6-D9): trains the crop baseline (or the fusion model, when bone age
is in the manifest) and writes the evaluation report.

Usage (local smoke test on a subset, or the full run on Kaggle with a GPU):
    python -m training.fusion.train --epochs 1 --subset 512 --out runs/smoke.json
"""
import argparse
import csv
import json
import os
import random

import torch
from PIL import Image
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms

from training.fusion.metrics import report
from training.fusion.model import CLASSES, CropClassifier

CROP_DIR = os.environ.get("CROP_DIR", "D:/FYP/PROJECT WORK/ai data/fusion_crops")
TO_TENSOR = transforms.Compose([transforms.ToTensor(), transforms.Normalize([0.5], [0.5])])


class Crops(Dataset):
    def __init__(self, rows, augment=False):
        self.rows, self.augment = rows, augment
        self.aug = transforms.Compose([transforms.RandomHorizontalFlip(), transforms.RandomRotation(10)])

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        r = self.rows[i]
        img = Image.open(os.path.join(CROP_DIR, r["crop"])).convert("L")
        if self.augment:
            img = self.aug(img)
        age = float(r["bone_age_months"]) if r.get("bone_age_months") else 0.0
        gender = 1 if r.get("sex") == "M" else 0  # column name kept as in the CSV
        return TO_TENSOR(img), torch.tensor(age), torch.tensor(gender), CLASSES.index(r["class"])


def load(split):
    rows = list(csv.DictReader(open(os.path.join(CROP_DIR, "manifest.csv"), encoding="utf-8")))
    return [r for r in rows if r["split"] == split]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=1)
    ap.add_argument("--subset", type=int, default=0, help="rows per split (0 = all)")
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--lr", type=float, default=3e-4)
    ap.add_argument("--fusion", action="store_true", help="use bone age and gender (needs bone_age_months)")
    ap.add_argument("--out", default="runs/fusion_report.json")
    ap.add_argument("--save", default="", help="optional path to save the trained weights (state_dict)")
    a = ap.parse_args()
    random.seed(42); torch.manual_seed(42)

    train_rows, val_rows = load("train"), load("val")
    if a.subset:
        random.shuffle(train_rows); random.shuffle(val_rows)
        train_rows, val_rows = train_rows[:a.subset], val_rows[:max(a.subset // 2, 1)]

    # class weights against the imbalance (D8)
    counts = [sum(1 for r in train_rows if r["class"] == c) or 1 for c in CLASSES]
    weights = torch.tensor([sum(counts) / (len(CLASSES) * c) for c in counts], dtype=torch.float)
    loss_fn = torch.nn.CrossEntropyLoss(weight=weights)

    model = CropClassifier(pretrained=True, use_clinical=a.fusion)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr)
    dl = DataLoader(Crops(train_rows, augment=True), batch_size=a.batch, shuffle=True)
    for epoch in range(a.epochs):
        model.train(); total = 0.0
        for x, age, gender, y in dl:
            opt.zero_grad()
            loss = loss_fn(model(x, age, gender), y)
            loss.backward(); opt.step()
            total += loss.item() * len(y)
        print(f"epoch {epoch + 1}: train loss {total / len(train_rows):.4f}")

    if a.save:
        os.makedirs(os.path.dirname(a.save) or ".", exist_ok=True)
        torch.save(model.state_dict(), a.save)
    model.eval(); yt, yp = [], []
    with torch.no_grad():
        for x, age, gender, y in DataLoader(Crops(val_rows), batch_size=64):
            yp += model(x, age, gender).argmax(1).tolist(); yt += y.tolist()
    rep = report(yt, yp)
    rep.update({"mode": "fusion" if a.fusion else "crop-only", "epochs": a.epochs,
                "train_rows": len(train_rows), "val_rows": len(val_rows)})
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    json.dump(rep, open(a.out, "w"), indent=2)
    print(json.dumps({k: rep[k] for k in ("accuracy", "macro_f1", "per_class", "n")}, indent=2))


if __name__ == "__main__":
    main()
