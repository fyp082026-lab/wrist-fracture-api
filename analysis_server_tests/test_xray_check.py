"""Stage 1 X-ray check: the warning rules, on synthetic images (no real patient data)."""
import numpy as np
from PIL import Image

from analysis_server.xray_check import xray_warnings


def grey_xray(w=500, h=700, seed=0):
    """A grey image with bone-like structure and contrast: passes every rule."""
    rng = np.random.default_rng(seed)
    base = rng.normal(120, 40, (h, w)).clip(0, 255).astype(np.uint8)
    return Image.fromarray(base, mode="L").convert("RGB")


def test_grey_image_with_contrast_passes():
    assert xray_warnings(grey_xray()) == []


def test_colour_photo_is_flagged():
    arr = np.zeros((700, 500, 3), np.uint8)
    arr[..., 0] = 200; arr[..., 1] = 60; arr[..., 2] = 30
    arr[:350] = (30, 200, 90)
    reasons = xray_warnings(Image.fromarray(arr))
    assert any("colour" in r for r in reasons)


def test_flat_image_is_flagged():
    flat = Image.new("RGB", (500, 700), (128, 128, 128))
    assert any("flat" in r for r in xray_warnings(flat))


def test_screenshot_shape_is_flagged():
    arr = np.random.default_rng(1).normal(120, 40, (200, 1200)).clip(0, 255).astype(np.uint8)
    banner = Image.fromarray(arr, mode="L").convert("RGB")
    assert any("shape" in r for r in xray_warnings(banner))
