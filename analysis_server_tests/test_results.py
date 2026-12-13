"""The saved/returned result is always something the app can display."""
from analysis_server.results import build_result, normalize_boxes, safe_bone_age


def test_normal_fracture_result():
    row, resp = build_result("s1", [(0.83, 410, 520, 550, 660)], 1000, 1000, 104.371, 96)
    assert row["fracture_detected"] is True
    assert row["confidence"] == 0.83
    assert row["detections"][0]["box_normalized"] == [0.41, 0.52, 0.55, 0.66]
    assert row["bone_age_months"] == 104.37
    assert resp["status"] == "completed"
    assert resp["bone_age_formatted"] == "8y 8m" and resp["chronological_age_formatted"] == "8y 0m"


def test_no_fracture():
    row, resp = build_result("s1", [], 800, 600, 50.0, 60)
    assert row["fracture_detected"] is False and row["confidence"] is None and row["detections"] == []


def test_boxes_are_clamped_inside_the_image():
    dets, _ = normalize_boxes([(0.7, -3, 10, 1001, 50)], 1000, 100)
    assert dets[0]["box_normalized"] == [0.0, 0.1, 1.0, 0.5]


def test_zero_size_boxes_are_dropped_and_best_box_comes_first():
    dets, top = normalize_boxes([(0.5, 10, 10, 10, 50), (0.6, 0, 0, 10, 10), (0.9, 20, 20, 40, 40)], 100, 100)
    assert [d["confidence"] for d in dets] == [0.9, 0.6]
    assert top == 0.9


def test_implausible_bone_age_is_reported_as_unavailable():
    assert safe_bone_age(-3.2) is None
    assert safe_bone_age(400) is None
    assert safe_bone_age(float("nan")) is None
    assert safe_bone_age(None) is None
    # outside the validated range (12-228 months): unavailable
    assert safe_bone_age(0) is None and safe_bone_age(11.9) is None and safe_bone_age(240) is None
    assert safe_bone_age(12) == 12.0 and safe_bone_age(228) == 228.0
    _, resp = build_result("s1", [], 10, 10, -3.2, 12)
    assert resp["bone_age_months"] is None and resp["bone_age_formatted"] is None


def test_fracture_only_mode_has_no_bone_age():
    payload, response = build_result("s1", [(0.8, 10, 10, 40, 40)], 100, 100, 97.4, 96, "fracture")
    assert payload["analysis_mode"] == "fracture"
    assert payload["fracture_detected"] is True and payload["bone_age_months"] is None
    assert response["bone_age_formatted"] is None


def test_bone_age_only_mode_never_claims_no_fracture():
    payload, _ = build_result("s1", None, 100, 100, 97.4, 96, "bone_age")
    assert payload["fracture_detected"] is None  # not checked, not "no fracture"
    assert payload["detections"] == [] and payload["confidence"] is None
    assert payload["bone_age_months"] == 97.4


def test_low_confidence_flag_and_model_version_are_stored():
    from analysis_server.results import LOW_CONFIDENCE_THRESHOLD, build_result
    assert LOW_CONFIDENCE_THRESHOLD == 0.65
    payload, resp = build_result("s1", [(0.39, 10, 10, 50, 40)], 600, 800, 97.4, 96, "both", model_version="yolo:abc")
    assert payload["low_confidence"] is True and resp["low_confidence"] is True
    assert payload["model_version"] == "yolo:abc"
    payload, _ = build_result("s1", [(0.9, 10, 10, 50, 40)], 600, 800, 97.4, 96, "both")
    assert payload["low_confidence"] is False and payload["model_version"] is None
    payload, _ = build_result("s1", [], 600, 800, 97.4, 96, "both")
    assert payload["low_confidence"] is False  # no detections: nothing to flag

def test_flagged_image_gets_a_warning_in_the_stored_disclaimer():
    from analysis_server.results import DISCLAIMER, build_result
    payload, resp = build_result("s1", [(0.9, 10, 10, 50, 40)], 600, 800, 97.4, 96, "both",
                                 image_warnings=("the image is in colour (X-rays are greyscale)",))
    assert payload["clinical_disclaimer"].startswith(DISCLAIMER)
    assert "may not be a wrist X-ray" in payload["clinical_disclaimer"]
    assert resp["possibly_not_xray"] is True and resp["image_warnings"]
    payload, resp = build_result("s1", [(0.9, 10, 10, 50, 40)], 600, 800, 97.4, 96, "both")
    assert payload["clinical_disclaimer"] == DISCLAIMER and resp["possibly_not_xray"] is False
