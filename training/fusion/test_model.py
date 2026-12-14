import torch
from training.fusion.model import CropClassifier


def test_baseline_output_shape():
    m = CropClassifier(pretrained=False, use_clinical=False)
    out = m(torch.randn(2, 1, 224, 224))
    assert out.shape == (2, 3)


def test_fusion_uses_bone_age_and_gender():
    m = CropClassifier(pretrained=False, use_clinical=True)
    out = m(torch.randn(2, 1, 224, 224), torch.tensor([60.0, 150.0]), torch.tensor([1, 0]))
    assert out.shape == (2, 3)
