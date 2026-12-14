"""The bone age weights file was saved when its gender layer was called "sex". The loader
maps those keys onto "gender". Tested on plain key names, so it runs without torch (the
CI test job does not install it). The real weights are not in the repo; CI's golden test
checks them when its secrets are present."""
from analysis_server.checkpoint_keys import remap_legacy_gender_keys


def test_old_sex_keys_are_renamed_to_gender():
    old_style = ["backbone.conv.weight", "sex.0.weight", "sex.0.bias", "head.0.weight", "head.3.bias"]
    assert remap_legacy_gender_keys({k: 1 for k in old_style}).keys() == {
        "backbone.conv.weight", "gender.0.weight", "gender.0.bias", "head.0.weight", "head.3.bias"}


def test_new_gender_keys_pass_through_unchanged():
    new_style = ["backbone.conv.weight", "gender.0.weight", "gender.0.bias", "head.0.weight"]
    assert remap_legacy_gender_keys({k: 1 for k in new_style}).keys() == set(new_style)


def test_only_the_layer_prefix_is_renamed():
    # a key that merely contains "sex" elsewhere must not be touched
    assert remap_legacy_gender_keys({"backbone.sex_like.weight": 1}).keys() == {"backbone.sex_like.weight"}
