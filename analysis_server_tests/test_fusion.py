"""Fusion AI: crops, scaling, per-box types and the result. Synthetic images only.
Tests that need torch are skipped where torch is not installed (the CI test job has no ML packages)."""
import pytest
from PIL import Image

from analysis_server import fusion
from analysis_server.results import build_result, normalize_boxes

CLASSES = ("physeal", "metaphyseal", "shaft")


def test_padding_matches_training():
    assert fusion.padded_box((100, 100, 200, 300), 1000, 1000) == pytest.approx((85, 70, 215, 330))
    assert fusion.padded_box((0, 0, 50, 50), 1000, 1000)[:2] == (0, 0)  # never below 0


def test_crop_is_224_square_and_small_boxes_are_skipped():
    gray = Image.new("L", (600, 600), 128)
    assert fusion.crop_for_model(gray, (100, 100, 300, 300)).size == (224, 224)
    assert fusion.crop_for_model(gray, (100, 100, 105, 300)) is None


def test_scaling_matches_training_range():
    crop = Image.new("L", (fusion.CROP_SIZE, fusion.CROP_SIZE), 0)
    values = fusion.scaled_values(crop)
    assert len(values) == fusion.CROP_SIZE ** 2 and values[0] == -1.0
    white = Image.new("L", (fusion.CROP_SIZE, fusion.CROP_SIZE), 255)
    assert fusion.scaled_values(white)[0] == pytest.approx(1.0)


def test_boxes_carry_their_type_and_the_top_box_sets_the_result_type():
    raw = [(0.4, 10, 10, 60, 60), (0.9, 100, 100, 180, 200)]
    types = [{"fracture_type": "shaft", "type_confidence": 0.7}, {"fracture_type": "physeal", "type_confidence": 0.8}]
    detections, top = normalize_boxes(raw, 400, 400, types)
    assert detections[0]["fracture_type"] == "physeal" and detections[0]["type_confidence"] == 0.8
    payload, resp = build_result("s1", raw, 400, 400, None, 96, "fracture", box_types=types)
    assert payload["fracture_type"] == "physeal" and resp["fracture_type"] == "physeal"


def test_no_box_or_no_fusion_means_no_fracture_type():
    payload, _ = build_result("s1", [], 400, 400, None, 96, "fracture")
    assert payload["fracture_type"] is None
    payload, _ = build_result("s1", [(0.9, 10, 10, 60, 60)], 400, 400, None, 96, "fracture")
    assert payload["fracture_type"] is None and "fracture_type" not in payload["detections"][0]


def test_classifier_picks_the_highest_score_and_its_probability():
    torch = pytest.importorskip("torch")

    class Fake(torch.nn.Module):
        def forward(self, x, age, gender):
            # every crop scores "shaft" highest
            return torch.tensor([[0.1, 0.2, 3.0]] * x.shape[0])

    gray = Image.new("L", (600, 600), 90)
    out = fusion.classify_boxes(Fake().eval(), gray, [(100, 100, 300, 300), (1, 1, 3, 3)], 120.0, "M", CLASSES)
    assert out[0]["fracture_type"] == "shaft" and 0.8 < out[0]["type_confidence"] <= 1.0
    assert out[1] is None  # too small: no type


def test_server_network_has_the_same_layers_as_training():
    pytest.importorskip("torch")
    pytest.importorskip("timm")
    from analysis_server.fusion_net import CropClassifier as ServerNet
    try:
        from training.fusion.model import CropClassifier as TrainingNet
    except ImportError:
        pytest.skip("training code not available")
    a = ServerNet(pretrained=False, use_clinical=True).state_dict()
    b = TrainingNet(pretrained=False, use_clinical=True).state_dict()
    assert {k: tuple(v.shape) for k, v in a.items()} == {k: tuple(v.shape) for k, v in b.items()}
