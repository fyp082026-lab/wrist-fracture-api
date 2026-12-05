"""Fusion AI: result shape, label mapping, 16-bit image handling, and the no-weights rule."""
import numpy as np
import pytest
from PIL import Image

from analysis_server import fusion
from analysis_server.results import MODES, build_result


def _fusion_result(classes):
    return [
        {"fusion_class": c, "probabilities": {"physeal": 0.1, "metaphyseal": 0.1, "shaft": 0.1, c: 0.7}}
        for c in classes
    ]


def test_fusion_mode_runs_fracture_bone_age_and_fusion():
    assert MODES["fusion"] == {"fracture": True, "bone_age": True, "fusion": True}


def test_fusion_labels_each_box_and_stores_classes():
    boxes = [(0.6, 100, 100, 300, 300), (0.9, 400, 400, 600, 500)]
    fx = _fusion_result(["shaft", "physeal"])
    row, resp = build_result("s1", boxes, 1000, 1000, 100.0, 96, "fusion", fusion=fx)
    assert row["analysis_mode"] == "fusion"
    # Detections are sorted by confidence: the 0.9 box (physeal) comes first.
    assert [d["label"] for d in row["detections"]] == ["Physeal", "Shaft"]
    assert row["detections"][0]["fusion_probabilities"]["physeal"] == 0.7
    assert row["fusion_classes"] == ["shaft", "physeal"]
    assert resp["status"] == "completed"


def test_non_fusion_modes_keep_fracture_label_and_no_fusion_fields():
    row, _ = build_result("s1", [(0.8, 100, 100, 300, 300)], 1000, 1000, None, 96, "fracture")
    assert row["detections"][0]["label"] == "Fracture"
    assert "fusion_classes" not in row


def test_to_gray8_keeps_16bit_radiographs_visible():
    # A 16-bit image with real contrast must not turn white (the bug found in training).
    a = np.linspace(2000, 40000, 300 * 200, dtype=np.int32).reshape(300, 200)
    img = Image.fromarray(a, mode="I")
    g = np.asarray(fusion.to_gray8(img))
    assert g.dtype == np.uint8
    assert g.min() == 0 and g.max() == 255
    assert 100 < g.mean() < 160


def test_to_gray8_leaves_8bit_images_as_grayscale():
    img = Image.new("RGB", (20, 20), (10, 20, 30))
    assert fusion.to_gray8(img).mode == "L"


@pytest.mark.skipif(fusion.fusion_model is not None, reason="weights are present on this machine")
def test_predict_refuses_without_weights():
    img = Image.new("RGB", (600, 600), (128, 128, 128))
    with pytest.raises(RuntimeError, match="not trained yet"):
        fusion.predict_boxes(img, "M", 100.0, [(0.5, 10, 10, 100, 100)])


def test_status_reports_missing_weights_honestly():
    st = fusion.status()
    assert set(st) == {"fusion_model", "fusion_error"}
    if fusion.fusion_model is None:
        assert "not trained yet" in st["fusion_error"]
