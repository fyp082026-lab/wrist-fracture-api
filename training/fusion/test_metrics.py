from training.fusion.metrics import report, confusion


def test_perfect_predictions():
    r = report([0, 1, 2, 0], [0, 1, 2, 0])
    assert r["accuracy"] == 1.0 and r["macro_f1"] == 1.0


def test_confusion_and_recall():
    y, p = [0, 0, 1, 2], [0, 1, 1, 2]
    assert confusion(y, p)[0] == [1, 1, 0]
    r = report(y, p)
    assert r["per_class"]["physeal"]["recall"] == 0.5
    assert r["accuracy"] == 0.75
