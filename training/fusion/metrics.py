"""Evaluation for D9: accuracy, macro F1, per-class recall, confusion matrix."""
from training.fusion.model import CLASSES


def confusion(y_true, y_pred, n=len(CLASSES)):
    m = [[0] * n for _ in range(n)]
    for t, p in zip(y_true, y_pred):
        m[t][p] += 1
    return m


def report(y_true, y_pred):
    n = len(CLASSES)
    m = confusion(y_true, y_pred, n)
    total = len(y_true)
    acc = sum(m[i][i] for i in range(n)) / total if total else 0.0
    per = {}
    f1s = []
    for i, name in enumerate(CLASSES):
        tp = m[i][i]
        fn = sum(m[i]) - tp
        fp = sum(m[r][i] for r in range(n)) - tp
        recall = tp / (tp + fn) if tp + fn else 0.0
        prec = tp / (tp + fp) if tp + fp else 0.0
        f1 = 2 * prec * recall / (prec + recall) if prec + recall else 0.0
        per[name] = {"recall": round(recall, 3), "precision": round(prec, 3), "f1": round(f1, 3), "n": sum(m[i])}
        f1s.append(f1)
    return {"accuracy": round(acc, 3), "macro_f1": round(sum(f1s) / n, 3), "per_class": per,
            "confusion": m, "classes": list(CLASSES), "n": total}
