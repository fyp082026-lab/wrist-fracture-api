"""Fusion AI fracture-type classifier, the network used by the server.

Must match training/fusion/model.py (the training copy). The server image only contains
analysis_server/, so the class is repeated here; analysis_server_tests/test_fusion.py checks that
both copies build the same layers.
"""
import timm
import torch
import torch.nn as nn

CLASSES = ("physeal", "metaphyseal", "shaft")
BONE_AGE_SCALE = 120.0  # months


class CropClassifier(nn.Module):
    def __init__(self, pretrained=False, use_clinical=False):
        super().__init__()
        self.use_clinical = use_clinical
        self.backbone = timm.create_model("efficientnet_b0", pretrained=pretrained,
                                          in_chans=1, num_classes=0)
        feat = self.backbone.num_features
        extra = 2 if use_clinical else 0  # bone age (scaled) and gender (1 = male)
        self.head = nn.Sequential(nn.Dropout(0.2), nn.Linear(feat + extra, 128), nn.ReLU(),
                                  nn.Linear(128, len(CLASSES)))

    def forward(self, crop, bone_age_months=None, gender=None):
        f = self.backbone(crop)
        if self.use_clinical:
            clin = torch.stack([bone_age_months / BONE_AGE_SCALE, gender.float()], dim=1)
            f = torch.cat([f, clin], dim=1)
        return self.head(f)
