"""The bone age weights file was saved when its gender layer was called "sex". The loader
maps those keys onto "gender", or the trained weights would not load. Tested here on a small
model with the same layer names, because the real weights are not in the repo (CI supplies them)."""
import torch
from torch import nn

from analysis_server.checkpoint_keys import remap_legacy_gender_keys


class Tiny(nn.Module):
    def __init__(self):
        super().__init__()
        self.gender = nn.Sequential(nn.Linear(1, 4), nn.ReLU())
        self.head = nn.Linear(4, 1)


def test_old_sex_keys_load_into_the_gender_layer_strictly():
    old_style = {k.replace("gender.", "sex.", 1): v for k, v in Tiny().state_dict().items()}
    assert any(k.startswith("sex.") for k in old_style)
    Tiny().load_state_dict(remap_legacy_gender_keys(old_style), strict=True)


def test_new_gender_keys_pass_through_unchanged():
    state = Tiny().state_dict()
    remapped = remap_legacy_gender_keys(state)
    assert remapped.keys() == state.keys()
    Tiny().load_state_dict(remapped, strict=True)
