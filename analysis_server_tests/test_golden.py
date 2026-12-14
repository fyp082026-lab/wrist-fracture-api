"""Golden-image test: the REAL models on one fixed X-ray must give the recorded result.

It catches a broken or swapped weights file before a release. It needs the real weights and a
de-identified golden X-ray, so it is skipped unless both are provided:

  GOLDEN_IMAGE     path to the golden X-ray (PNG or JPEG). Not committed to git (patient data).
  GOLDEN_EXPECTED  path to golden/expected.json (committed; see golden/README.md)
  models/          yolov8m_wrist_best.pt and bone_age_best.pt in the working directory

In CI the weights and the image come from secrets; without them the test is skipped, never passed.
"""
import json
import os
import pathlib

import pytest

IMAGE = os.environ.get("GOLDEN_IMAGE")
EXPECTED = os.environ.get("GOLDEN_EXPECTED", str(pathlib.Path(__file__).resolve().parents[1] / "golden" / "expected.json"))
HAVE_WEIGHTS = all(os.path.exists(p) for p in ("models/yolov8m_wrist_best.pt", "models/bone_age_best.pt"))

pytestmark = pytest.mark.skipif(not (IMAGE and HAVE_WEIGHTS and os.path.exists(EXPECTED)),
                                reason="golden image or real weights not provided")


def test_real_models_match_the_golden_result():
    from PIL import Image
    from analysis_server import inference

    expected = json.loads(pathlib.Path(EXPECTED).read_text(encoding="utf-8"))
    assert inference.yolo_model is not None and inference.bone_model is not None, inference.bone_error
    image = Image.open(IMAGE).convert("RGB")
    boxes = inference.detect_fractures(image)
    top = max((b[0] for b in boxes), default=0.0)
    months = inference.predict_bone_age(image, expected.get("gender", expected.get("sex")))  # old files use "sex"

    assert (top >= 0.25) == expected["fracture_detected"], f"fracture decision changed (top confidence {top:.3f})"
    assert abs(top - expected["top_confidence"]) <= 0.02, f"fracture confidence moved: {top:.3f}"
    assert abs(months - expected["bone_age_months"]) <= 1.0, f"bone age moved: {months:.1f}"
    assert inference.MODEL_VERSION and "missing" not in inference.MODEL_VERSION, inference.MODEL_VERSION
