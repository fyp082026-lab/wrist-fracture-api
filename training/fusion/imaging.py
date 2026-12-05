"""Image loading shared by the Fusion data steps.

GRAZPEDWRI-DX radiographs are 16-bit grayscale (mode "I;16", values up to 65535). A plain
convert("L") clips every value above 255 to white, which turns the whole image white.
to_gray8() rescales each 16-bit image to 0-255 using its own 0.5th-99.5th percentile range.
8-bit images are returned as ordinary grayscale, unchanged.
"""
import numpy as np
from PIL import Image


def to_gray8(img):
    if img.mode not in ("I", "I;16", "I;16B", "F"):
        return img.convert("L")
    a = np.asarray(img).astype(np.float32)
    lo, hi = np.percentile(a, [0.5, 99.5])
    if hi <= lo:
        hi = lo + 1.0
    scaled = np.clip((a - lo) / (hi - lo), 0.0, 1.0) * 255.0
    return Image.fromarray(scaled.astype(np.uint8), mode="L")
