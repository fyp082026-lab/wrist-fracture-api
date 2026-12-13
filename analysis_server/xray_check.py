"""Stage 1 check: does the upload look like a wrist X-ray? (no ML, no network)

Wrist X-rays are greyscale, have a plausible shape and have real contrast. This check looks for the
obvious non-X-rays: colour photos, screenshots, flat or blank images and very elongated images.

It does NOT reject the upload. main.py accepts the scan and flags the result as possibly not a
wrist X-ray (see build_result). A learned X-ray classifier comes later.
"""
import numpy as np
from PIL import Image

COLOUR_LIMIT = 12.0      # mean |R-G| + |G-B| above this = colour (X-rays are grey)
MIN_STD = 12.0           # flat or nearly blank images
ASPECT_MIN, ASPECT_MAX = 0.2, 5.0  # height/width; real X-rays here are 1.0-3.2, so only extreme strips are flagged


def xray_warnings(img: Image.Image) -> list[str]:
    """Returns the reasons the image may not be a wrist X-ray. An empty list means it passes."""
    rgb = np.asarray(img.convert("RGB")).astype(np.float32)
    reasons = []
    colour = float(np.mean(np.abs(rgb[..., 0] - rgb[..., 1]) + np.abs(rgb[..., 1] - rgb[..., 2])))
    if colour > COLOUR_LIMIT:
        reasons.append("the image is in colour (X-rays are greyscale)")
    grey = rgb.mean(axis=2)
    if float(grey.std()) < MIN_STD:
        reasons.append("the image is almost flat (very little contrast)")
    w, h = img.size
    ratio = h / w if w else 0.0
    if not (ASPECT_MIN <= ratio <= ASPECT_MAX):
        reasons.append("the image shape is unusual for a wrist X-ray")
    return reasons


WARNING_TEXT = ("Warning: this image may not be a wrist X-ray ({reasons}). "
                "Check the image before relying on this result.")
