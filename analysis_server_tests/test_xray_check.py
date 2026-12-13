"""Stage 1 X-ray check: the warning rules, on synthetic images (no real patient data, no numpy)."""
from PIL import Image

from analysis_server.xray_check import xray_warnings


def grey_xray(w=500, h=700):
    """A grey image with noise-like structure and contrast: passes every rule."""
    return Image.effect_noise((w, h), 40).convert("RGB")  # centred on 128, sigma 40


def test_grey_image_with_contrast_passes():
    assert xray_warnings(grey_xray()) == []


def test_colour_photo_is_flagged():
    colour = Image.new("RGB", (500, 700), (200, 60, 30))
    colour.paste((30, 200, 90), (0, 0, 500, 350))
    assert any("colour" in r for r in xray_warnings(colour))


def test_flat_image_is_flagged():
    assert any("flat" in r for r in xray_warnings(Image.new("RGB", (500, 700), (128, 128, 128))))


def test_banner_shape_is_flagged():
    banner = Image.effect_noise((1200, 200), 40).convert("RGB")
    assert any("shape" in r for r in xray_warnings(banner))
