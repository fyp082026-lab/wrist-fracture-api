"""Fusion AI classifier (D6-D7): crop-only baseline and crop + bone age + gender fusion.

Both models use the same EfficientNet-B0 crop backbone. The fusion model adds bone age
(months, scaled) and gender to the image features before a small head (late fusion).
The baseline ignores bone age and gender, so the two can be compared directly (D9).
"""
import timm
import torch
import torch.nn as nn

CLASSES = ("physeal", "metaphyseal", "shaft")
BONE_AGE_SCALE = 120.0  # months; keeps the extra input in a similar range to the image features


class CropClassifier(nn.Module):
    def __init__(self, pretrained=True, use_clinical=False):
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
