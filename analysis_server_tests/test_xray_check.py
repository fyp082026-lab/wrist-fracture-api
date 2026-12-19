"""Unit tests for the X-ray check (analysis_server/xray_check.py): no network, no models."""
from PIL import Image

from analysis_server.xray_check import xray_refusal, xray_warnings


def _grey(size):
    img = Image.new("L", size)
    img.putdata([(x * 7 + y * 3) % 256 for y in range(size[1]) for x in range(size[0])])
    return img.convert("RGB")


def test_a_grey_xray_like_image_passes_both_checks():
    img = _grey((600, 800))
    assert xray_refusal(img) is None
    assert xray_warnings(img) == []


def test_a_strongly_coloured_image_is_refused():
    img = Image.new("RGB", (600, 800), (200, 40, 40))
    assert "in colour" in xray_refusal(img)


def test_a_mildly_coloured_image_only_warns():
    # Channel difference of about 20 on textured greyscale: above the warning limit (12), below the refusal limit (40).
    grey = _grey((600, 800))
    r, g, b = grey.split()
    img = Image.merge("RGB", (r, g.point(lambda v: max(0, v - 10)), b.point(lambda v: max(0, v - 20))))
    assert xray_refusal(img) is None
    assert any("in colour" in w for w in xray_warnings(img))


def test_a_blank_image_is_refused_and_warned():
    img = Image.new("RGB", (600, 800), (0, 0, 0))
    assert "blank" in xray_refusal(img)
    assert any("flat" in w for w in xray_warnings(img))


def test_an_extreme_shape_only_warns():
    img = _grey((600, 3600))
    assert xray_refusal(img) is None
    assert any("shape" in w for w in xray_warnings(img))
